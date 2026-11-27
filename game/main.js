/* Sunny Skies — Happy Flight
   Original, offline, Canvas 2D pseudo-3D flight game.
   No network, no external assets, no copied game. */
(function () {
  'use strict';
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = 960, H = 600, CX = 480;
  var overlay = document.getElementById('overlay');
  var overlayTitle = document.getElementById('overlay-title');
  var overlayText = document.getElementById('overlay-text');
  var overlayStats = document.getElementById('overlay-stats');
  var overlayEyebrow = document.getElementById('overlay-eyebrow');
  var startBtn = document.getElementById('start-btn');
  var hudAlt = document.getElementById('hud-alt');
  var hudSpeed = document.getElementById('hud-speed');
  var hudHdg = document.getElementById('hud-hdg');
  var hudScore = document.getElementById('hud-score');
  var hudRings = document.getElementById('hud-rings');
  var hudTime = document.getElementById('hud-time');
  var nextRingEl = document.getElementById('next-ring');
  var toastEl = document.getElementById('toast');
  var horizonInner = document.getElementById('horizon-inner');
  var dialAlt = document.getElementById('dial-alt');
  var dialSpd = document.getElementById('dial-spd');
  var dialHdg = document.getElementById('dial-hdg');
  var thrFill = document.getElementById('thr-fill');
  var thrPct = document.getElementById('thr-pct');
  var muteBtn = document.getElementById('mute-btn');
  var tutorialEl = document.getElementById('tutorial');

  /* ---------- seeded random (deterministic, offline) ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rand = mulberry32(20261126);

  /* ---------- world data ---------- */
  function groundHeight(x, z) {
    if (Math.abs(x) < 14 && ((z >= -80 && z <= 280) || (z >= 2560 && z <= 3020))) return 0;
    var h = 3 * Math.sin(x * 0.012) * Math.cos(z * 0.006) + 2 * Math.sin(z * 0.011 + 1.3);
    var side = Math.abs(x);
    if (side > 260) h += (side - 260) * 0.45;
    if (side > 340) h += (side - 340) * 0.5;
    if (z > 3100) h += (z - 3100) * 0.08;
    return Math.max(0, h);
  }
  function riverX(z) { return 150 * Math.sin(z * 0.0015 + 1.0); }
  function roadX(z) { return -110 + 60 * Math.sin(z * 0.0011 + 0.4); }

  var RINGS = [];
  for (var i = 0; i < 12; i++) {
    var ry = 55 + 45 * Math.sin(i * 1.15 + 0.5);
    if (ry < 35) ry = 35; if (ry > 135) ry = 135;
    RINGS.push({ x: 130 * Math.sin(i * 0.85), y: ry, z: 320 + i * 205, r: 21, got: false, missed: false });
  }
  var TREES = [];
  for (var t = 0; t < 70; t++) {
    var tx = -360 + rand() * 720, tz = 80 + rand() * 2500;
    if (Math.abs(tx) < 20) continue;
    if (Math.abs(tx - riverX(tz)) < 28) continue;
    if (Math.abs(tx - roadX(tz)) < 16) continue;
    TREES.push({ x: tx, z: tz, s: 0.7 + rand() * 0.9 });
  }
  var HOUSES = [
    { x: 95, z: 720, c: '#ff8a65' }, { x: 145, z: 760, c: '#4fc3f7' }, { x: 190, z: 730, c: '#ffd54f' },
    { x: 120, z: 860, c: '#aed581' }, { x: 175, z: 900, c: '#f06292' }, { x: 85, z: 940, c: '#fff176' },
    { x: -180, z: 1250, c: '#80cbc4' }, { x: -135, z: 1300, c: '#ffab91' }, { x: -210, z: 1330, c: '#ce93d8' },
    { x: 160, z: 1750, c: '#90caf9' }, { x: 110, z: 1800, c: '#ffcc80' }, { x: -90, z: 2050, c: '#a5d6a7' }
  ];
  var CLOUDS = [];
  for (var c = 0; c < 14; c++) {
    CLOUDS.push({ x: -420 + rand() * 840, y: 150 + rand() * 110, z: 150 + rand() * 2700, s: 0.8 + rand() * 1.6 });
  }

  /* ---------- player / state ---------- */
  var player, state = 'title', score = 0, ringsGot = 0, elapsed = 0, propAngle = 0, toastTimer = null;
  var keys = {};
  var mouse = { x: CX, y: 300, active: false, wheel: 0 };
  var muted = false, audioCtx = null, engineOsc = null, engineGain = null;

  function resetGame() {
    player = { x: 0, y: 95, z: 0, heading: 0, throttle: 60, pitch: 0, bank: 0, speed: 80 };
    score = 0; ringsGot = 0; elapsed = 0;
    for (var i = 0; i < RINGS.length; i++) { RINGS[i].got = false; RINGS[i].missed = false; }
    updateHUD();
  }
  resetGame();

  /* ---------- audio (WebAudio only, optional) ---------- */
  function ensureAudio() {
    if (audioCtx) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
      engineOsc = audioCtx.createOscillator();
      engineGain = audioCtx.createGain();
      engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 72;
      engineGain.gain.value = 0.0;
      var filt = audioCtx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
      engineOsc.connect(filt); filt.connect(engineGain); engineGain.connect(audioCtx.destination);
      engineOsc.start();
    } catch (e) { audioCtx = null; }
  }
  function beep(freq, dur, type, vol, when) {
    if (!audioCtx || muted) return;
    try {
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      var t0 = audioCtx.currentTime + (when || 0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.18, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) {}
  }
  function ringSound() { beep(880, 0.22, 'sine', 0.22, 0); beep(1318, 0.32, 'sine', 0.2, 0.1); }
  function crashSound() { beep(110, 0.5, 'sawtooth', 0.25, 0); beep(55, 0.6, 'square', 0.18, 0.05); }
  function winSound() { beep(523, 0.22, 'sine', 0.2, 0); beep(659, 0.22, 'sine', 0.2, 0.18); beep(784, 0.3, 'sine', 0.2, 0.36); beep(1046, 0.45, 'sine', 0.2, 0.54); }
  function setMuted(m) {
    muted = m;
    muteBtn.textContent = muted ? '🔇 Sound off' : '🔊 Sound on';
    if (engineGain) engineGain.gain.value = muted ? 0 : 0.035;
  }
  muteBtn.addEventListener('click', function () { ensureAudio(); setMuted(!muted); });

  /* ---------- input ---------- */
  window.addEventListener('keydown', function (e) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].indexOf(e.key) >= 0) e.preventDefault();
    keys[e.key.toLowerCase()] = true;
    if (e.key === 'Enter' && (state === 'title' || state === 'crashed' || state === 'won')) startGame();
    if (e.key.toLowerCase() === 'p' && state === 'playing') pauseGame();
    else if (e.key.toLowerCase() === 'p' && state === 'paused') resumeGame();
    if (e.key.toLowerCase() === 'r' && state !== 'title') startGame();
    if (e.key.toLowerCase() === 'm') setMuted(!muted);
  });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('mousemove', function (e) {
    var r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) * (W / r.width);
    mouse.y = (e.clientY - r.top) * (H / r.height);
    mouse.active = true;
  });
  canvas.addEventListener('mouseleave', function () { mouse.active = false; });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    player.throttle = Math.max(0, Math.min(100, player.throttle + (e.deltaY < 0 ? 6 : -6)));
  }, { passive: false });
  canvas.addEventListener('click', function () { if (state === 'title' || state === 'crashed' || state === 'won') startGame(); });

  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1400);
  }

  /* ---------- state changes ---------- */
  function startGame() {
    ensureAudio();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    resetGame();
    state = 'playing';
    overlay.classList.add('hidden');
    tutorialEl.style.display = 'block';
    setTimeout(function () { tutorialEl.style.display = 'none'; }, 14000);
    showToast('Take off! Follow the glowing rings ✈');
  }
  function pauseGame() {
    state = 'paused';
    overlay.classList.remove('hidden');
    overlayEyebrow.textContent = '⏸ PAUSED';
    overlayTitle.textContent = 'Paused';
    overlayText.textContent = 'Take a breath. Your plane is holding steady in the sunshine. Press P or Start to keep flying.';
    overlayStats.textContent = '';
    startBtn.textContent = '▶  Resume flying';
  }
  function resumeGame() { state = 'playing'; overlay.classList.add('hidden'); }
  function crashGame(reason) {
    if (state !== 'playing') return;
    state = 'crashed'; crashSound();
    overlay.classList.remove('hidden');
    overlayEyebrow.textContent = '💥 OOPS — SOFT LANDING NEEDED';
    overlayTitle.textContent = 'Crashed!';
    overlayText.textContent = reason + ' Don\'t worry — every pilot bounces once. Your plane is fine, just a little dusty.';
    overlayStats.innerHTML = 'Score: ' + score + ' &nbsp;·&nbsp; Rings: ' + ringsGot + ' / 12 &nbsp;·&nbsp; Time: ' + fmtTime(elapsed);
    startBtn.textContent = '↻  Fly again';
  }
  function winGame(landed) {
    if (state !== 'playing') return;
    state = 'won'; winSound();
    var timeBonus = Math.max(0, 300 - Math.floor(elapsed * 2));
    var landBonus = landed ? 500 : 200;
    score += timeBonus + landBonus;
    overlay.classList.remove('hidden');
    overlayEyebrow.textContent = '🎉 YOU DID IT!';
    overlayTitle.textContent = landed ? 'Perfect landing!' : 'Course complete!';
    overlayText.textContent = landed
      ? 'Wheels down on the runway, right on the centre line. Sunshine, applause, and a very happy little plane.'
      : 'You flew the whole course and crossed the finish line. Land on the runway next time for the full landing bonus!';
    overlayStats.innerHTML = 'Rings: ' + ringsGot + ' / 12 &nbsp;·&nbsp; Landing bonus: +' + landBonus + ' &nbsp;·&nbsp; Time bonus: +' + timeBonus + '<br>Final score: ' + score;
    startBtn.textContent = '↻  Fly again';
    updateHUD();
  }
  startBtn.addEventListener('click', function () {
    if (state === 'paused') resumeGame(); else startGame();
  });

  function fmtTime(s) {
    var m = Math.floor(s / 60), ss = Math.floor(s % 60);
    return m + ':' + (ss < 10 ? '0' : '') + ss;
  }
  function compassName(hdg) {
    var names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    return names[Math.round(hdg / 22.5) % 16];
  }

  /* ---------- projection ---------- */
  function horizonY() { return 252 - player.pitch * 130; }
  function project(wx, wy, wz) {
    var dx = wx - (player.x - Math.sin(player.heading) * 18);
    var dz = wz - (player.z - Math.cos(player.heading) * 18);
    var camY = player.y + 6;
    var fwd = dx * Math.sin(player.heading) + dz * Math.cos(player.heading);
    var lat = dx * Math.cos(player.heading) - dz * Math.sin(player.heading);
    if (fwd < 3) fwd = 3;
    var scale = 560 / fwd;
    return { x: CX + lat * scale, y: horizonY() - (wy - camY) * scale, s: scale, fwd: fwd };
  }

  /* ---------- drawing ---------- */
  function drawSky() {
    var g = ctx.createLinearGradient(0, 0, 0, horizonY());
    g.addColorStop(0, '#4aa8e8'); g.addColorStop(0.6, '#8fd0f7'); g.addColorStop(1, '#d6f2ff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, Math.max(0, horizonY() + 2));
    // Sun with rays
    var sx = 815, sy = 72;
    ctx.save(); ctx.shadowColor = '#ffdf6b'; ctx.shadowBlur = 34;
    ctx.fillStyle = '#ffd93b'; ctx.beginPath(); ctx.arc(sx, sy, 34, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(255,217,59,.85)'; ctx.lineWidth = 4;
    for (var i = 0; i < 8; i++) {
      var a = i * Math.PI / 4 + 0.2;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * 44, sy + Math.sin(a) * 44);
      ctx.lineTo(sx + Math.cos(a) * 58, sy + Math.sin(a) * 58);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif';
    // Clouds (projected)
    for (var i = 0; i < CLOUDS.length; i++) {
      var cl = CLOUDS[i];
      var p = project(cl.x, cl.y, cl.z);
      if (p.fwd < 4 || p.fwd > 1400) continue;
      var s = cl.s * p.s * 0.55;
      if (s < 2) continue;
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, s * 1.6, s * 0.62, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.ellipse(p.x - s * 0.7, p.y + s * 0.18, s * 0.9, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.ellipse(p.x + s * 0.8, p.y + s * 0.15, s * 1.0, s * 0.52, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  function drawMountains() {
    var hy = horizonY();
    ctx.beginPath(); ctx.moveTo(0, hy);
    for (var x = 0; x <= W; x += 24) {
      var h = 38 + 52 * Math.abs(Math.sin(x * 0.008 + 1.2)) + 22 * Math.abs(Math.sin(x * 0.021 + 4));
      ctx.lineTo(x, hy - h);
    }
    ctx.lineTo(W, hy); ctx.closePath();
    var g = ctx.createLinearGradient(0, hy - 110, 0, hy);
    g.addColorStop(0, '#7a9cc4'); g.addColorStop(1, '#5b7ea6');
    ctx.fillStyle = g; ctx.fill();
    // Snow caps
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (var sx = 60; sx < W; sx += 150) {
      var sh = 38 + 52 * Math.abs(Math.sin(sx * 0.008 + 1.2));
      ctx.beginPath(); ctx.moveTo(sx - 26, hy - sh + 16); ctx.lineTo(sx, hy - sh); ctx.lineTo(sx + 26, hy - sh + 16); ctx.closePath(); ctx.fill();
    }
  }
  function drawGround() {
    var hy = horizonY();
    var g = ctx.createLinearGradient(0, hy, 0, H);
    g.addColorStop(0, '#8fd06a'); g.addColorStop(1, '#3f8a33');
    ctx.fillStyle = g; ctx.fillRect(0, hy, W, H - hy);
    // Field grid — far to near, alternating field colours
    var fwds = [900, 700, 550, 420, 320, 240, 180, 130, 95, 68, 48, 33, 22, 14, 8, 4];
    var greens = ['#7cc35a', '#6db84e', '#8fd06a', '#a5d67a', '#e8d27a', '#7cc35a'];
    for (var zi = 0; zi < fwds.length - 1; zi++) {
      var f0 = fwds[zi], f1 = fwds[zi + 1];
      var z0 = player.z + f0, z1 = player.z + f1;
      for (var xi = -5; xi < 5; xi++) {
        var x0 = xi * 80, x1 = (xi + 1) * 80;
        var a = project(x0, groundHeight(x0, z0), z0);
        var b = project(x1, groundHeight(x1, z0), z0);
        var c = project(x1, groundHeight(x1, z1), z1);
        var d = project(x0, groundHeight(x0, z1), z1);
        var midX = (x0 + x1) / 2, midZ = (z0 + z1) / 2;
        var col = greens[Math.abs((xi + zi) % greens.length)];
        if (Math.abs(midX - riverX(midZ)) < 26) col = '#3aa7e8';
        else if (Math.abs(midX - roadX(midZ)) < 11) col = '#8d8d8d';
        else if (Math.abs(midX) < 13 && midZ >= 2560 && midZ <= 3020) col = '#3d4148';
        else if (Math.abs(midX) < 13 && midZ >= -80 && midZ <= 280) col = '#3d4148';
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
      }
    }
    // River sparkle + road dashes (drawn on top of the grid)
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2;
    for (var rz = 20; rz < 850; rz += 46) {
      var rp = project(riverX(player.z + rz), groundHeight(riverX(player.z + rz), player.z + rz) + 1, player.z + rz);
      if (rp.fwd > 4 && rp.fwd < 900) { ctx.beginPath(); ctx.moveTo(rp.x - 8 * rp.s * 0.1, rp.y); ctx.lineTo(rp.x + 8 * rp.s * 0.1, rp.y); ctx.stroke(); }
    }
  }
  function drawRunway() {
    // Final runway, with centre line and threshold bars — the landing target
    function poly(corners, fill) {
      ctx.fillStyle = fill; ctx.beginPath();
      for (var i = 0; i < corners.length; i++) {
        var p = project(corners[i][0], corners[i][1], corners[i][2]);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath(); ctx.fill();
    }
    poly([[-14, 0.6, 2580], [14, 0.6, 2580], [14, 0.6, 3000], [-14, 0.6, 3000]], '#33373e');
    ctx.fillStyle = '#ffd23e';
    for (var z = 2600; z < 2980; z += 60) {
      poly([[-1.2, 1, z], [1.2, 1, z], [1.2, 1, z + 28], [-1.2, 1, z + 28]], '#ffd23e');
    }
    poly([[-11, 1, 2595], [11, 1, 2595], [11, 1, 2610], [-11, 1, 2610]], '#ffffff');
    // Runway edge lights
    ctx.fillStyle = '#7dff9a';
    for (var lz = 2590; lz <= 2990; lz += 80) {
      var lp1 = project(-15, 2, lz), lp2 = project(15, 2, lz);
      if (lp1.fwd > 4) { ctx.beginPath(); ctx.arc(lp1.x, lp1.y, 3, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(lp2.x, lp2.y, 3, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  function drawTownTrees() {
    var items = [];
    for (var i = 0; i < HOUSES.length; i++) items.push({ kind: 'house', x: HOUSES[i].x, z: HOUSES[i].z, c: HOUSES[i].c });
    for (var j = 0; j < TREES.length; j++) items.push({ kind: 'tree', x: TREES[j].x, z: TREES[j].z, s: TREES[j].s });
    items.sort(function (a, b) { return b.z - a.z; });
    for (var k = 0; k < items.length; k++) {
      var it = items[k];
      var gy = groundHeight(it.x, it.z);
      var p = project(it.x, gy, it.z);
      if (p.fwd < 5 || p.fwd > 950) continue;
      if (it.kind === 'tree') {
        var ts = Math.max(1, 14 * p.s * it.s * 0.14);
        ctx.fillStyle = '#6b4423'; ctx.fillRect(p.x - ts * 0.08, p.y - ts * 0.7, ts * 0.16, ts * 0.7);
        ctx.fillStyle = '#2f9e44'; ctx.beginPath(); ctx.arc(p.x, p.y - ts * 0.95, ts * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#40b84f'; ctx.beginPath(); ctx.arc(p.x - ts * 0.2, p.y - ts * 1.1, ts * 0.35, 0, Math.PI * 2); ctx.fill();
      } else {
        var hs = Math.max(2, 26 * p.s * 0.14);
        ctx.fillStyle = it.c; ctx.fillRect(p.x - hs * 0.7, p.y - hs, hs * 1.4, hs);
        ctx.fillStyle = '#c0392b'; ctx.beginPath();
        ctx.moveTo(p.x - hs * 0.85, p.y - hs); ctx.lineTo(p.x, p.y - hs * 1.55); ctx.lineTo(p.x + hs * 0.85, p.y - hs); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff8c9'; ctx.fillRect(p.x - hs * 0.25, p.y - hs * 0.6, hs * 0.22, hs * 0.3); ctx.fillRect(p.x + hs * 0.08, p.y - hs * 0.6, hs * 0.22, hs * 0.3);
      }
    }
  }
  function drawRings() {
    for (var i = 0; i < RINGS.length; i++) {
      var r = RINGS[i];
      if (r.got) continue;
      var p = project(r.x, r.y, r.z);
      if (p.fwd < 4 || p.fwd > 1000) continue;
      var rad = Math.max(3, r.r * p.s);
      ctx.save();
      ctx.shadowColor = '#ffcf00'; ctx.shadowBlur = 22;
      ctx.strokeStyle = '#ffcf00'; ctx.lineWidth = Math.max(3, rad * 0.16);
      ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.5, rad * 0.06);
      ctx.beginPath(); ctx.arc(p.x, p.y, rad * 0.82, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#402800'; ctx.font = 'bold ' + Math.max(12, Math.floor(rad * 0.5)) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), p.x, p.y);
      ctx.restore();
    }
  }
  function drawPlane() {
    var px = CX, py = 468 + player.pitch * 40;
    propAngle += 0.55 + player.throttle * 0.006;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(player.bank * 0.55);
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;
    // Wings (seen from behind / slightly above)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(-118, 6); ctx.lineTo(-18, -6); ctx.lineTo(-14, 12); ctx.lineTo(-108, 22); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(118, 6); ctx.lineTo(18, -6); ctx.lineTo(14, 12); ctx.lineTo(108, 22); ctx.closePath(); ctx.fill();
    // Tail
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath(); ctx.moveTo(-34, -34); ctx.lineTo(0, -62); ctx.lineTo(34, -34); ctx.lineTo(0, -26); ctx.closePath(); ctx.fill();
    // Fuselage
    var fg = ctx.createLinearGradient(0, -28, 0, 30);
    fg.addColorStop(0, '#ffe27a'); fg.addColorStop(0.5, '#ffcf00'); fg.addColorStop(1, '#f5a623');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.ellipse(0, 0, 30, 42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e67e00'; ctx.lineWidth = 2; ctx.stroke();
    // Lit cockpit windows
    ctx.fillStyle = '#bfefff'; ctx.save(); ctx.shadowColor = '#7dd7ff'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.ellipse(-10, -14, 7, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(10, -14, 7, 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    // Smile + stripe (friendly, all ages)
    ctx.strokeStyle = '#402800'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 8, 9, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = '#ff6b6b'; ctx.beginPath(); ctx.arc(-13, 4, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(13, 4, 3.5, 0, Math.PI * 2); ctx.fill();
    // Propeller hint at the front (spinning)
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -46); ctx.lineTo(Math.cos(propAngle) * 16, -46 + Math.sin(propAngle) * 6); ctx.stroke();
    ctx.restore();
    // Ground shadow
    var gy = groundHeight(player.x, player.z);
    var hAbove = Math.max(0, player.y - gy);
    if (hAbove < 90) {
      var sh = project(player.x, gy + 0.5, player.z + 6);
      ctx.fillStyle = 'rgba(0,0,0,' + (0.28 * (1 - hAbove / 90)).toFixed(2) + ')';
      ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 26 * (1 - hAbove / 140), 7, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  /* ---------- HUD ---------- */
  function updateHUD() {
    var altFt = Math.max(0, Math.round(player.y * 10));
    var spdKt = Math.round(player.speed * 1.15);
    var hdgDeg = ((Math.round(player.heading * 180 / Math.PI) % 360) + 360) % 360;
    hudAlt.textContent = altFt + ' ft';
    hudSpeed.textContent = spdKt + ' kt';
    hudHdg.textContent = String('00' + hdgDeg).slice(-3) + '° ' + compassName(hdgDeg);
    hudScore.textContent = String(score);
    hudRings.textContent = ringsGot + ' / 12';
    hudTime.textContent = fmtTime(elapsed);
    dialAlt.textContent = String(altFt);
    dialSpd.textContent = String(spdKt);
    dialHdg.textContent = compassName(hdgDeg) + ' ' + String('00' + hdgDeg).slice(-3) + '°';
    thrFill.style.width = player.throttle + '%';
    thrPct.textContent = Math.round(player.throttle) + '%';
    horizonInner.style.transform = 'rotate(' + (-player.bank * 57.3).toFixed(1) + 'deg) translateY(' + (player.pitch * 42).toFixed(1) + 'px)';
    var next = null;
    for (var i = 0; i < RINGS.length; i++) if (!RINGS[i].got && !RINGS[i].missed) { next = RINGS[i]; break; }
    if (state === 'playing') {
      if (next) {
        var dx = next.x - player.x, dz = next.z - player.z;
        var dir = dz > 40 ? 'straight ahead' : (dx > 25 ? 'to your right ➜' : (dx < -25 ? 'to your left ⬅' : 'just ahead'));
        var dist = Math.round(Math.sqrt(dx * dx + dz * dz) / 10) * 10;
        nextRingEl.textContent = 'Next ring #' + (i + 1) + ': ' + dir + ' · ' + dist + ' m · Ring ' + ringsGot + '/12';
      } else if (player.z < 2560) {
        nextRingEl.textContent = 'All rings done! Now land on the runway ahead 🛬';
      } else {
        nextRingEl.textContent = 'Runway ahead — throttle down and land gently! 🛬';
      }
    } else {
      nextRingEl.textContent = 'Fly through the glowing rings, then land on the runway!';
    }
  }

  /* ---------- update ---------- */
  function update(dt) {
    if (state === 'title') {
      // Gentle demo flight behind the title screen
      player.throttle = 55;
      player.heading += Math.sin(elapsed * 0.25) * 0.12 * dt;
      player.x = Math.sin(elapsed * 0.2) * 40;
      player.z += 42 * dt;
      player.y = 95 + Math.sin(elapsed * 0.4) * 12;
      if (player.z > 2900) { player.z = 0; player.x = 0; }
      player.bank = Math.sin(elapsed * 0.25) * 0.25;
      player.pitch = Math.sin(elapsed * 0.4) * 0.08;
      elapsed += dt;
      return;
    }
    if (state !== 'playing') return;
    elapsed += dt;
    // Steering: keyboard takes priority, mouse steers when moved recently
    var steer = 0, pitchIn = 0;
    if (keys['arrowleft'] || keys['a']) steer -= 1;
    if (keys['arrowright'] || keys['d']) steer += 1;
    if (keys['arrowup'] || keys['w']) pitchIn += 1;
    if (keys['arrowdown'] || keys['s']) pitchIn -= 1;
    if (steer === 0 && pitchIn === 0 && mouse.active) {
      steer = Math.max(-1, Math.min(1, (mouse.x - CX) / 260));
      pitchIn = Math.max(-1, Math.min(1, (300 - mouse.y) / 180));
    }
    if (keys['shift']) player.throttle = Math.min(100, player.throttle + 34 * dt);
    if (keys['control'] || keys['alt']) player.throttle = Math.max(0, player.throttle - 34 * dt);
    if (keys['+'] || keys['=']) player.throttle = Math.min(100, player.throttle + 30 * dt);
    if (keys['-'] || keys['_']) player.throttle = Math.max(0, player.throttle - 30 * dt);

    var targetBank = steer * 0.62;
    player.bank += (targetBank - player.bank) * Math.min(1, dt * 5);
    var targetPitch = pitchIn * 0.34;
    player.pitch += (targetPitch - player.pitch) * Math.min(1, dt * 5);
    player.heading += player.bank * 0.62 * dt;
    var targetSpeed = 38 + player.throttle * 0.85;
    player.speed += (targetSpeed - player.speed) * Math.min(1, dt * 1.2);
    player.x += Math.sin(player.heading) * player.speed * dt;
    player.z += Math.cos(player.heading) * player.speed * dt;
    player.y += Math.sin(player.pitch) * player.speed * 0.62 * dt;
    if (player.speed < 52) player.y -= (52 - player.speed) * 0.22 * dt; // gentle sink when slow
    if (player.y > 230) { player.y = 230; player.pitch = Math.min(player.pitch, 0); }
    if (player.y < 6) player.y = 6;
    if (player.x > 430) { player.x = 430; player.heading -= 0.6 * dt; }
    if (player.x < -430) { player.x = -430; player.heading += 0.6 * dt; }

    // Rings
    for (var i = 0; i < RINGS.length; i++) {
      var r = RINGS[i];
      if (r.got || r.missed) continue;
      var dx = r.x - player.x, dy = r.y - player.y, dz = r.z - player.z;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist < 24) {
        r.got = true; ringsGot++; score += 100;
        ringSound(); showToast('Ring ' + (i + 1) + '!  +100  ★');
        updateHUD();
      } else if (player.z > r.z + 18) {
        r.missed = true;
      }
    }
    // Engine hum
    if (engineGain) {
      engineGain.gain.value = muted ? 0 : 0.02 + player.throttle * 0.00035;
      if (engineOsc) engineOsc.frequency.value = 62 + player.throttle * 0.55 + player.speed * 0.12;
    }
    // Crash / landing
    var ground = groundHeight(player.x, player.z);
    var onRunway = Math.abs(player.x) < 14 && player.z >= 2560 && player.z <= 3020;
    if (!onRunway && player.y <= ground + 3.5) {
      crashGame('You touched the ground in the fields.');
      return;
    }
    if (onRunway && player.y <= ground + 4 && player.speed < 118) {
      winGame(true); return;
    }
    if (player.z >= 3030) { winGame(false); return; }
    updateHUD();
  }

  /* ---------- render ---------- */
  function render() {
    ctx.clearRect(0, 0, W, H);
    drawSky();
    drawMountains();
    drawGround();
    drawRunway();
    drawTownTrees();
    drawRings();
    drawPlane();
  }

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }
  updateHUD();
  requestAnimationFrame(loop);
})();
