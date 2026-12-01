// EMBERHOLLOW — entrypoint for the make.fun program/v1 harness.
//
// Copies game/ and screenshots/ from this repository into the output
// directory and writes dossier.json there with buildDossier from
// vendor/makefun-game.ts. Standard library only; runs on Node 22 with no
// network and no install step. The output is deterministic: the same
// repository always writes the same bytes.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
};

function copyTree(name) {
  const src = join(repoRoot, name);
  const dst = join(outDir, name);
  if (!existsSync(src)) throw new Error(`main.ts: missing ${name}/ in ${repoRoot}`);
  mkdirSync(dst, { recursive: true });
  for (const entry of readdirSync(src).sort()) {
    const from = join(src, entry);
    const to = join(dst, entry);
    const st = statSync(from);
    if (st.isDirectory()) {
      mkdirSync(to, { recursive: true });
      copyTree(join(name, entry));
    } else if (st.isFile()) {
      cpSync(from, to);
    }
    // Symlinks and anything else are skipped: the gate only takes plain files.
  }
}

mkdirSync(outDir, { recursive: true });
// Never write the output into the repository itself: that would copy the
// entry over its own sources on a second run.
if (outDir === repoRoot || outDir.startsWith(repoRoot + '/')) {
  throw new Error(`main.ts: MAKEFUN_OUTPUT_DIR ${outDir} is inside the repository ${repoRoot}`);
}
copyTree('game');
copyTree('screenshots');

const dossier = buildDossier(outDir, CAPS);
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.error(`main.ts: wrote ${outDir} (dossier.json ${dossier.length} bytes)`);
