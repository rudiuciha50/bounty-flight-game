// Hands the entry in: copies game/ and screenshots/ from this repository to the
// grader's /output and writes dossier.json, the judge's view of the game, with the
// kit's own buildDossier. Node 22, standard library only.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it locally with:  node serve.ts   (then open http://localhost:8080)

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
for (const name of ['game', 'screenshots']) {
  const from = join(here, name);
  if (!existsSync(from)) continue;
  const to = join(out, name);
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

// The scorer's caps, as the starter states them: only text_max_bytes shapes the
// dossier's bytes; the rest refuse an entry the gate would refuse anyway.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  }),
);

const stats = existsSync(join(out, 'dossier.json')) ? 'dossier.json written' : 'no dossier';
console.log(`Kestrel: Coastal Run handed in to ${out} (${stats})`);
