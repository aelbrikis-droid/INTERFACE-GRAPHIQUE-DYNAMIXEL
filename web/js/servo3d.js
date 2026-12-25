/* Vue 3D complète du banc DYNAMIXEL AX-12A :
   Arduino Mega 2560 + Breadboard (74LS241 + 10 kΩ) + Alimentation 10 V + Servomoteur AX-12A
   Animation temps réel : LEDs TX/RX/ON sur l'Arduino, impulsions lumineuses sur les fils,
   affichage tension sur l'alimentation, LED du servo et rotation du palonnier. */
const view3d = {
  angle: 150, goal: 150, rpm: 0, mode: 'servo',
  connected: false, voltage: 10.0, led: false,
  pulseTx() {}, pulseRx() {}
};

(async function () {
  const el = document.getElementById('view3d');
  if (!el) return;
  let THREE;
  try { THREE = await import('./three.module.min.js'); }
  catch (e) { el.textContent = 'Vue 3D indisponible (Three.js non chargé)'; return; }

  const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true});
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 1200);

  /* ---- éclairage ---- */
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa4b2, 1.3));
  const key = new THREE.DirectionalLight(0xffffff, 1.85); key.position.set(60, 180, 90); scene.add(key);
  const side = new THREE.DirectionalLight(0xdbe6ff, 0.85); side.position.set(-140, 70, 60); scene.add(side);
  const back = new THREE.DirectionalLight(0xffffff, 0.55); back.position.set(40, 50, -140); scene.add(back);

  const mat = (c, r = 0.45, m = 0.05) => new THREE.MeshStandardMaterial({color: c, roughness: r, metalness: m});
  const black = mat(0x1a1b1e, 0.5), blackD = mat(0x0e0f11, 0.55), gloss = mat(0x0c0d0f, 0.22, 0.15);
  const silver = mat(0xc9ced6, 0.28, 0.9), darkMetal = mat(0x4a515c, 0.35, 0.7);
  const holeMat = new THREE.MeshBasicMaterial({color: 0x040405});
  const orange = mat(0xe67e22, 0.4, 0.2);

  const bench = new THREE.Group(); scene.add(bench);
  const add = (geo, m, x, y, z, parent = bench) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o;
  };
  const Y0 = -20; // niveau du plan de travail

  /* ---- ombre douce sous l'ensemble ---- */
  const makeShadow = (w, h, x, z, op = 0.32) => {
    const sc = document.createElement('canvas'); sc.width = sc.height = 128;
    const sg = sc.getContext('2d'), gr = sg.createRadialGradient(64, 64, 10, 64, 64, 62);
    gr.addColorStop(0, `rgba(18,35,65,${op})`); gr.addColorStop(1, 'rgba(18,35,65,0)');
    sg.fillStyle = gr; sg.fillRect(0, 0, 128, 128);
    const sh = add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false}), x, Y0 + 0.05, z);
    sh.rotation.x = -Math.PI / 2;
  };

  /* ========================================================================
     1. ARDUINO MEGA 2560 (à gauche)
     ======================================================================== */
  const ard = new THREE.Group(); ard.position.set(-82, Y0 + 2, 14); bench.add(ard);
  makeShadow(115, 76, -82, 14, 0.28);

  // PCB bleu-vert Arduino avec sérigraphie
  const ac = document.createElement('canvas'); ac.width = 512; ac.height = 280;
  const ag = ac.getContext('2d');
  ag.fillStyle = '#007a8e'; ag.fillRect(0, 0, 512, 280);
  ag.strokeStyle = 'rgba(255,255,255,0.65)'; ag.lineWidth = 2;
  ag.strokeRect(10, 10, 492, 260);
  // pistes décoratives
  ag.strokeStyle = 'rgba(0,165,190,0.55)'; ag.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    ag.beginPath(); ag.moveTo(180, 75 + i * 8); ag.lineTo(360, 75 + i * 8); ag.stroke();
  }
  // logo ∞ + texte ARDUINO MEGA 2560
  ag.fillStyle = '#ffffff'; ag.strokeStyle = '#ffffff'; ag.lineWidth = 5;
  ag.beginPath(); ag.arc(285, 198, 14, 0, 7); ag.stroke();
  ag.beginPath(); ag.arc(317, 198, 14, 0, 7); ag.stroke();
  ag.font = 'bold 26px Arial'; ag.fillText('ARDUINO', 342, 200);
  ag.font = 'bold 22px Arial'; ag.fillText('MEGA', 342, 224);
  ag.font = '13px monospace'; ag.fillStyle = '#d9f4f8';
  ag.fillText('2560', 414, 224);
  ag.fillText('DIGITAL (PWM~)', 135, 36);
  ag.fillText('COMMUNICATION', 288, 36);
  ag.fillText('POWER', 138, 250);
  ag.fillText('ANALOG IN', 240, 250);
  ag.font = 'bold 12px monospace';
  ag.fillText('ON', 318, 90);
  ag.fillText('TX', 110, 92);
  ag.fillText('RX', 110, 114);
  ag.fillText('L', 112, 68);
  const aTex = new THREE.CanvasTexture(ac); aTex.colorSpace = THREE.SRGBColorSpace; aTex.anisotropy = 8;

  const pcbMat = mat(0x006f82, 0.45, 0.05);
  const pcbTop = new THREE.MeshStandardMaterial({map: aTex, roughness: 0.4, metalness: 0.05});
  add(new THREE.BoxGeometry(86, 1.8, 48), [pcbMat, pcbMat, pcbTop, pcbMat, pcbMat, pcbMat], 0, 0, 0, ard);

  // Port USB-B métallique + câble USB vers le PC
  add(new THREE.BoxGeometry(14, 9.5, 11), silver, -40, 5.5, -10, ard);
  add(new THREE.BoxGeometry(8, 7.5, 9.5), black, -50, 5.5, -10, ard);
  // Jack d'alimentation noir
  add(new THREE.BoxGeometry(12, 9.5, 8.5), blackD, -39, 5.5, 16, ard);
  // Microcontrôleur ATmega2560 central
  add(new THREE.BoxGeometry(14, 1.8, 14), blackD, -4, 1.7, 0, ard);
  // Condensateurs électrolytiques argentés
  add(new THREE.CylinderGeometry(3.2, 3.2, 5.5, 20), silver, -25, 3.5, 14, ard);
  add(new THREE.CylinderGeometry(3.2, 3.2, 5.5, 20), silver, -17, 3.5, 14, ard);
  // Quartz + bouton Reset
  add(new THREE.BoxGeometry(6, 2.2, 3), silver, -20, 1.9, -4, ard);
  add(new THREE.BoxGeometry(5.5, 2.2, 5.5), mat(0xe8edf2, 0.4), 16, 1.9, 1, ard);
  add(new THREE.CylinderGeometry(1.7, 1.7, 1.5, 16), mat(0xc83232, 0.4), 16, 3.2, 1, ard);

  // Barrettes de broches (haut, bas, droite double rangée)
  add(new THREE.BoxGeometry(56, 6.2, 2.6), blackD, 3, 3.9, -21.5, ard);   // PWM + Communication (D2, TX2, RX2)
  add(new THREE.BoxGeometry(52, 6.2, 2.6), blackD, -1, 3.9, 21.5, ard);   // Power (5V, GND) + Analog
  add(new THREE.BoxGeometry(5.2, 6.2, 40), blackD, 39.5, 3.9, 0, ard);    // Digital 22-53

  // LEDs SMD de l'Arduino (ON verte, TX orange, RX orange, L jaune) + halos lumineux
  const makeLed = (x, y, z, colorHex, parent) => {
    const m = new THREE.MeshStandardMaterial({color: 0x222222, emissive: colorHex, emissiveIntensity: 0.05, roughness: 0.25});
    const body = add(new THREE.BoxGeometry(2.6, 1.2, 1.5), m, x, y, z, parent);
    const gm = new THREE.MeshBasicMaterial({color: colorHex, transparent: true, opacity: 0, depthWrite: false});
    const halo = add(new THREE.SphereGeometry(2.8, 12, 12), gm, x, y + 0.4, z, parent);
    return {
      set(v) {
        m.emissiveIntensity = 0.08 + v * 2.8;
        gm.opacity = v * 0.45;
        halo.scale.setScalar(0.75 + v * 0.65);
      },
      body
    };
  };
  const ledON = makeLed(11, 1.5, -9, 0x22e56b, ard);
  const ledL  = makeLed(-21, 1.5, -13, 0xffcc22, ard);
  const ledTX = makeLed(-21, 1.5, -8.5, 0xff8811, ard);
  const ledRX = makeLed(-21, 1.5, -4.5, 0xff8811, ard);

  /* ========================================================================
     2. BREADBOARD + 74LS241 + RÉSISTANCE 10 kΩ (au centre)
     ======================================================================== */
  const bb = new THREE.Group(); bb.position.set(4, Y0 + 3.2, 14); bench.add(bb);
  makeShadow(80, 62, 4, 14, 0.25);

  // Texture de la breadboard (rails + / - et matrice de trous)
  const bc = document.createElement('canvas'); bc.width = 512; bc.height = 360;
  const bg = bc.getContext('2d');
  bg.fillStyle = '#f3f5f8'; bg.fillRect(0, 0, 512, 360);
  // rails haut et bas
  bg.strokeStyle = '#d93636'; bg.lineWidth = 4;
  bg.beginPath(); bg.moveTo(16, 22); bg.lineTo(496, 22); bg.moveTo(16, 338); bg.lineTo(496, 338); bg.stroke();
  bg.strokeStyle = '#2669c8';
  bg.beginPath(); bg.moveTo(16, 56); bg.lineTo(496, 56); bg.moveTo(16, 304); bg.lineTo(496, 304); bg.stroke();
  // rainure centrale
  bg.fillStyle = '#dce2ea'; bg.fillRect(0, 170, 512, 20);
  // grille de trous
  bg.fillStyle = '#485466';
  for (let col = 0; col < 30; col++) {
    const cx = 24 + col * 16;
    if (col % 6 !== 5) {
      bg.fillRect(cx - 2, 32, 4, 4); bg.fillRect(cx - 2, 44, 4, 4);
      bg.fillRect(cx - 2, 312, 4, 4); bg.fillRect(cx - 2, 324, 4, 4);
    }
    for (let r = 0; r < 5; r++) {
      bg.fillRect(cx - 2, 82 + r * 17, 4, 4);
      bg.fillRect(cx - 2, 204 + r * 17, 4, 4);
    }
  }
  const bTex = new THREE.CanvasTexture(bc); bTex.colorSpace = THREE.SRGBColorSpace; bTex.anisotropy = 8;
  const bbSide = mat(0xe6ebf0, 0.55);
  const bbTop = new THREE.MeshStandardMaterial({map: bTex, roughness: 0.5});
  add(new THREE.BoxGeometry(68, 6.4, 48), [bbSide, bbSide, bbTop, bbSide, bbSide, bbSide], 0, 0, 0, bb);

  // Circuit intégré 74LS241 (DIP-20) au centre
  const ic = new THREE.Group(); ic.position.set(0, 4.9, 0); bb.add(ic);
  const icC = document.createElement('canvas'); icC.width = 256; icC.height = 96;
  const icG = icC.getContext('2d');
  icG.fillStyle = '#1f2228'; icG.fillRect(0, 0, 256, 96);
  icG.fillStyle = '#333842'; icG.beginPath(); icG.arc(0, 48, 16, -Math.PI / 2, Math.PI / 2); icG.fill();
  icG.fillStyle = '#d7dde6'; icG.font = 'bold 34px monospace'; icG.textAlign = 'center';
  icG.fillText('74LS241', 132, 60);
  const icTex = new THREE.CanvasTexture(icC); icTex.colorSpace = THREE.SRGBColorSpace;
  const icSide = mat(0x1b1d22, 0.5);
  add(new THREE.BoxGeometry(26, 3.4, 8.2), [icSide, icSide, new THREE.MeshStandardMaterial({map: icTex, roughness: 0.45}), icSide, icSide, icSide], 0, 0, 0, ic);
  for (let i = 0; i < 10; i++) {
    const px = -11.2 + i * 2.48;
    add(new THREE.BoxGeometry(0.65, 3.2, 0.45), silver, px, -1.6, -4.3, ic);
    add(new THREE.BoxGeometry(0.65, 3.2, 0.45), silver, px, -1.6, 4.3, ic);
  }

  // Résistance pull-up 10 kΩ (Marron - Noir - Orange - Or) reliant rail +5V bas à DATA
  const res = new THREE.Group(); res.position.set(2, 4.7, 14.5); bb.add(res);
  const resBody = add(new THREE.CylinderGeometry(1.15, 1.15, 6.2, 16), mat(0xd8b482, 0.55), 0, 0, 0, res);
  resBody.rotation.x = Math.PI / 2;
  [[-1.8, 0x6b3a19], [-0.5, 0x111111], [0.8, 0xe67300], [2.1, 0xd4af37]].forEach(([rz, col]) => {
    const band = add(new THREE.CylinderGeometry(1.2, 1.2, 0.65, 16), mat(col, 0.4), 0, 0, rz, res);
    band.rotation.x = Math.PI / 2;
  });
  add(new THREE.CylinderGeometry(0.25, 0.25, 2.8, 8), silver, 0, -1.1, -3.5, res);
  add(new THREE.CylinderGeometry(0.25, 0.25, 2.8, 8), silver, 0, -1.1, 3.5, res);

  // Bornier vert 2 broches (+10V / GND) en haut à droite de la breadboard (dégagé)
  const term = new THREE.Group(); term.position.set(24, 6.2, -9); bb.add(term);
  add(new THREE.BoxGeometry(10, 6.8, 6.5), mat(0x289652, 0.45), 0, 0, 0, term);
  add(new THREE.BoxGeometry(3.2, 3.0, 1.0), blackD, -2.3, -1.0, 3.0, term);   // borne GND (-)
  add(new THREE.BoxGeometry(3.2, 3.0, 1.0), blackD, 2.3, -1.0, 3.0, term);    // borne +10V (+)
  add(new THREE.CylinderGeometry(1.3, 1.3, 0.8, 16), silver, -2.3, 3.4, 0, term);
  add(new THREE.CylinderGeometry(1.3, 1.3, 0.8, 16), silver, 2.3, 3.4, 0, term);

  /* ========================================================================
     3. ALIMENTATION DE LABORATOIRE 10.0 V (à l'arrière, écran incliné lisible)
     ======================================================================== */
  const psu = new THREE.Group(); psu.position.set(36, Y0 + 13, -42); psu.rotation.x = -0.32; bench.add(psu);
  makeShadow(58, 42, 36, -42, 0.28);

  add(new THREE.BoxGeometry(44, 26, 28), mat(0xdde3ec, 0.45, 0.1), 0, 0, 0, psu);
  add(new THREE.BoxGeometry(41, 23, 1.2), mat(0xeff3f8, 0.5), 0, 0, 14.1, psu);
  // Écran LCD vert dynamique affichant la tension temps réel
  const pc = document.createElement('canvas'); pc.width = 256; pc.height = 96;
  const pg = pc.getContext('2d');
  const pTex = new THREE.CanvasTexture(pc); pTex.colorSpace = THREE.SRGBColorSpace;
  let lastVoltTxt = '';
  function drawPsuScreen(v) {
    const txt = (v > 0.5 ? v : 10.0).toFixed(1) + ' V';
    if (txt === lastVoltTxt) return;
    lastVoltTxt = txt;
    pg.fillStyle = '#0c1c14'; pg.fillRect(0, 0, 256, 96);
    pg.strokeStyle = '#274435'; pg.lineWidth = 4; pg.strokeRect(4, 4, 248, 88);
    pg.fillStyle = '#3ef285'; pg.font = 'bold 54px monospace'; pg.textAlign = 'center';
    pg.fillText(txt, 128, 67);
    pTex.needsUpdate = true;
  }
  drawPsuScreen(10.0);
  add(new THREE.PlaneGeometry(32, 10.5), new THREE.MeshBasicMaterial({map: pTex}), 0, 5, 14.8, psu);
  // Boutons rotatifs + bornes banane (- noire, + rouge)
  const knobL = add(new THREE.CylinderGeometry(2.6, 2.8, 3, 20), darkMetal, -12, -4, 15.6, psu); knobL.rotation.x = Math.PI / 2;
  const knobR = add(new THREE.CylinderGeometry(2.6, 2.8, 3, 20), darkMetal, 12, -4, 15.6, psu); knobR.rotation.x = Math.PI / 2;
  const postNeg = add(new THREE.CylinderGeometry(2.0, 2.0, 3.2, 16), blackD, -7, -9, 15.6, psu); postNeg.rotation.x = Math.PI / 2;
  const postPos = add(new THREE.CylinderGeometry(2.0, 2.0, 3.2, 16), mat(0xd13232, 0.35), 7, -9, 15.6, psu); postPos.rotation.x = Math.PI / 2;

  /* ========================================================================
     4. SERVOMOTEUR DYNAMIXEL AX-12A (à droite, modèle fidèle + LED)
     ======================================================================== */
  const servo = new THREE.Group(); servo.position.set(82, 0, 16); bench.add(servo);
  makeShadow(66, 72, 82, 16, 0.34);

  const W = 32, H = 38, L = 50, rr = 2.5, s = new THREE.Shape();
  s.moveTo(-W / 2 + rr, -H / 2); s.lineTo(W / 2 - rr, -H / 2); s.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + rr);
  s.lineTo(W / 2, H / 2 - rr); s.quadraticCurveTo(W / 2, H / 2, W / 2 - rr, H / 2); s.lineTo(-W / 2 + rr, H / 2);
  s.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - rr); s.lineTo(-W / 2, -H / 2 + rr); s.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + rr, -H / 2);
  const bodyGeo = new THREE.ExtrudeGeometry(s, {depth: L - 1.6, bevelEnabled: true, bevelSize: .8, bevelThickness: .8, bevelSegments: 3, curveSegments: 8});
  bodyGeo.translate(0, 0, -(L - 1.6) / 2);
  add(bodyGeo, black, 0, 0, 0, servo);

  const topY = H / 2 + 0.8;
  add(new THREE.BoxGeometry(25.6, 1.4, 46), gloss, 0, topY + 0.2, 0, servo);
  const lidY = topY + 0.9;

  for (const sx of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const z = -20.5 + i * 8.2;
      add(new THREE.BoxGeometry(1.6, 3.4, 4.6), blackD, sx * 16.7, topY - 2.2, z, servo);
      add(new THREE.BoxGeometry(2.0, 0.3, 2.0), holeMat, sx * 14.5, topY + 0.15, z + 4.1, servo);
    }
  }
  for (const [x, z] of [[-14, -22.5], [14, 22.5], [-14, 22.5], [14, -22.5]]) {
    add(new THREE.CylinderGeometry(1.3, 1.3, 0.8, 16), silver, x, topY + 0.3, z, servo);
  }

  add(new THREE.BoxGeometry(34, 2.4, 51.5), blackD, 0, -H / 2 - 0.4, 0, servo);
  for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) {
    add(new THREE.BoxGeometry(3.4, 5.2, 5.6), black, sx * 16.8, -H / 2 + 1.6, -20.8 + i * 8.32, servo);
    add(new THREE.BoxGeometry(2.4, 0.2, 2.0), holeMat, sx * 16.8, -H / 2 + 4.3, -20.8 + i * 8.32, servo);
  }
  for (const sz of [-1, 1]) for (const x of [-11, 0, 11]) {
    add(new THREE.BoxGeometry(7, 5.2, 3.4), black, x, -H / 2 + 1.6, sz * 26.2, servo);
  }

  // Autocollant Q.C. PASS
  const qc = document.createElement('canvas'); qc.width = qc.height = 256;
  const qg = qc.getContext('2d'); qg.fillStyle = '#0d0e10'; qg.beginPath(); qg.arc(128, 128, 126, 0, 7); qg.fill();
  qg.strokeStyle = '#d7dbe0'; qg.lineWidth = 6; qg.beginPath(); qg.arc(128, 128, 112, 0, 7); qg.stroke();
  qg.fillStyle = '#d7dbe0'; qg.textAlign = 'center'; qg.font = 'bold 44px Georgia, serif';
  qg.fillText('Q.C.', 128, 100); qg.fillText('PASS', 128, 148); qg.fillText('16.10', 128, 196);
  const qcTex = new THREE.CanvasTexture(qc); qcTex.colorSpace = THREE.SRGBColorSpace;
  add(new THREE.CircleGeometry(7.2, 40), new THREE.MeshStandardMaterial({map: qcTex, roughness: .6}), 0, -5, L / 2 + 0.05, servo);

  // LED rouge réelle du servomoteur AX-12A (sur l'arrière du boîtier)
  const servoLed = makeLed(0, 11, L / 2 + 0.4, 0xff2222, servo);

  // Étiquette blanche sur le dessus
  const lc = document.createElement('canvas'); lc.width = 640; lc.height = 300;
  const lg = lc.getContext('2d'); lg.fillStyle = '#f1f2f4'; lg.fillRect(0, 0, 640, 300);
  lg.fillStyle = '#111'; lg.textAlign = 'center';
  lg.font = 'bold 54px Arial'; lg.fillText('DYNAMIXEL', 320, 78);
  lg.fillStyle = '#fff'; lg.fillRect(70, 100, 500, 112); lg.strokeStyle = '#111'; lg.lineWidth = 6; lg.strokeRect(70, 100, 500, 112);
  lg.fillStyle = '#111'; lg.font = 'bold 100px Arial'; lg.fillText('AX-12A', 320, 190);
  lg.font = '34px Arial'; lg.fillText('www.robotis.com', 320, 262);
  const lTex = new THREE.CanvasTexture(lc); lTex.colorSpace = THREE.SRGBColorSpace; lTex.anisotropy = 8;
  const label = add(new THREE.PlaneGeometry(21, 9.8), new THREE.MeshStandardMaterial({map: lTex, roughness: .5}), 0, lidY + 0.03, 11, servo);
  label.rotation.x = -Math.PI / 2;

  // Axe de sortie + échelle + palonnier
  const HZ = -12;
  add(new THREE.CylinderGeometry(12.6, 12.9, 1.8, 48), blackD, 0, lidY + 0.9, HZ, servo);
  const collarTop = lidY + 1.8;

  const scale = new THREE.Group(); scale.position.set(0, collarTop + 0.02, HZ); servo.add(scale);
  const phiOf = (d) => (d - 150) * Math.PI / 180;
  const tickMajor = new THREE.MeshBasicMaterial({color: 0xe6e9ee}), tickMinor = new THREE.MeshBasicMaterial({color: 0x8d949e});
  for (let d = 0; d <= 300; d += 10) {
    const major = d % 30 === 0, p = phiOf(d), rad = 11.9;
    const t = new THREE.Mesh(new THREE.BoxGeometry(major ? .55 : .3, .1, major ? 1.3 : .8), major ? tickMajor : tickMinor);
    t.position.set(rad * Math.sin(p), 0, rad * Math.cos(p)); t.rotation.y = p; scale.add(t);
  }
  const goalG = new THREE.Group(); goalG.position.set(0, collarTop + 0.3, HZ); servo.add(goalG);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.6, 3), orange);
  cone.rotation.x = -Math.PI / 2; cone.position.z = 13.9; goalG.add(cone);

  const horn = new THREE.Group(); horn.position.set(0, collarTop + 1.9, HZ); servo.add(horn);
  add(new THREE.CylinderGeometry(11, 11, 3.8, 64), mat(0x232428, 0.55, 0.05), 0, 0, 0, horn);
  const topH = 1.92;
  const ring = (n, r, rad, off) => { for (let i = 0; i < n; i++) { const a = off + i * 2 * Math.PI / n;
    const h = new THREE.Mesh(new THREE.CircleGeometry(r, 18), holeMat); h.rotation.x = -Math.PI / 2;
    h.position.set(rad * Math.sin(a), topH, rad * Math.cos(a)); horn.add(h); } };
  ring(4, 1.15, 8.0, Math.PI / 4);
  ring(4, 0.75, 5.6, 0);
  ring(4, 0.6, 9.4, 0);
  add(new THREE.CylinderGeometry(2.7, 2.7, 0.9, 32), silver, 0, topH + 0.3, 0, horn);
  for (const a of [0, Math.PI / 2]) { const sl = add(new THREE.BoxGeometry(4, 0.12, 0.55), holeMat, 0, topH + 0.78, 0, horn); sl.rotation.y = a + 0.5; }
  add(new THREE.CircleGeometry(.9, 16), new THREE.MeshBasicMaterial({color: 0xf0f0f0}), 0, topH + 0.01, 0, horn)
    .position.set(0, topH + 0.01, 9.9);
  horn.children[horn.children.length - 1].rotation.x = -Math.PI / 2;

  /* ========================================================================
     5. FILS 3D ORGANISÉS (zéro collision avec les solides, fidèles au schéma)
     ======================================================================== */
  const makeWire = (pts, color, radius = 0.58) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'catmullrom', 0.22);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 44, radius, 8, false), mat(color, 0.45, 0.05));
    bench.add(mesh);
    return curve;
  };
  const Yb = Y0 + 6.5; // surface supérieure de la breadboard
  const Ya = Y0 + 9.0; // sommet des barrettes Arduino

  // Repères breadboard (bb centrée en x=4, z=14, x ∈ [-30, 38], z ∈ [-10, 38]) :
  // - 74LS241 haut (z=8.5) : pin20=-7.2, pin19=-4.7, pin18=-2.2, pin17=+0.2
  // - 74LS241 bas (z=19.5) : pin1=-7.2,  pin2=-4.7,  pin3=-2.2,  pin10=+15.1
  // - Rails : +5V haut z=-6.5, +5V bas z=35.5, GND bas z=31.0
  // - Résistance 10 kΩ : x=6, pattes à z=25.0 (DATA) et z=32.0 (vers +5V bas)
  // - Bornier vert : GND(-)=(25.7, 5.0), +10V(+)=(30.3, 5.0)

  // --- SIGNAUX ARDUINO -> 74LS241 (3 arcs parallèles bien séparés au-dessus) ---
  // Orange : Arduino D2 -> 74LS241 pin 19, puis pont plat propre autour du CI vers pin 1
  makeWire([[-80, Ya, -7.5], [-80, Ya + 5, -7.5], [-66, Ya + 11, -18], [-22, Yb + 12, -16], [-4.7, Yb + 6, 6.5], [-4.7, Yb, 8.2]], 0xe67e22);
  makeWire([[-4.7, Yb, 8.2], [-4.7, Yb + 1.4, 7.2], [-14.0, Yb + 1.4, 7.2], [-14.0, Yb + 1.4, 20.5], [-7.2, Yb + 1.4, 20.5], [-7.2, Yb, 19.5]], 0xe67e22, 0.50);

  // Vert : Arduino TX2 (16) -> 74LS241 pin 17
  makeWire([[-64, Ya, -7.5], [-64, Ya + 5, -7.5], [-46, Ya + 13, -15], [-12, Yb + 12, -11], [0.2, Yb + 6, 6.5], [0.2, Yb, 8.2]], 0x1e9b52);

  // Jaune : Arduino RX2 (17) -> 74LS241 pin 18
  makeWire([[-61, Ya, -7.5], [-61, Ya + 4, -7.5], [-42, Ya + 9, -11], [-12, Yb + 8.5, -7], [-2.2, Yb + 5, 6.5], [-2.2, Yb, 8.2]], 0xe8c525);

  // --- BUS DATA (MARRON) : 74LS241 pin 2 & pin 3 -> pull-up 10 kΩ -> AX-12A DATA ---
  makeWire([[-4.7, Yb, 19.5], [-4.7, Yb + 1.3, 21.8], [-2.2, Yb + 1.3, 21.8], [-2.2, Yb, 19.5]], 0x7c4a24, 0.50);
  makeWire([[-2.2, Yb, 19.5], [-2.2, Yb + 1.4, 24.5], [6.0, Yb + 1.4, 24.5], [38, Yb + 3.5, 24.5], [56, Y0 + 9, 23], [65, Y0 + 9, 22]], 0x7c4a24);

  // --- ALIMENTATION +5V LOGIQUE (ROUGE) : contourne proprement les solides ---
  // Arduino 5V -> devant la carte -> monte proprement dans le rail +5V bas
  makeWire([[-88, Ya, 35.5], [-88, Ya + 3, 38], [-76, Y0 + 4, 46], [-34, Y0 + 4, 46], [-24, Yb + 4, 38], [-24, Yb, 35.5]], 0xd13232);
  // Pont plat rail +5V bas -> rail +5V haut (bord gauche de la breadboard, sans traverser le solide)
  makeWire([[-24, Yb, 35.5], [-24, Yb + 1.2, 34], [-24, Yb + 1.2, -5], [-24, Yb, -6.5]], 0xd13232, 0.50);
  // Rail +5V haut -> 74LS241 pin 20 (VCC)
  makeWire([[-7.2, Yb, -6.5], [-7.2, Yb + 1.2, -5], [-7.2, Yb + 1.2, 6.5], [-7.2, Yb, 8.2]], 0xd13232, 0.50);
  // Rail +5V bas -> patte basse résistance 10 kΩ (x=6, z=32 -> z=35.5)
  makeWire([[6.0, Yb, 35.5], [6.0, Yb + 1.2, 33.8], [6.0, Yb, 32.0]], 0xd13232, 0.48);

  // --- MASSE COMMUNE GND (NOIR) : zéro traversée de solide ---
  // Arduino GND -> devant la carte -> monte proprement dans le rail GND bas
  makeWire([[-84, Ya, 35.5], [-84, Ya + 2.5, 37.5], [-72, Y0 + 3.5, 42.5], [-34, Y0 + 3.5, 42.5], [-18, Yb + 3.5, 34], [-18, Yb, 31.0]], 0x1e2228);
  // 74LS241 pin 10 (GND) -> rail GND bas (tout droit)
  makeWire([[15.1, Yb, 19.5], [15.1, Yb + 1.2, 21.5], [15.1, Yb + 1.2, 29.5], [15.1, Yb, 31.0]], 0x1e2228, 0.50);
  // Bornier vert (-) -> rail GND bas (ligne droite sur la droite de la breadboard)
  makeWire([[25.7, Yb + 2, 8.2], [25.7, Yb + 1.3, 14], [25.7, Yb + 1.3, 29.5], [25.7, Yb, 31.0]], 0x1e2228, 0.52);

  // --- ALIMENTATION SERVO 10 V VIA BORNIER VERT (haut-droite, 100% dégagé) ---
  // PSU (-) -> Bornier vert (-)
  makeWire([[29, Y0 + 6, -26], [26.5, Y0 + 9, -14], [25.7, Yb + 6, -2], [25.7, Yb + 4, 2.5]], 0x1e2228, 0.66);
  // PSU (+) -> Bornier vert (+)
  makeWire([[43, Y0 + 6, -26], [38, Y0 + 9, -14], [31.5, Yb + 6, -2], [30.3, Yb + 4, 2.5]], 0xd13232, 0.68);
  // Bornier vert (+) -> AX-12A VDD (fil rouge, direct et dégagé)
  makeWire([[30.3, Yb + 3, 8.2], [44, Yb + 5, 7], [56, Y0 + 9, 8], [65, Y0 + 9, 10]], 0xd13232, 0.68);
  // Bornier vert (-) -> AX-12A GND (fil noir, parallèle sous le fil rouge)
  makeWire([[25.7, Yb + 3, 8.2], [44, Yb + 3.5, 13], [56, Y0 + 6, 15], [65, Y0 + 6, 16]], 0x1e2228, 0.64);

  // Câble USB noir sortant de l'Arduino
  makeWire([[-132, Y0 + 7.5, 4], [-150, Y0 + 6, -4], [-170, Y0 + 2, -18]], 0x16181c, 1.5);

  let txFlash = 0, rxFlash = 0, lFlash = 0;
  view3d.pulseTx = () => {
    txFlash = 1.0; lFlash = 0.8;
  };
  view3d.pulseRx = (strong = true) => {
    rxFlash = Math.max(rxFlash, strong ? 0.95 : 0.45);
  };

  /* ========================================================================
     6. CAMÉRA ORBITALE + PRÉRÉGLAGES (Circuit / Servo / Arduino)
     ======================================================================== */
  const PRESETS = {
    circuit: {az: -0.05, el: 0.76, dist: 295, tx: -6, ty: -6, tz: 2},
    servo:   {az: -0.68, el: 0.62, dist: 140, tx: 82, ty: 2, tz: 16},
    arduino: {az: 0.20,  el: 0.85, dist: 145, tx: -82, ty: -12, tz: 14}
  };
  let az = PRESETS.circuit.az, el_ = PRESETS.circuit.el, dist = PRESETS.circuit.dist;
  let tAz = az, tEl = el_, tDist = dist, camLerp = false;
  const target = new THREE.Vector3(PRESETS.circuit.tx, PRESETS.circuit.ty, PRESETS.circuit.tz);
  const tTarget = target.clone();

  // Boutons discrets de changement de vue en haut à droite du canvas 3D
  const bar = document.createElement('div');
  bar.style.cssText = 'position:absolute;top:8px;right:10px;display:flex;gap:5px;z-index:3';
  [['circuit', 'Circuit'], ['servo', 'Servo'], ['arduino', 'Arduino']].forEach(([k, lab], idx) => {
    const b = document.createElement('button');
    b.className = 'btn sm' + (idx === 0 ? ' active' : '');
    b.textContent = lab;
    b.onclick = () => {
      bar.querySelectorAll('button').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      const p = PRESETS[k];
      tAz = p.az; tEl = p.el; tDist = p.dist; tTarget.set(p.tx, p.ty, p.tz); camLerp = true;
    };
    bar.appendChild(b);
  });
  el.appendChild(bar);

  function placeCamera() {
    camera.position.set(
      target.x + dist * Math.cos(el_) * Math.sin(az),
      target.y + dist * Math.sin(el_),
      target.z + dist * Math.cos(el_) * Math.cos(az)
    );
    camera.lookAt(target);
  }

  const cvEl = renderer.domElement; let drag = null;
  cvEl.style.cursor = 'grab';
  cvEl.addEventListener('pointerdown', e => {
    camLerp = false; drag = [e.clientX, e.clientY];
    cvEl.setPointerCapture(e.pointerId); cvEl.style.cursor = 'grabbing';
  });
  cvEl.addEventListener('pointerup', () => { drag = null; cvEl.style.cursor = 'grab'; });
  cvEl.addEventListener('pointermove', e => {
    if (!drag) return;
    az -= (e.clientX - drag[0]) * 0.008;
    el_ = Math.max(0.12, Math.min(1.5, el_ + (e.clientY - drag[1]) * 0.008));
    drag = [e.clientX, e.clientY];
  });
  cvEl.addEventListener('wheel', e => {
    e.preventDefault(); camLerp = false;
    dist = Math.max(85, Math.min(460, dist * (1 + e.deltaY * 0.001)));
  }, {passive: false});

  function resize() {
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); cvEl.style.width = '100%'; cvEl.style.height = '100%';
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el); resize();

  /* ---- boucle d'animation ---- */
  let cur = view3d.angle, curGoal = view3d.goal, spin = 0, last = performance.now();
  (function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const k = Math.min(1, dt * 14);

    // Rotation du palonnier AX-12A
    if (view3d.mode === 'wheel') {
      spin += view3d.rpm * 6 * dt * Math.PI / 180;
      horn.rotation.y = spin; scale.visible = false; goalG.visible = false;
    } else {
      cur += (view3d.angle - cur) * k; curGoal += (view3d.goal - curGoal) * k;
      horn.rotation.y = phiOf(cur); goalG.rotation.y = phiOf(curGoal);
      scale.visible = true; goalG.visible = true;
    }

    // LEDs Arduino + LED AX-12A + écran alimentation
    txFlash = Math.max(0, txFlash - dt * 4.5);
    rxFlash = Math.max(0, rxFlash - dt * 4.5);
    lFlash  = Math.max(0, lFlash - dt * 3.5);
    ledON.set(view3d.connected ? 0.85 : 0.06);
    ledTX.set(txFlash);
    ledRX.set(rxFlash);
    ledL.set(lFlash);
    servoLed.set(view3d.led ? 0.95 : 0.0);
    drawPsuScreen(view3d.voltage);

    // Transition fluide de la caméra lors d'un clic sur un préréglage
    if (camLerp) {
      const ck = Math.min(1, dt * 7);
      az += (tAz - az) * ck; el_ += (tEl - el_) * ck; dist += (tDist - dist) * ck;
      target.lerp(tTarget, ck);
      if (Math.abs(tDist - dist) < 0.4 && target.distanceTo(tTarget) < 0.2) camLerp = false;
    }

    placeCamera(); renderer.render(scene, camera);
    requestAnimationFrame(loop);
  })(last);
})();
