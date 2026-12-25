/* Fonctions communes : API, connexion, flux temps réel (SSE), oscilloscope, graphique */
const API = {
  async post(url, body) {
    try {
      const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body || {})});
      const j = await r.json();
      if (!j.ok) alert('Erreur : ' + j.error);
      return j;
    } catch (e) { alert('Serveur injoignable : ' + e); return {ok: false}; }
  },
  async get(url) { return (await fetch(url)).json(); }
};
const $ = (id) => document.getElementById(id);
const handlers = {telemetry: () => {}};
const getId = () => parseInt($('dxlId').value) || 0;

function initConnBar() {
  $('connbar').innerHTML = `<div class="box">
    <b>Liaison Arduino</b>
    <select id="port"></select>
    <button class="btn sm" id="refresh">Actualiser</button>
    <button class="btn sm dark" id="connect">Connecter</button>
    <span id="status" class="badge">Déconnecté</span>
    <span class="grow"></span>
    <label>ID servo <input type="number" id="dxlId" min="0" max="253" value="1"></label>
    <button class="btn sm" id="ping">Ping</button>
    <span id="pingres" class="hint"></span>
  </div>`;
  let connected = false;
  async function loadPorts() {
    const j = await API.get('/api/ports');
    $('port').innerHTML = j.ports.map(p => `<option value="${p.device}">${p.device} - ${p.desc}</option>`).join('');
    if (j.port) $('port').value = j.port;
    setStatus(j.connected, j.port);
  }
  function setStatus(c, port) {
    connected = c;
    updateChips(c, port);
    $('status').textContent = c ? 'Connecté : ' + port : 'Déconnecté';
    $('status').classList.toggle('on', c);
    $('connect').textContent = c ? 'Déconnecter' : 'Connecter';
  }
  $('refresh').onclick = loadPorts;
  $('connect').onclick = async () => {
    if (connected) await API.post('/api/disconnect');
    else { $('status').textContent = 'Connexion…'; await API.post('/api/connect', {port: $('port').value}); await API.post('/api/target', {id: getId()}); }
  };
  $('ping').onclick = async () => {
    const j = await API.post('/api/ping', {id: getId()});
    $('pingres').textContent = j.found ? 'servo trouvé' : 'pas de réponse';
  };
  $('dxlId').addEventListener('change', () => { API.post('/api/target', {id: getId()}); refreshServoChip(); });
  refreshServoChip();
  handlers.status = (e) => setStatus(e.connected, e.port);
  loadPorts();
}

function startStream() {
  const es = new EventSource('/api/stream');
  es.onmessage = (m) => {
    const e = JSON.parse(m.data);
    if (e.type === 'frame') addFrame(e);
    else if (handlers[e.type]) handlers[e.type](e);
  };
}

/* ================= OSCILLOSCOPE (signal UART 8N1 du bus) ================= */
function fieldNames(e, n) {
  const names = ['0xFF', '0xFF', 'ID', 'LEN', e.dir === 'TX' ? 'INST' : 'ERR'];
  for (let i = 5; i < n - 1; i++) names.push('P' + (i - 4));
  names.push('CHK');
  return names.slice(0, n);
}

class Scope {
  constructor(canvas) { this.c = canvas; this.pair = null; window.addEventListener('resize', () => this.draw()); }
  show(pair) { this.pair = pair; this.draw(); }
  draw() {
    const c = this.c, dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#fbfdff'; g.fillRect(0, 0, w, h);
    // graticule 10 x 6 (thème clair)
    g.strokeStyle = '#e3ebf6'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i <= 10; i++) { const x = Math.round(i * w / 10) + .5; g.moveTo(x, 0); g.lineTo(x, h); }
    for (let j = 0; j <= 6; j++) { const y = Math.round(j * h / 6) + .5; g.moveTo(0, y); g.lineTo(w, y); }
    g.stroke();
    const p = this.pair;
    g.font = '12.5px "IBM Plex Mono", Consolas, monospace';
    if (!p) { g.fillStyle = '#7b8ba6'; g.font = '13px "IBM Plex Sans", sans-serif'; g.fillText('En attente d\'une trame… (envoyez une commande)', 16, h / 2); return; }

    // séquence de bits : repos, TX, délai de retour, RX, repos
    const seq = [], bytesInfo = [];
    const IDLE = 2, GAP = 8;
    for (let i = 0; i < IDLE; i++) seq.push({l: 1, d: 'TX'});
    const addFrame = (e, bytes) => {
      const names = fieldNames(e, bytes.length);
      bytes.forEach((b, k) => {
        const start = seq.length;
        seq.push({l: 0, d: e.dir, t: 's'});
        for (let i = 0; i < 8; i++) seq.push({l: (b >> i) & 1, d: e.dir, t: 'd'});
        seq.push({l: 1, d: e.dir, t: 'p'});
        bytesInfo.push({start, b, name: names[k], d: e.dir});
      });
    };
    const txBytes = p.tx.hex.split(' ').map(x => parseInt(x, 16));
    const bitUs = p.tx.bit_us;
    const txStart = seq.length;
    addFrame(p.tx, txBytes);
    if (p.rx) { for (let i = 0; i < GAP; i++) seq.push({l: 1, d: 'RX', gap: 1}); addFrame(p.rx, p.rx.hex.split(' ').map(x => parseInt(x, 16))); }
    for (let i = 0; i < IDLE; i++) seq.push({l: 1, d: 'RX'});

    const padX = 10, xb = (w - 2 * padX) / seq.length;
    const X = (i) => padX + i * xb;
    const yH = 44, yL = h - 42;
    // tracé
    g.lineWidth = 2.2; g.lineJoin = 'miter';
    let prev = 1;
    seq.forEach((s, i) => {
      g.strokeStyle = s.d === 'TX' ? '#2070c4' : '#189275';
      g.beginPath();
      if (s.l !== prev) { g.moveTo(X(i), prev ? yH : yL); g.lineTo(X(i), s.l ? yH : yL); }
      g.moveTo(X(i), s.l ? yH : yL); g.lineTo(X(i + 1), s.l ? yH : yL);
      g.stroke(); prev = s.l;
    });
    // annotations par octet
    g.textAlign = 'center';
    bytesInfo.forEach(bi => {
      const x0 = X(bi.start), x1 = X(bi.start + 10), cx = (x0 + x1) / 2;
      g.strokeStyle = 'rgba(22,48,95,.16)'; g.setLineDash([3, 4]);
      g.beginPath(); g.moveTo(x0, 30); g.lineTo(x0, h - 18); g.stroke(); g.setLineDash([]);
      g.fillStyle = bi.d === 'TX' ? '#c96a10' : '#187d63'; g.font = '500 12px "IBM Plex Mono", Consolas, monospace';
      g.fillText(bi.b.toString(16).toUpperCase().padStart(2, '0'), cx, 13);
      g.fillStyle = '#667896'; g.font = '400 11px "IBM Plex Sans", sans-serif';
      if (x1 - x0 > 26) g.fillText(bi.name, cx, 25);
      if (xb >= 9) {
        g.font = '400 11px "IBM Plex Mono", Consolas, monospace';
        for (let i = 0; i < 10; i++) {
          const s = seq[bi.start + i];
          g.fillStyle = i === 0 || i === 9 ? '#8a9bb5' : '#16305f';
          g.fillText(i === 0 ? 'S' : i === 9 ? 'P' : s.l, X(bi.start + i + .5), yL + 15);
        }
      }
    });
    // mesure d'un bit (premier bit de start)
    const mx0 = X(txStart), mx1 = X(txStart + 1), my = (yH + yL) / 2;
    g.strokeStyle = '#e08214'; g.fillStyle = '#c96a10'; g.lineWidth = 1.2; g.textAlign = 'left';
    g.beginPath(); g.moveTo(mx0, my); g.lineTo(mx1, my);
    g.moveTo(mx0, my - 5); g.lineTo(mx0, my + 5); g.moveTo(mx1, my - 5); g.lineTo(mx1, my + 5); g.stroke();
    g.font = '500 12px "IBM Plex Mono", Consolas, monospace';
    g.fillText(`1 bit = ${bitUs} µs`, mx1 + 6, my + 4);
    // axe des temps (µs depuis le 1er bit de start)
    g.strokeStyle = '#bfd0e6'; g.fillStyle = '#667896'; g.textAlign = 'center'; g.font = '400 11px "IBM Plex Mono", Consolas, monospace';
    g.beginPath(); g.moveTo(padX, h - 13); g.lineTo(w - padX, h - 13); g.stroke();
    const step = seq.length > 150 ? 20 : 10;
    for (let i = txStart; i < seq.length; i += step) {
      g.beginPath(); g.moveTo(X(i), h - 16); g.lineTo(X(i), h - 10); g.stroke();
      g.fillText(((i - txStart) * bitUs).toFixed(0) + ' µs', X(i), h - 2);
    }
    // légende
    g.textAlign = 'right'; g.font = '500 11.5px "IBM Plex Sans", sans-serif';
    g.fillStyle = '#2070c4'; g.fillText('TX (PC > servo)', w - 115, h - 28);
    g.fillStyle = '#189275'; g.fillText('RX (servo > PC)', w - 10, h - 28);
    g.textAlign = 'start';
  }
}

/* journal + oscilloscope : une "paire" = trame TX + réponse RX */
let scope = null, curPair = null, freeze = false;
function addFrame(e) {
  const box = $('frames');
  if (e.dir === 'TX') {
    curPair = {tx: e, rx: null};
    if (typeof view3d !== 'undefined' && view3d.pulseTx) view3d.pulseTx();
  } else if (curPair && !curPair.rx) {
    curPair.rx = e;
    if (typeof view3d !== 'undefined' && view3d.pulseRx) view3d.pulseRx(true);
  }
  if (box) {
    const pair = curPair;
    const d = document.createElement('div');
    d.className = (e.dir === 'TX' ? 'tx' : 'rx') + (e.ok === false ? ' bad' : '');
    d.innerHTML = `<b>${e.dir}</b> ${e.hex}`;
    d.onclick = () => { box.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); d.classList.add('sel'); showPair(pair); if ($('freeze')) { $('freeze').checked = true; freeze = true; } };
    box.appendChild(d);
    while (box.children.length > 80) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }
  if (!freeze && curPair) showPair(curPair);
}
function showPair(p) {
  if (!p || !scope) return;
  scope.show(p);
}
function initScope() {
  if ($('scope')) {
    scope = new Scope($('scope'));
    scope.draw();
  }
  if ($('freeze')) $('freeze').onchange = (ev) => { freeze = ev.target.checked; if (!freeze && curPair) showPair(curPair); };
  if ($('clear')) $('clear').onclick = () => { $('frames').innerHTML = ''; };
}

/* ================= Graphique temps réel ================= */
class Chart {
  constructor(canvas, series, min, max, span = 12) {
    this.c = canvas; this.s = series; this.min = min; this.max = max; this.span = span;
    this.data = series.map(() => []);
  }
  push(vals) {
    const t = performance.now() / 1000;
    vals.forEach((v, i) => this.data[i].push([t, v]));
    this.data.forEach(a => { while (a.length && t - a[0][0] > this.span) a.shift(); });
    this.draw(t);
  }
  draw(t) {
    const c = this.c, dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const L = 36, T = 8, B = 20, R = 8;
    g.font = '11px Segoe UI'; g.fillStyle = '#6b7a96'; g.strokeStyle = '#e3e9f4'; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = T + (H - T - B) * i / 4; g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke();
      g.fillText(Math.round(this.max - (this.max - this.min) * i / 4), 2, y + 4);
    }
    this.s.forEach((s, k) => {
      g.strokeStyle = s.color; g.lineWidth = 2; g.beginPath();
      this.data[k].forEach(([tt, v], i) => {
        const x = L + (W - L - R) * (1 - (t - tt) / this.span);
        const y = T + (H - T - B) * (1 - (v - this.min) / (this.max - this.min));
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      });
      g.stroke(); g.fillStyle = s.color; g.fillText(s.label, L + 8 + k * 90, H - 5);
    });
  }
}

function setTile(id, value, level) {
  const t = $(id); if (!t) return;
  t.querySelector('b').textContent = value;
  t.classList.toggle('warn', level === 'warn'); t.classList.toggle('bad', level === 'bad');
}
function fillTelemetry(e) {
  setTile('t-pos', `${e.deg}° (${e.position})`);
  setTile('t-spd', `${e.speed_rpm} rpm`);
  setTile('t-load', `${e.load_pct} %`, Math.abs(e.load_pct) > 80 ? 'bad' : Math.abs(e.load_pct) > 50 ? 'warn' : '');
  setTile('t-volt', `${e.voltage.toFixed(1)} V`, e.voltage < 9.5 || e.voltage > 12.5 ? 'bad' : '');
  setTile('t-temp', `${e.temp} °C`, e.temp > 70 ? 'bad' : e.temp > 55 ? 'warn' : '');
  setTile('t-err', e.error ? '0x' + e.error.toString(16).toUpperCase() : 'Aucune', e.error ? 'bad' : '');
  if (typeof view3d !== 'undefined') {
    view3d.voltage = e.voltage;
    if (view3d.pulseRx) view3d.pulseRx(false);
  }
}

/* ================= Structure commune : barre latérale + en-tête ================= */
const ICONS = {
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
  servo: '<circle cx="12" cy="12" r="8"/><path d="M12 12l5-5"/>',
  cont: '<path d="M20 12a8 8 0 1 1-3-6.2M20 4v4h-4"/>',
  scope: '<path d="M3 12h4V6h5v12h5v-6h4"/>'
};
function updateChips(c, port) {
  if (typeof view3d !== 'undefined') view3d.connected = c;
  const p = $('chipPort'), l = $('chipLink');
  if (!p || !l) return;
  p.textContent = c ? (port === 'SIMULATION' ? 'Simulation' : port) : '-';
  l.textContent = c ? (port === 'SIMULATION' ? 'Simulation active' : 'Connecté') : 'Déconnecté';
  l.classList.toggle('on', c);
}
function refreshServoChip() {
  const s = $('chipServo'), i = $('dxlId');
  if (s && i) s.textContent = 'AX-12A · ID ' + (i.value || 0);
}
(function buildShell() {
  const h = $('header'); if (!h) return;
  const path = location.pathname;
  const items = [['index.html', 'home', 'Accueil'], ['servo.html', 'servo', 'Servo'], ['continu.html', 'cont', 'Continu']];
  const side = document.createElement('aside');
  side.className = 'sidebar';
  side.innerHTML = items.map(([href, ic, lab]) =>
    `<a href="${href}" class="side-item ${path.endsWith(href) ? 'active' : ''}" title="${lab}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[ic]}</svg><span>${lab}</span></a>`).join('');
  document.body.prepend(side);
  h.outerHTML = `<header class="top">
    <div class="ttl"><small>SYSTÈME DE PILOTAGE DYNAMIXEL</small><h1>${h.dataset.title || ''}</h1></div>
    <div class="chips">
      <div class="chip"><small>PORT SÉRIE</small><b id="chipPort">-</b></div>
      <div class="chip"><small>LIAISON</small><b><span class="badge" id="chipLink">Déconnecté</span></b></div>
      <div class="chip"><small>SERVO</small><b id="chipServo">AX-12A · ID 1</b></div>
      <img class="logo-img" src="img/logo.png" alt="UM6P - EMINES">
    </div></header>`;
})();
