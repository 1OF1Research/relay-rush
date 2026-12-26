// Screen and controls only. Every rule lives in core.mjs and is tested there.
import { CONFIG, createGame, movePlayer, step, botMove } from './core.mjs';

const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const W = 960, H = 600, LANE_W = 132, LEFT = (W - LANE_W * CONFIG.lanes) / 2, TOP = 92, FLOOR = 540;
const laneX = l => LEFT + LANE_W * (l + 0.5);
// Spawn (y=-4) below the header, catch line at the tray: the old 0..100 map
// settled tokens at y=88 some 48px above the tray, so catches vanished in air.
const yPx = y => 100 + ((y + 4) / (CONFIG.catchY + 4)) * (FLOOR - 26 - 100);
const COLORS = ['#38bdf8', '#fb7185'];
const params = new URLSearchParams(location.search);

let state = null, mode = 'solo', paused = false, botCool = 0, last = performance.now(), seen = 0;
let flashes = [], soundOn = false, audio = null;
let best = 0; try { const v = Number(localStorage.getItem('relay-riot-best')); best = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; } catch { /* booth may block storage */ }

const pauseBtn = document.getElementById('pause');
function setPaused(v) { paused = v; pauseBtn.textContent = paused ? 'Resume' : 'Pause'; }
function start(m = mode, seed = (Math.random() * 1e9) | 0) {
  mode = m; state = createGame({ seed, mode }); setPaused(false); seen = 0; flashes = []; botCool = 0;
}
function beep(freq) {
  if (!soundOn) return;
  try { // sound must never stop the match: beep runs inside frame(), before the next frame is scheduled
    audio ??= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(0.08, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.14);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.15);
  } catch { soundOn = false; }
}

addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (!state || state.over) { if (k === ' ' || k === 'enter') start(); return; }
  if (k === 'p') { setPaused(!paused); return; }
  if (paused) return; // pause freezes positions as well as the clock
  if (k === 'a') movePlayer(state, 0, -1);
  else if (k === 'd') movePlayer(state, 0, 1);
  else if (k === 'arrowleft') movePlayer(state, mode === 'versus' ? 1 : 0, -1); // solo: arrows are player 1 too
  else if (k === 'arrowright') movePlayer(state, mode === 'versus' ? 1 : 0, 1);
});
document.getElementById('solo').onclick = () => start('solo');
document.getElementById('versus').onclick = () => start('versus');
pauseBtn.onclick = () => state && !state.over && setPaused(!paused);
document.getElementById('left').onclick = () => state && !paused && movePlayer(state, 0, -1);
document.getElementById('right').onclick = () => state && !paused && movePlayer(state, 0, 1);
const soundBtn = document.getElementById('sound');
soundBtn.onclick = () => { soundOn = !soundOn; soundBtn.textContent = `Sound: ${soundOn ? 'on' : 'off'}`; soundBtn.setAttribute('aria-pressed', soundOn);
  if (soundOn) { try { audio ??= new AudioContext(); audio.resume(); } catch { soundOn = false; soundBtn.textContent = 'Sound: off'; soundBtn.setAttribute('aria-pressed', false); } } }; // create/resume inside the click, not a later frame

function shape(t, x, y) {
  ctx.save(); ctx.translate(x, y); ctx.lineWidth = 4;
  if (t.type === 'glitch') {           // spiked square: shape says danger, not colour alone
    ctx.fillStyle = '#f43f5e'; ctx.beginPath();
    for (let i = 0; i < 16; i++) { const r = i % 2 ? 13 : 22, a = i * Math.PI / 8; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath(); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center'; ctx.fillText('!', 0, 7);
  } else if (t.type === 'gold') {
    ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(0, 0, 20, 0, 7); ctx.fill();
    ctx.strokeStyle = '#a16207'; ctx.stroke(); ctx.fillStyle = '#713f12'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center'; ctx.fillText('50', 0, 5);
  } else if (t.type === 'spark') {
    ctx.fillStyle = '#a5f3fc'; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 0); ctx.lineTo(0, 20); ctx.lineTo(-14, 0); ctx.closePath(); ctx.fill();
  } else {
    ctx.strokeStyle = '#c4b5fd'; ctx.fillStyle = '#2e1065';
    ctx.beginPath(); ctx.arc(0, 0, 21, 0, 7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#ede9fe'; ctx.fillStyle = '#ede9fe'; ctx.lineWidth = 3;
    if (t.symbol === 'moon') { ctx.beginPath(); ctx.arc(-2, 0, 11, 0.6, 5.7); ctx.stroke(); }
    else if (t.symbol === 'star') { ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 5 : 12, a = i * Math.PI / 5 - Math.PI / 2; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else { ctx.beginPath(); for (let x = -12; x <= 12; x++) ctx[x === -12 ? 'moveTo' : 'lineTo'](x, Math.sin(x / 3.8) * 6); ctx.stroke(); }
  }
  ctx.restore();
}

function courier(p, i) {
  const x = laneX(p.lane) + (state.players[0].lane === state.players[1].lane ? (i ? 26 : -26) : 0), y = FLOOR + 8;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = COLORS[i];
  ctx.beginPath(); ctx.roundRect(-30, -14, 60, 16, 8); ctx.fill();          // catch tray
  ctx.beginPath(); ctx.roundRect(-17, 2, 34, 30, 10); ctx.fill();           // body
  ctx.fillStyle = '#0b1020'; ctx.beginPath(); ctx.arc(-7, 14, 4, 0, 7); ctx.arc(7, 14, 4, 0, 7); ctx.fill();
  ctx.strokeStyle = COLORS[i]; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, -8); ctx.stroke();
  ctx.restore();
}

function text(s, x, y, size, color = '#eef2ff', align = 'center', weight = 700) {
  ctx.fillStyle = color; ctx.font = `${weight} ${size}px system-ui`; ctx.textAlign = align; ctx.fillText(s, x, y);
}

function draw() {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#141c3a'); g.addColorStop(1, '#0b1020');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (let l = 0; l < CONFIG.lanes; l++) {
    ctx.fillStyle = l % 2 ? 'rgba(255,255,255,.045)' : 'rgba(255,255,255,.015)';
    ctx.fillRect(LEFT + l * LANE_W, TOP - 14, LANE_W, FLOOR - TOP + 58);
    ctx.strokeStyle = 'rgba(148,163,255,.25)'; ctx.setLineDash([4, 9]);
    ctx.beginPath(); ctx.moveTo(laneX(l), TOP - 8); ctx.lineTo(laneX(l), FLOOR); ctx.stroke(); ctx.setLineDash([]);
  }
  if (!state) { // attract screen: the whole game in ten seconds of reading
    text('RELAY RUSH', W / 2, 150, 72, '#7dd3fc');
    text('75 seconds. Five lanes. Two couriers.', W / 2, 196, 24, '#c7d2fe', 'center', 600);
    const rows = [
      ['Catch sparks and symbols — match two of a symbol for a bonus.', '#eef2ff'],
      ['Gold is worth 50. Glitches cost 15, end your streak, drop your held symbol.', '#eef2ff'],
      ['Sharing a lane? Whoever got there first takes the token.', '#fda4af'],
      ['Solo: A / D or ← / →      2 players: A / D and ← / →', '#aebadd'],
    ];
    rows.forEach(([s, c], i) => text(s, W / 2, 268 + i * 42, 21, c, 'center', 600));
    text('Press Space, or pick a mode below', W / 2, 500, 24, '#facc15');
    if (best) text(`Best score on this machine: ${best}`, W / 2, 545, 17, '#aebadd', 'center', 600);
    return;
  }
  const [a, b] = state.players, left = Math.ceil(CONFIG.duration - state.time);
  text(`PLAYER 1`, 130, 38, 17, COLORS[0]); text(String(a.score), 130, 76, 42);
  text(mode === 'solo' ? 'BOT' : 'PLAYER 2', W - 130, 38, 17, COLORS[1]); text(String(b.score), W - 130, 76, 42);
  text(String(left), W / 2, 66, 52, left <= 10 ? '#facc15' : '#eef2ff');
  [a, b].forEach((p, i) => { if (p.streak >= 3) text(`streak ×${p.streak}`, i ? W - 130 : 130, 100, 16, '#facc15'); });
  // The held symbol and its remaining pair window, or the bonus is a memory
  // test: core keeps lastSymbol past the window, so the screen must not.
  [a, b].forEach((p, i) => { const hold = CONFIG.pairWindow - (state.time - p.lastSymbolAt);
    if (p.lastSymbol && hold >= 0) text(`holding ${p.lastSymbol} · ${Math.ceil(hold)}s`, i ? W - 130 : 130, 122, 14, '#c4b5fd'); });
  for (const t of state.tokens) shape(t, laneX(t.lane), yPx(t.y));
  state.players.forEach(courier);
  flashes = flashes.filter(f => state.time - f.at < 0.8);
  for (const f of flashes) text(f.label, laneX(f.lane), FLOOR - 34 - (state.time - f.at) * 46, 20, f.color);
  if (paused && !state.over) { ctx.fillStyle = 'rgba(5,8,20,.66)'; ctx.fillRect(0, 0, W, H); text('Paused', W / 2, 310, 46); }
  if (state.over) {
    ctx.fillStyle = 'rgba(5,8,20,.78)'; ctx.fillRect(0, 0, W, H);
    const name = state.winner === 'draw' ? 'A perfect draw' : state.winner === 0 ? 'Player 1 takes the relay' : mode === 'solo' ? 'The bot takes this one' : 'Player 2 takes the relay';
    text(name, W / 2, 235, 46, '#7dd3fc');
    text(`${a.score}  —  ${b.score}`, W / 2, 305, 58);
    text(`Catches ${a.catches} / ${b.catches}   ·   Best streaks ${a.bestStreak} / ${b.bestStreak}   ·   Pairs ${a.pairs} / ${b.pairs}   ·   Glitches ${a.glitches} / ${b.glitches}`, W / 2, 360, 19, '#c7d2fe', 'center', 600);
    text('Space for the next match', W / 2, 440, 23, '#facc15');
  }
}

function frame(now) {
  const dt = (now - last) / 1000; last = now;
  if (state && !paused && !state.over) {
    if (mode === 'solo') { botCool -= dt; if (botCool <= 0) { const d = botMove(state, 1); if (d) movePlayer(state, 1, d); botCool = 0.22; } }
    step(state, dt);
    for (; seen < state.events.length; seen++) {
      const e = state.events[seen];
      if (e.kind !== 'catch') continue;
      flashes.push({ at: e.at, lane: e.lane, label: e.applied > 0 ? `+${e.applied}` : String(e.applied), color: e.type === 'glitch' ? '#fda4af' : e.note.includes('pair') ? '#c4b5fd' : '#a5f3fc' });
      beep(e.type === 'glitch' ? 150 : e.type === 'gold' ? 880 : 540);
    }
    if (state.over) {
      best = Math.max(best, state.players[0].score, mode === 'versus' ? state.players[1].score : 0); // the bot never sets the machine best
      try { localStorage.setItem('relay-riot-best', best); } catch { /* fine */ }
    }
  }
  draw(); requestAnimationFrame(frame);
}

// Deterministic still for screenshots and the demo: ?still=28&seed=42
if (params.has('still')) {
  start(params.get('mode') === 'versus' ? 'versus' : 'solo', +(params.get('seed') || 42));
  const raw = params.get('still'), asked = raw === '' ? NaN : Number(raw);
  const until = Math.min(CONFIG.duration, Math.max(0, Number.isFinite(asked) ? asked : 28)); let cool = 0; // ?still=0 means 0, not 28
  while (state.time < until && !state.over) {
    cool -= 1 / 60;
    if (cool <= 0) { for (const i of [0, 1]) { const d = botMove(state, i, 0.3); if (d) movePlayer(state, i, d); } cool = 0.3; }
    step(state, 1 / 60);
  }
  seen = state.events.length; draw();
} else requestAnimationFrame(frame);
