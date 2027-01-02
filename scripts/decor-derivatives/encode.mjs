// COR-01 — écrit le dérivé AVIF d'un Master Studio, sans jamais toucher au Master.
//
//   node scripts/decor-derivatives/encode.mjs <master.png|webp> <qualité> <sortie.avif>
//
// - Master opaque : sharp (libaom), 8 bits, 4:4:4, effort 6. S'il porte un canal
//   alpha (même plein), le dérivé le garde : sans lui, Chromium lisse autrement
//   les textes posés dessus.
// - Master avec transparence : avifenc 1.0 (paquet `libavif-bin`), même couleur,
//   transparence SANS PERTE (`--qalpha 100`) : bords et usures au pixel près.
//
// La qualité retenue pour chaque Master, son score et les empreintes sont dans
// manifest.json ; decor-derivatives.test.ts relit l'ensemble.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

const [master, quality, output] = process.argv.slice(2);
if (!master || !quality || !output) throw new Error("usage : encode.mjs <master> <qualité> <sortie.avif>");
sharp.concurrency(1);

const { channels } = await sharp(master).stats();
const transparent = channels.length === 4 && channels[3].min < 255;
if (transparent) {
  let source = master;
  if (!master.endsWith(".png")) {
    source = path.join(mkdtempSync(path.join(tmpdir(), "decor-")), "master.png");
    await sharp(master).png().toFile(source);
  }
  execFileSync("avifenc", ["-q", quality, "--qalpha", "100", "-y", "444", "-d", "8", "-s", "3", "-j", "1", "--ignore-icc", source, output]);
} else {
  await sharp(master).avif({ quality: Number(quality), effort: 6, chromaSubsampling: "4:4:4" }).toFile(output);
}
