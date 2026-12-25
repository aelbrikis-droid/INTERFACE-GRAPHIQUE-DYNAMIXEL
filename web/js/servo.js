initConnBar(); startStream(); initScope();
let torque = false, led = false, goal = 512, sweepTimer = null, ready = false, paused = false, wasSweep = false;
const toDeg = (p) => p * 300 / 1023;

function setStopBtn(isPaused) {
  paused = isPaused;
  const b = $('stop');
  b.textContent = isPaused ? 'Reprendre' : 'Stop';
  b.classList.toggle('yellow', isPaused);
  b.classList.toggle('red', !isPaused);
}

/* ---- consigne ---- */
function setGoal(pos) {
  goal = Math.max(0, Math.min(1023, Math.round(pos)));
  const d = toDeg(goal);
  $('posSlider').value = goal; $('posVal').value = goal; $('deg').value = d.toFixed(1);
  if ($('posPill')) $('posPill').textContent = `${d.toFixed(1)}° · ${goal}`;
  document.querySelectorAll('[data-deg]').forEach(b => b.classList.toggle('active', Math.abs(+b.dataset.deg - d) < 1.5));
  view3d.goal = d;
}
const speed = () => parseInt($('spdSlider').value);
function setTorqueUI(on) { torque = on; $('torque').textContent = on ? 'Couple : ON' : 'Activer Couple'; $('torque').classList.toggle('active', on); }

async function ensureReady() {
  if (ready) return;
  await API.post('/api/mode', {id: getId(), mode: 'servo'});      // limites 0..1023
  await API.post('/api/torque', {id: getId(), enable: true});
  ready = true; setTorqueUI(true);
}
async function sendMove() {
  setStopBtn(false);
  await ensureReady();
  API.post('/api/servo/move', {id: getId(), position: goal, speed: speed()});
}

function startSweep() {
  $('sweep').classList.add('active');
  let up = false;
  const step = () => { up = !up; setGoal((up ? +$('swB').value : +$('swA').value) * 1023 / 300); sendMove(); };
  step(); sweepTimer = setInterval(step, 3000);
}

$('posSlider').oninput = (e) => { setGoal(+e.target.value); if ($('live').checked) sendMove(); };
$('posVal').onchange = (e) => setGoal(+e.target.value);
$('deg').onchange = (e) => setGoal(+e.target.value * 1023 / 300);
$('spdSlider').oninput = () => $('spdTxt').textContent = `${speed()} (${(speed() * 0.111).toFixed(1)} rpm)`;
document.querySelectorAll('[data-deg]').forEach(b => b.onclick = () => { setGoal(+b.dataset.deg * 1023 / 300); sendMove(); });
$('send').onclick = sendMove;
$('stop').onclick = () => {
  if (!paused) {
    wasSweep = Boolean(sweepTimer);
    clearInterval(sweepTimer); sweepTimer = null; $('sweep').classList.remove('active');
    API.post('/api/stop', {id: getId(), mode: 'servo'});
    setStopBtn(true);
  } else {
    if (wasSweep) { wasSweep = false; startSweep(); }
    else sendMove();
  }
};
$('torque').onclick = async () => {
  if (!torque) { await ensureReady(); return; }
  const j = await API.post('/api/torque', {id: getId(), enable: false});
  if (j.ok) { ready = false; setTorqueUI(false); setStopBtn(false); }
};
$('led').onclick = async () => {
  const j = await API.post('/api/led', {id: getId(), on: !led});
  if (j.ok) { led = !led; view3d.led = led; $('led').textContent = 'LED : ' + (led ? 'ON' : 'OFF'); $('led').classList.toggle('active', led); }
};
$('sweep').onclick = () => {
  if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; $('sweep').classList.remove('active'); return; }
  startSweep();
};
$('dxlId').addEventListener('change', () => { ready = false; setTorqueUI(false); });
const oldStatus = handlers.status;
handlers.status = (e) => { oldStatus(e); ready = false; setTorqueUI(false); };

setGoal(512); $('spdSlider').oninput();
handlers.telemetry = (e) => {
  fillTelemetry(e);
  view3d.angle = e.deg; $('angleTxt').textContent = e.deg + '°';
  $('state').textContent = Math.abs(e.position - goal) < 4 ? 'Position atteinte' : 'En mouvement';
  $('state').classList.toggle('on', Math.abs(e.position - goal) < 4);
};
handlers.timeout = () => { $('state').textContent = 'Pas de réponse'; $('state').classList.remove('on'); };
