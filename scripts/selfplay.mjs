// Self-play balance check: two bots play full matches against
// each other on fixed seeds and print the end-of-match summary
// for each. A developer tool for reading bot balance after any
// change to the bot or the scoring — if a change makes one seat
// win every seed by a wide margin, it shows here first.
//
// Run: node scripts/selfplay.mjs [seed ...]   (default 1 2 3)
import { createGame, movePlayer, step, botMove, summary } from '../src/core.mjs';

const seeds = process.argv.slice(2).map(Number).filter(n => Number.isFinite(n));
for (const seed of seeds.length ? seeds : [1, 2, 3]) {
  const s = createGame({ seed, mode: 'versus' });
  // Both seats are bot-driven here; the frame loop mirrors the
  // browser's fixed 1/60 step so the numbers describe the game
  // as shipped, not a faster or slower relative of it.
  for (let t = 0; t < 75; t += 1 / 60) {
    movePlayer(s, 0, botMove(s, 0));
    movePlayer(s, 1, botMove(s, 1));
    step(s, 1 / 60);
  }
  const [a, b] = summary(s).players;
  console.log(`seed ${seed}: ${a.score} — ${b.score} · catches ${a.catches}/${b.catches} · pairs ${a.pairs}/${b.pairs} · glitches ${a.glitches}/${b.glitches}`);
}
