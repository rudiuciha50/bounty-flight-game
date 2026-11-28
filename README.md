# bounty-flight-game

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/rudiuciha50/bounty-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/rudiuciha50/bounty-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

A browser flight game: a height-field terrain renderer with a depth buffer, a six-degree-of-freedom
aircraft model, a working HUD (altitude, speed, heading, attitude) and a mission with a target gate.
Runs from static files in a desktop browser with no network request, played with keyboard and mouse.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

`main.ts` is the entrypoint the grader runs: it copies `game/` and `screenshots/` to `/output` and
writes `dossier.json` with the kit's own `buildDossier`. Off-grader, set `MAKEFUN_OUTPUT_DIR=out`.
