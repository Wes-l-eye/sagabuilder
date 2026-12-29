// Extracts the LevelDB compendium packs of the Foundry SWSE system into plain JSON,
// so generate-rules-data.mjs can read them.
//
//   npm i --no-save @foundryvtt/foundryvtt-cli
//   node scripts/extract-packs.mjs <path-to-swse-system-repo>/packs  <out-dir>
//
// The packs are copied first so the system checkout's LevelDB files are never opened for writing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [, , packsDir, outDir] = process.argv;
if (!packsDir || !outDir) {
  console.error("usage: node scripts/extract-packs.mjs <system>/packs <out-dir>");
  process.exit(1);
}
const { extractPack } = await import("@foundryvtt/foundryvtt-cli");
export const PACKS = ["species", "classes", "feats", "talents", "force-powers", "force-secrets",
  "force-techniques", "traits", "weapon", "armor", "equipment", "destinies", "droid-system"];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swse-packs-"));
for (const p of PACKS) {
  const src = path.join(packsDir, p);
  if (!fs.existsSync(src)) { console.warn("missing pack", p); continue; }
  fs.cpSync(src, path.join(tmp, p), { recursive: true });
  await extractPack(path.join(tmp, p), path.join(outDir, p), { log: false });
  console.log("extracted", p);
}
fs.rmSync(tmp, { recursive: true, force: true });
