// Relay Rush — deterministic game core. No DOM, no rendering, no clock of its
// own: the caller feeds it elapsed seconds, so a whole match replays exactly
// from a seed plus its inputs and the same elapsed-time steps (a different
// step size can settle tokens differently). That is what the tests lean on.

export const CONFIG = Object.freeze({
  lanes: 5,
  duration: 75,          // seconds — one booth turn, queue included
  catchY: 88,            // tokens are caught (or missed) at this height, 0..100
  pairWindow: 6,         // seconds to match a symbol for the pair bonus
  scores: Object.freeze({ spark: 10, symbol: 15, pairBonus: 25, gold: 50, glitch: -15, streakBonus: 20 }),
  streakEvery: 5,
});

export const SYMBOLS = Object.freeze(['moon', 'star', 'wave']);

// Small seeded generator (mulberry32). Same seed, same match, on any machine.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function player(lane) {
  return { lane, laneSince: 0, laneSeq: 0, score: 0, streak: 0, bestStreak: 0, catches: 0, glitches: 0, pairs: 0, lastSymbol: null, lastSymbolAt: -Infinity };
}

export function createGame({ seed = 1, mode = 'solo' } = {}) {
  if (mode !== 'solo' && mode !== 'versus') throw new RangeError(`unknown mode: ${mode}`);
  return {
    seed: seed >>> 0, mode, time: 0, over: false, winner: null,
    players: [player(1), player(3)], tokens: [], nextId: 1, spawnIn: 0.4, moveSeq: 0,
    events: [], random: rng(seed),
  };
}

export function movePlayer(state, index, dir) {
  if (state.over) return false;
  const p = state.players[index];
  if (!p || (dir !== -1 && dir !== 1)) return false;
  const lane = Math.min(CONFIG.lanes - 1, Math.max(0, p.lane + dir));
  if (lane === p.lane) return false;
  p.lane = lane; p.laneSince = state.time; p.laneSeq = ++state.moveSeq; // order inside one frame counts too
  return true;
}

// Pace: readable at the start, brisk at the end, never a wall.
export function tokenSpeed(time) { return Math.min(52, 27 + time * 0.34); }
export function spawnInterval(time) { return Math.max(0.34, 0.72 - time * 0.005); }

function spawn(state, at = state.time) {
  const r = state.random;
  const roll = r();
  const type = roll < 0.06 ? 'gold' : roll < 0.20 ? 'glitch' : roll < 0.55 ? 'symbol' : 'spark';
  state.tokens.push({
    id: state.nextId++, lane: Math.floor(r() * CONFIG.lanes), y: -4, type,
    symbol: type === 'symbol' ? SYMBOLS[Math.floor(r() * SYMBOLS.length)] : null,
    speed: tokenSpeed(at) * (0.92 + r() * 0.16),
  });
}

function award(state, index, token, at = state.time) {
  const p = state.players[index], s = CONFIG.scores;
  let points = 0, note = token.type;
  if (token.type === 'glitch') {
    points = s.glitch; p.streak = 0; p.glitches++; p.lastSymbol = null;
  } else {
    p.catches++; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak);
    points = token.type === 'gold' ? s.gold : token.type === 'symbol' ? s.symbol : s.spark;
    if (token.type === 'symbol') {
      if (p.lastSymbol === token.symbol && at - p.lastSymbolAt <= CONFIG.pairWindow) {
        points += s.pairBonus; note = 'pair'; p.pairs++; p.lastSymbol = null;
      } else { p.lastSymbol = token.symbol; p.lastSymbolAt = at; }
    }
    if (p.streak % CONFIG.streakEvery === 0) { points += s.streakBonus; note += '+streak'; }
  }
  const before = p.score; p.score = Math.max(0, p.score + points);
  // points is the rule's nominal value; applied is what the score really
  // moved (plant 2026-12-16: a glitch at 10 flashed -15, score fell 10).
  const applied = p.score - before;
  state.events.push({ at, kind: 'catch', player: index, token: token.id, type: token.type, symbol: token.symbol, points, applied, note, lane: token.lane });
}

// Contested lane: whoever reached the lane first takes the token — arriving
// early is a decision, camping a rival's lane at the last moment is not.
// A tie with no move order to separate it goes to player 1, stated in the README (the attract screen's
// four lines carry the first-arrival rule, not the tie detail).
export function catcherFor(state, lane) {
  const here = state.players.map((p, i) => [p, i]).filter(([p]) => p.lane === lane);
  if (!here.length) return null;
  here.sort((a, b) => a[0].laneSince - b[0].laneSince || a[0].laneSeq - b[0].laneSeq || a[1] - b[1]);
  return here[0][1];
}

export function step(state, dt) {
  if (state.over) return state;
  if (!(dt > 0) || !Number.isFinite(dt)) return state;
  // A stalled tab pauses the match, never teleports it — and a step that
  // crosses the buzzer moves tokens only through time the match contains.
  dt = Math.min(dt, 0.25, Math.max(0, CONFIG.duration - state.time));
  const startedAt = state.time;
  state.time = Math.min(CONFIG.duration, state.time + dt);

  for (const t of state.tokens) t.y += t.speed * dt;
  // Spawn at the moment each token was due, not at step end: a token due
  // mid-step travels only the rest of that step, and one due just before
  // the cutoff is not dropped because the step ends past it. Two seconds,
  // not one and a half: the slowest late token needs about 1.93s to travel
  // from spawn to the catch line, so a 1.5s cutoff spawned tokens the
  // buzzer stranded short of it.
  let due = startedAt + state.spawnIn;
  while (due <= state.time && due < CONFIG.duration - 2) {
    spawn(state, due);
    const t = state.tokens.at(-1); t.y += t.speed * (state.time - due);
    due += spawnInterval(due);
  }
  state.spawnIn = due - state.time;
  // Settle in the order tokens actually crossed the line, at the moment each
  // crossed — array order could pay a streak bonus a glitch had already ended.
  const settled = state.tokens.filter(t => t.y >= CONFIG.catchY)
    .map(t => [t, startedAt + dt - (t.y - CONFIG.catchY) / t.speed])
    .sort((a, b) => a[1] - b[1]);
  state.tokens = state.tokens.filter(t => t.y < CONFIG.catchY);
  for (const [t, at] of settled) {
    const who = catcherFor(state, t.lane);
    if (who === null) state.events.push({ at, kind: 'miss', token: t.id, type: t.type, lane: t.lane });
    else award(state, who, t, at);
  }
  if (state.time >= CONFIG.duration) {
    state.over = true;
    const [a, b] = state.players;
    state.winner = a.score === b.score ? 'draw' : a.score > b.score ? 0 : 1;
  }
  return state;
}

// Booth bot: chase the best reachable good token, step off glitches. It reads
// only what a player can see, moves one lane per call, and the caller sets its
// reaction cooldown — beatable on purpose, never a wall for a first player.
export function botMove(state, index = 1, cooldown = 0.22) {
  const me = state.players[index], rival = state.players[1 - index];
  const incoming = state.tokens.filter(t => t.y < CONFIG.catchY).sort((a, b) => b.y - a.y);
  // A lane the rival already holds is lost under the first-arrival rule, so
  // the bot never queues behind them for the same token. (First build did,
  // and scored nothing against an identical bot — screenshot caught it.)
  // Sharing the lane only helps when the bot reached it first (or tied as player 1).
  const winnable = t => t.lane !== rival.lane || catcherFor(state, t.lane) === index;
  // The first lane is free: this call is the move. Only further lanes wait
  // out the caller's cooldown, so a token crossing in 0.1s one lane over
  // is reachable, not written off.
  const reachable = t => (CONFIG.catchY - t.y) / t.speed >= Math.max(0, Math.abs(t.lane - me.lane) - 1) * cooldown;
  // Nearest good token first, not simply the lowest one: two bots reading the
  // same list otherwise march to the same lane and the first mover takes all.
  const value = t => t.y - Math.abs(t.lane - me.lane) * 22 + (t.type === 'gold' ? 18 : 0);
  // A glitch blocks a target only when the bot would be in the lane for it:
  // one crossing before the bot can even arrive is already gone by then, so
  // writing the token off until the glitch settles can make it unreachable.
  const crossesIn = t => (CONFIG.catchY - t.y) / t.speed;
  const arrivesIn = t => Math.max(0, Math.abs(t.lane - me.lane) - 1) * cooldown;
  const glitchIn = lane => Math.min(Infinity,
      ...incoming.filter(t => t.lane === lane && t.type === 'glitch').map(crossesIn));
  const blocked = t => incoming.some(g => g.type === 'glitch' && g.lane === t.lane
    && crossesIn(g) < crossesIn(t) && crossesIn(g) >= arrivesIn(t));
  const target = incoming.filter(t => t.type !== 'glitch' && t.y > 12 && winnable(t) && reachable(t) && !blocked(t))
    .sort((a, b) => value(b) - value(a))[0];
  const threat = incoming.find(t => t.lane === me.lane && t.type === 'glitch' && t.y > 55);
  if (target && target.lane !== me.lane) {
    const dir = Math.sign(target.lane - me.lane), dest = me.lane + dir;
    // The lane stepped through matters, not only the target's: a glitch
    // crossing the next lane before the bot can move again is a guaranteed
    // hit (unless the rival already holds that lane and takes it), so wait
    // it out when staying put is safe for that long.
    if (dest !== rival.lane && glitchIn(dest) <= cooldown && glitchIn(me.lane) > cooldown) return 0;
    return dir;
  }
  if (threat && (!target || target.y < threat.y)) {
    // Dodge to the safer side, never by habit into a second glitch: rank
    // each open lane by when its nearest glitch crosses (none = Infinity).
    const options = [-1, 1].filter(d => me.lane + d >= 0 && me.lane + d < CONFIG.lanes);
    return options.sort((a, b) => glitchIn(me.lane + b) - glitchIn(me.lane + a))[0] ?? 0;
  }
  return 0;
}

export function summary(state) {
  return {
    seed: state.seed, mode: state.mode, over: state.over, winner: state.winner,
    players: state.players.map(p => ({ score: p.score, catches: p.catches, glitches: p.glitches, pairs: p.pairs, bestStreak: p.bestStreak })),
    tokensSettled: state.events.length,
  };
}
