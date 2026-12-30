// After the build: a brotli copy next to every text file and 3D model, so the server only has to send it
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";

const folder = new URL("../dist/assets/", import.meta.url);
let before = 0;
let after = 0;
for (const name of readdirSync(folder)) {
  if (!/\.(js|css|glb|wasm)$/.test(name)) continue;
  const raw = readFileSync(new URL(name, folder));
  const small = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: raw.length > 4e6 ? 7 : 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
  if (small.length > raw.length * 0.97) continue;
  writeFileSync(new URL(`${name}.br`, folder), small);
  before += raw.length;
  after += small.length;
}
console.log(`compressed ${(before / 1024).toFixed(0)} KB to ${(after / 1024).toFixed(0)} KB`);
