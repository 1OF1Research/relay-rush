import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, createGame, movePlayer, step, catcherFor, botMove, summary, tokenSpeed, spawnInterval } from '../src/core.mjs';

const drop = (s, token) => { s.tokens.push({ id: s.nextId++, y: CONFIG.catchY - 0.1, speed: 30, symbol: null, ...token }); step(s, 0.05); };
const run = (s, seconds, each) => { for (let t = 0; t < seconds; t += 1 / 60) { each?.(s); step(s, 1 / 60); } return s; };

test('same seed and inputs replay the identical match', () => {
  const play = () => { const s = createGame({ seed: 42 }); run(s, 80, g => { if (Math.abs(g.time % 2) < 0.02) movePlayer(g, 0, g.players[0].lane < 4 ? 1 : -1); }); return summary(s); };
  assert.deepEqual(play(), play());
});
test('different seeds give different matches', () => {
  assert.notDeepEqual(summary(run(createGame({ seed: 1 }), 80)), summary(run(createGame({ seed: 2 }), 80)));
});
test('movement clamps at both edges and rejects nonsense', () => {
  const s = createGame({}); s.players[0].lane = 0;
  assert.equal(movePlayer(s, 0, -1), false); assert.equal(s.players[0].lane, 0);
  assert.equal(movePlayer(s, 0, 2), false); assert.equal(movePlayer(s, 9, 1), false);
  assert.equal(movePlayer(s, 0, 1), true);
});
test('a spark in your lane scores 10, an empty lane is a miss', () => {
  const s = createGame({}); drop(s, { lane: 1, type: 'spark' }); drop(s, { lane: 2, type: 'spark' });
  assert.equal(s.players[0].score, 10); assert.equal(s.events.at(-1).kind, 'miss');
});
test('contested lane goes to whoever arrived first', () => {
  const s = createGame({}); s.players[0].lane = 2; s.players[0].laneSince = 5; s.players[1].lane = 2; s.players[1].laneSince = 3;
  assert.equal(catcherFor(s, 2), 1);
  s.players[0].laneSince = 3; assert.equal(catcherFor(s, 2), 0); // exact tie, player 1
  assert.equal(catcherFor(s, 4), null);
});
test('matching a symbol inside the window pays the pair bonus once', () => {
  const s = createGame({});
  drop(s, { lane: 1, type: 'symbol', symbol: 'moon' });
  drop(s, { lane: 1, type: 'symbol', symbol: 'moon' });
  drop(s, { lane: 1, type: 'symbol', symbol: 'moon' }); // pair spent; this starts a new one
  assert.equal(s.players[0].score, 15 + 40 + 15);
});
test('a symbol outside the window earns no pair bonus', () => {
  const s = createGame({}); drop(s, { lane: 1, type: 'symbol', symbol: 'star' });
  s.time += CONFIG.pairWindow + 1; drop(s, { lane: 1, type: 'symbol', symbol: 'star' });
  assert.equal(s.players[0].score, 30);
});
test('glitch costs 15, ends the streak, and never takes a score below zero', () => {
  const s = createGame({}); drop(s, { lane: 1, type: 'glitch' }); assert.equal(s.players[0].score, 0);
  s.players[0].score = 100; s.players[0].streak = 4; drop(s, { lane: 1, type: 'glitch' });
  assert.equal(s.players[0].score, 85); assert.equal(s.players[0].streak, 0);
});
test('every fifth catch since the last glitch pays the streak bonus', () => {
  const s = createGame({}); for (let i = 0; i < 5; i++) drop(s, { lane: 1, type: 'spark' });
  assert.equal(s.players[0].score, 70); assert.equal(s.players[0].bestStreak, 5);
});
test('gold is worth 50', () => { const s = createGame({}); drop(s, { lane: 3, type: 'gold' }); assert.equal(s.players[1].score, 50); });
test('the match ends at 75 seconds with a winner or a draw, then stays ended', () => {
  const s = run(createGame({ seed: 7 }), 90);
  assert.equal(s.over, true); assert.equal(s.time, CONFIG.duration); assert.ok([0, 1, 'draw'].includes(s.winner));
  const before = JSON.stringify(summary(s)); step(s, 1); movePlayer(s, 0, 1);
  assert.equal(JSON.stringify(summary(s)), before);
});
test('a stalled tab cannot teleport the match', () => {
  const s = createGame({}); step(s, 30); assert.ok(s.time <= 0.25);
  step(s, NaN); step(s, -5); step(s, 0); assert.ok(s.time <= 0.25);
});
test('no token settles on time past the buzzer', () => {
  const s = createGame({}); s.time = 74.9; s.spawnIn = 99;
  s.tokens = [{ id: 1, lane: 1, y: 82, type: 'gold', symbol: null, speed: 40 }];
  step(s, 0.25); // only 0.1s remains: y reaches 86, short of catchY 88
  assert.equal(s.time, CONFIG.duration); assert.equal(s.over, true);
  assert.equal(s.players[0].score, 0); assert.ok(s.tokens[0].y < CONFIG.catchY);
  const t = createGame({}); t.time = 74.9; t.spawnIn = 99;
  t.tokens = [{ id: 1, lane: 1, y: 85, type: 'gold', symbol: null, speed: 40 }];
  step(t, 0.25); // reaches 89 inside the remaining 0.1s, so it still counts
  assert.equal(t.players[0].score, 50);
});
test('pace ramps but stays inside its stated bounds', () => {
  assert.ok(tokenSpeed(75) > tokenSpeed(0) && tokenSpeed(1e6) === 52);
  assert.ok(spawnInterval(75) < spawnInterval(0) && spawnInterval(1e6) === 0.34);
});
test('spawns stop before the buzzer so the last tokens can land', () => {
  const s = run(createGame({ seed: 3 }), 80);
  assert.ok(s.events.length > 60, `expected a full match of tokens, got ${s.events.length}`);
  for (let seed = 1; seed <= 200; seed++) {
    const g = run(createGame({ seed }), 80);
    assert.equal(g.tokens.length, 0, `seed ${seed} stranded a token short of the line`);
  }
});
test('bot moves toward a good token and off a glitch lane', () => {
  const s = createGame({}); s.tokens = [{ id: 1, lane: 4, y: 50, type: 'spark', symbol: null, speed: 30 }];
  assert.equal(botMove(s, 1), 1);
  s.tokens = [{ id: 2, lane: 3, y: 70, type: 'glitch', symbol: null, speed: 30 }];
  assert.equal(botMove(s, 1), -1);
  s.tokens = []; assert.equal(botMove(s, 1), 0);
});
test('bot versus idle player: bot scores, match still completes', () => {
  const s = createGame({ seed: 11 }); let cool = 0;
  run(s, 80, g => { cool -= 1 / 60; if (cool <= 0) { const d = botMove(g, 1); if (d) movePlayer(g, 1, d); cool = 0.22; } });
  assert.equal(s.over, true); assert.ok(s.players[1].catches > 5);
});
test('unknown mode is refused', () => assert.throws(() => createGame({ mode: 'online' }), RangeError));
test('scores always equal the sum of their events, floored per catch', () => {
  const s = run(createGame({ seed: 99 }), 80);
  for (const i of [0, 1]) {
    let total = 0; for (const e of s.events) if (e.kind === 'catch' && e.player === i) total = Math.max(0, total + e.points);
    assert.equal(s.players[i].score, total);
  }
});
test('bot never queues behind a rival who already holds the lane', () => {
  const s = createGame({}); // player 1 lane 1, bot lane 3
  s.tokens = [
    { id: 1, lane: 1, y: 70, type: 'gold', symbol: null, speed: 30 },
    { id: 2, lane: 4, y: 40, type: 'spark', symbol: null, speed: 30 },
  ];
  assert.equal(botMove(s, 1), 1); // toward the winnable spark, not the lost gold
});
test('two identical bots both score across seeds', () => {
  for (const seed of [1, 7, 42, 99, 1234]) {
    const s = createGame({ seed }); let cool = 0;
    run(s, 80, g => { cool -= 1 / 60; if (cool <= 0) { for (const i of [0, 1]) { const d = botMove(g, i); if (d) movePlayer(g, i, d); } cool = 0.22; } });
    assert.ok(s.players[0].score > 0 && s.players[1].score > 0, `seed ${seed}: ${s.players.map(p => p.score)}`);
  }
});

test('bot leaves a shared lane the rival reached first', () => {
  const s = createGame({});
  s.players[0].lane = 3; s.players[0].laneSince = 1;
  s.players[1].lane = 3; s.players[1].laneSince = 5;
  s.tokens = [
    { id: 1, lane: 3, y: 70, type: 'gold', symbol: null, speed: 30 },
    { id: 2, lane: 4, y: 40, type: 'spark', symbol: null, speed: 30 },
  ];
  assert.equal(botMove(s, 1), 1); // the gold is already the rival's
  s.players[1].laneSince = 0; // bot first: now the gold is worth holding
  assert.equal(botMove(s, 1), 0);
});
test('tokens settling in one step score in crossing order, not array order', () => {
  const s = createGame({}); s.spawnIn = 99; s.players[0].score = 100; s.players[0].streak = 4;
  s.tokens = [
    { id: 1, lane: 1, y: 87, type: 'spark', symbol: null, speed: 25 },  // crosses at 0.040s
    { id: 2, lane: 1, y: 86, type: 'glitch', symbol: null, speed: 56 }, // crosses at 0.036s
  ];
  step(s, 0.25);
  assert.deepEqual(s.events.map(e => e.type), ['glitch', 'spark']);
  assert.equal(s.players[0].score, 95); // glitch ended the streak before the spark
});
test('a token spawns when due, travels only the rest of the step, and is not dropped at the cutoff', () => {
  const s = createGame({ seed: 42 }); s.spawnIn = 0.20; step(s, 0.25);
  assert.equal(s.tokens.length, 1);
  assert.ok(Math.abs(s.tokens[0].y - (-4 + s.tokens[0].speed * 0.05)) < 1e-9);
  const late = createGame({ seed: 42 }); late.time = 72.9; late.spawnIn = 0.05; step(late, 0.25);
  assert.equal(late.tokens.length, 1); // due 72.95, before the 73 cutoff, step ends 73.15
  const past = createGame({ seed: 42 }); past.time = 72.9; past.spawnIn = 0.15; step(past, 0.25);
  assert.equal(past.tokens.length, 0); // due 73.05, past the cutoff
});
test('bot takes a token one lane over crossing inside one cooldown', () => {
  const s = createGame({});
  s.tokens = [{ id: 1, lane: 4, y: 85, type: 'spark', symbol: null, speed: 30 }]; // crosses in 0.1s
  assert.equal(botMove(s, 1), 1); // this call is the move; no cooldown to wait out
  s.players[1].lane = 0;
  assert.equal(botMove(s, 1), 0); // four lanes in 0.1s is not reachable
});
test('bot dodges to the safer side, not into a second glitch', () => {
  const s = createGame({});
  s.tokens = [
    { id: 1, lane: 3, y: 70, type: 'glitch', symbol: null, speed: 30 },
    { id: 2, lane: 2, y: 80, type: 'glitch', symbol: null, speed: 30 },
  ];
  assert.equal(botMove(s, 1), 1); // lane 4 is clear; habit would step left into the y80 glitch
});

test('bot does not step into a lane a glitch crosses before the token', () => {
  const s = createGame({});
  s.tokens = [
    { id: 1, lane: 4, y: 40, type: 'spark', symbol: null, speed: 30 },
    { id: 2, lane: 4, y: 85, type: 'glitch', symbol: null, speed: 30 },
  ];
  assert.equal(botMove(s, 1), 0); // blocked for now, not a guaranteed glitch
  s.tokens[1].y = 20; // glitch crosses after the spark: lane is worth taking
  assert.equal(botMove(s, 1), 1);
});
test('a glitch drops the held symbol and a different symbol replaces it', () => {
  const s = createGame({});
  drop(s, { lane: 1, type: 'symbol', symbol: 'moon' });
  drop(s, { lane: 1, type: 'glitch' });
  drop(s, { lane: 1, type: 'symbol', symbol: 'moon' });
  assert.deepEqual(s.events.map(e => e.points), [15, -15, 15]); // no pair across the glitch
  const t = createGame({});
  for (const symbol of ['moon', 'star', 'moon']) drop(t, { lane: 1, type: 'symbol', symbol });
  assert.equal(t.players[0].score, 45); // star replaced the held moon
});
test('a miss does not end a streak; only a glitch does', () => {
  const s = createGame({});
  for (let i = 0; i < 4; i++) drop(s, { lane: 1, type: 'spark' });
  drop(s, { lane: 2, type: 'spark' }); // nobody there
  drop(s, { lane: 1, type: 'spark' });
  assert.equal(s.players[0].score, 70); assert.equal(s.players[0].streak, 5);
});
test('arrival order inside one frame counts, and a starting lane is already held', () => {
  const s = createGame({}); s.time = 10;
  movePlayer(s, 1, -1); movePlayer(s, 0, 1); // both lane 2 at time 10; player 2 was first
  assert.equal(catcherFor(s, 2), 1);
  const t = createGame({}); movePlayer(t, 0, 1); movePlayer(t, 0, 1); // dives at time 0
  assert.equal(catcherFor(t, 3), 1); // the rival started there
});

test('bot does not step through a lane a glitch crosses before it can move again', () => {
  const s = createGame({}); // bot lane 3, gold in lane 0, glitch about to cross lane 2
  s.tokens = [
    { id: 1, lane: 0, y: 50, type: 'gold', symbol: null, speed: 30 },
    { id: 2, lane: 2, y: 86, type: 'glitch', symbol: null, speed: 30 }, // crosses in 0.067s
  ];
  assert.equal(botMove(s, 1), 0); // waits, rather than eating it on the way
  s.tokens[1].y = 70; // crosses in 0.6s: the bot can pass through first
  assert.equal(botMove(s, 1), -1);
  s.tokens[1].y = 86; s.players[0].lane = 2; // rival holds lane 2 and takes the glitch
  assert.equal(botMove(s, 1), -1);
});

test('bot heads for a token whose lane glitch crosses before it can arrive', () => {
  const s = createGame({}); s.players[1].lane = 1; s.players[0].lane = 0;
  s.tokens = [
    { id: 1, lane: 4, y: 70, type: 'gold', symbol: null, speed: 30 },   // crosses in 0.6s
    { id: 2, lane: 4, y: 79, type: 'glitch', symbol: null, speed: 30 }, // crosses in 0.3s
  ];
  assert.equal(botMove(s, 1), 1); // moves at 0 / 0.22 / 0.44s: in after the glitch, before the gold
  s.tokens[1].y = 73; // glitch crosses in 0.5s, after the 0.44s arrival: still blocked
  assert.equal(botMove(s, 1), 0);
});

test('a floored glitch reports what the score really moved', () => {
  const s = createGame({}); s.players[0].score = 10;
  drop(s, { lane: 1, type: 'glitch' });
  assert.equal(s.players[0].score, 0);
  assert.equal(s.events.at(-1).points, -15); // nominal rule value kept
  assert.equal(s.events.at(-1).applied, -10); // what the screen may flash
  drop(s, { lane: 1, type: 'glitch' });
  assert.equal(s.events.at(-1).applied, 0);
});

test('summary counts the pairs a player paid', () => {
  const s = createGame({});
  drop(s, { lane: 1, type: 'symbol', symbol: 'moon' });
  drop(s, { lane: 1, type: 'symbol', symbol: 'moon' });
  drop(s, { lane: 1, type: 'symbol', symbol: 'star' });
  assert.equal(summary(s).players[0].pairs, 1);
  assert.equal(summary(s).players[1].pairs, 0);
});
