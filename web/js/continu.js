initConnBar(); startStream(); initScope();
let torque = false, led = false, running = false, dir = 'ccw', ready = false, paused = false;
const speed = () => parseInt($('spd').value);
function setTorqueUI(on) { torque = on; $('torque').textContent = on ? 'Couple : ON' : 'Activer Couple'; $('torque').classList.toggle('active', on); }

function setStopBtn(isPaused) {
  paused = isPaused;
  const b = $('stop');
  b.textContent = isPaused ? 'Reprendre' : 'STOP';
  b.classList.toggle('yellow', isPaused);
  b.classList.toggle('red', !isPaused);
}

function syncSpeed(v) {
  v = Math.max(0, Math.min(1023, Math.round(v)));
  $('spd').value = v;
  $('spdTxt').textContent = `${v} (${(v * 0.111).toFixed(1)} rpm)`;
}
$('spd').oninput = (e) => { syncSpeed(+e.target.value); if (running && $('live').checked) sendWheel(speed()); };

const sendWheel = (v) => API.post('/api/wheel', {id: getId(), speed: v, direction: dir});

async function ensureReady() {
  if (ready) return;
  await API.post('/api/mode', {id: getId(), mode: 'wheel'});     // limites 0 / 0
  await API.post('/api/torque', {id: getId(), enable: true});
  ready = true; setTorqueUI(true);
}
async function start(d) {
  setStopBtn(false);
  await ensureReady();
  dir = d; running = true;
  $('ccw').classList.toggle('active', d === 'ccw'); $('cw').classList.toggle('active', d === 'cw');
  sendWheel(speed());
}
function stopAll() {
  running = false;
  $('ccw').classList.remove('active'); $('cw').classList.remove('active');
  API.post('/api/stop', {id: getId(), mode: 'wheel'});
  setStopBtn(true);
}
$('ccw').onclick = () => start('ccw');
$('cw').onclick = () => start('cw');
$('stop').onclick = () => {
  if (!paused) stopAll();
  else start(dir);
};
$('torque').onclick = async () => {
  if (!torque) { await ensureReady(); return; }
  running = false;
  const j = await API.post('/api/torque', {id: getId(), enable: false});
  if (j.ok) { ready = false; setTorqueUI(false); setStopBtn(false); }
};
$('led').onclick = async () => {
  const j = await API.post('/api/led', {id: getId(), on: !led});
  if (j.ok) { led = !led; view3d.led = led; $('led').textContent = 'LED : ' + (led ? 'ON' : 'OFF'); $('led').classList.toggle('active', led); }
};
$('dxlId').addEventListener('change', () => { ready = false; setTorqueUI(false); });
const oldStatus = handlers.status;
handlers.status = (e) => { oldStatus(e); ready = false; setTorqueUI(false); };
syncSpeed(300);

view3d.mode = 'wheel';
handlers.telemetry = (e) => {
  fillTelemetry(e);
  view3d.rpm = e.speed_rpm; const rpm = e.speed_rpm;
  if ($('angleTxt')) $('angleTxt').textContent = `${Math.abs(rpm).toFixed(1)} rpm`;
  $('dirTxt').textContent = e.speed_raw === 0 ? 'Arrêté' : (rpm > 0 ? 'Anti-horaire' : 'Horaire') + ` · ${Math.abs(rpm)} rpm`;
  $('dirTxt').classList.toggle('on', e.speed_raw > 0);
};
handlers.timeout = () => { $('dirTxt').textContent = 'Pas de réponse'; $('dirTxt').classList.remove('on'); };
