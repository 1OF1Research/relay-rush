# Relay Rush

A 75-second booth duel for one or two players on one screen. Five lanes, two
couriers, and a stream of sparks, symbols, gold and glitches. Match two of a
symbol for a bonus, dodge the spiked glitches, and remember the one rule that
makes it a duel rather than two people playing alone: **sharing a lane, whoever
got there first takes the token.**

Built for a queue. The attract screen teaches the whole game in four lines, a
match lasts 75 seconds, Space starts the next one, and the score uses large type meant for
spectators (booth-screen legibility still to be tested with people). No account, no network, no downloads, no personal data.

## Play

```sh
python3 -m http.server 8000
# open http://127.0.0.1:8000/
```

A local server is needed because browsers refuse ES modules from `file://`.
No dependencies and no build step.

- Player 1: **A / D** (touch buttons appear on touch screens; **← / →** work too against the bot)
- Player 2: **← / →** in two players
- **P** pause, **Space** next match, sound off by default

Shapes carry the meaning, not colour alone: diamond sparks, circled moon / star /
wave symbols, a numbered gold coin, and a spiked glitch with an exclamation mark.
Each score shows the symbol that player holds and the seconds left to match it.

## Scoring

| Token | Points |
|---|---|
| Spark | 10 |
| Symbol | 15, plus 25 when it matches your held symbol within 6 seconds (a paid pair is spent; a different symbol replaces the held one) |
| Gold | 50 |
| Glitch | −15, your streak ends and your held symbol drops |
| Every 5th catch since your last glitch (misses do not break it) | +20 |

Scores never go below zero. Arrival order counts even inside one frame, and a
starting lane is already held; only a tie with no move order to separate it goes
to player 1.

## Tests

```sh
node --test tests/*.test.mjs
```

33 tests. The rules live in `src/core.mjs` with no DOM and no clock of its own, so
a match replays exactly from a seed plus its inputs and the same elapsed-time steps (a different step size can settle tokens differently). `src/main.mjs` is screen and
controls only.

## Original work

Name, rules, code and drawn shapes are original to this project. No third-party
art, music, fonts, data or marks are used. MIT licensed.
