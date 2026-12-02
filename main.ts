// Sunset Ridge GP — make.fun hand-in program.
//
// What it does:
//   1. Copies the playable game (the `game/` folder next to this file) and
//      any screenshots into the output directory.
//   2. Asks the make.fun kit (`vendor/makefun-game.ts`) to build
//      `dossier.json`, the manifest the bounty judges read.
//   3. If the dossier build refuses, prints a plain-language report of
//      everything that looks wrong and exits non-zero.
//
// How to run it locally:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   node serve.ts            # then open http://localhost:8080
//
// Node 22, standard library only. No build step.

import { cp, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
} from "./vendor/makefun-game.ts";
import type { DossierCaps } from "./vendor/makefun-game.ts";

// The folder this file lives in — the entry root, with game/ beside it.
const ENTRY_ROOT = dirname(fileURLToPath(import.meta.url));

// Where the finished hand-in goes. The bounty runner sets
// MAKEFUN_OUTPUT_DIR; local runs fall back to /output.
const OUT_DIR = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? "/output");

// The limits the bounty kit is asked to enforce. These are the values the
// competition expects; changing them changes what gets accepted.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

// Count every file and byte under a directory, and note any path that runs
// past the game's path-length cap. Returns [files, bytes, longPaths].
async function walkGameTree(
  dir: string,
  rel = "",
): Promise<[number, number, string[]]> {
  let files = 0;
  let bytes = 0;
  const longPaths: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    const childPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      const [f, b, l] = await walkGameTree(childPath, childRel);
      files += f;
      bytes += b;
      longPaths.push(...l);
    } else if (entry.isFile()) {
      files += 1;
      bytes += (await stat(childPath)).size;
      if (Buffer.byteLength(childRel, "utf8") > GAME_PATH_MAX_BYTES) {
        longPaths.push(childRel);
      }
    }
  }
  return [files, bytes, longPaths];
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);

// Walk the output tree by hand and list every problem that could explain a
// dossier refusal, so a failed run says *what* is wrong instead of just
// failing. Each line is one concrete defect.
async function enumerateRefusalReasons(out: string): Promise<string[]> {
  const reasons: string[] = [];
  const gameDir = join(out, "game");
  const indexHtml = join(gameDir, "index.html");

  if (!(await pathExists(gameDir))) {
    reasons.push("game/ is missing from the output directory.");
    return reasons; // Nothing else under game/ can be checked without it.
  }

  if (!(await pathExists(indexHtml))) {
    reasons.push("game/index.html is missing — the entrypoint is required.");
  } else {
    const size = (await stat(indexHtml)).size;
    if (size > INDEX_HTML_MAX_BYTES) {
      reasons.push(
        `game/index.html is ${size} bytes, over the ${INDEX_HTML_MAX_BYTES}-byte cap.`,
      );
    }
  }

  const [fileCount, byteCount, longPaths] = await walkGameTree(gameDir);
  if (fileCount === 0) {
    reasons.push("game/ is empty — no files were copied.");
  }
  if (fileCount > CAPS.game_max_files) {
    reasons.push(
      `game/ contains ${fileCount} files, over the ${CAPS.game_max_files}-file cap.`,
    );
  }
  if (byteCount > CAPS.game_max_bytes) {
    reasons.push(
      `game/ totals ${byteCount} bytes, over the ${CAPS.game_max_bytes}-byte cap.`,
    );
  }
  for (const p of longPaths) {
    reasons.push(
      `game path is over the ${GAME_PATH_MAX_BYTES}-byte cap: ${p}`,
    );
  }

  const shotsDir = join(out, "screenshots");
  if (!(await pathExists(shotsDir))) {
    reasons.push("screenshots/ is missing from the output directory.");
  } else {
    const shots = (await readdir(shotsDir)).sort();
    if (shots.length === 0) {
      reasons.push("screenshots/ is empty — at least one screenshot is expected.");
    }
    if (shots.length > DOSSIER_MAX_IMAGES) {
      reasons.push(
        `screenshots/ has ${shots.length} images, over the ${DOSSIER_MAX_IMAGES}-image cap.`,
      );
    }
    for (const name of shots) {
      const shotPath = join(shotsDir, name);
      const info = await stat(shotPath);
      if (!info.isFile()) {
        reasons.push(`screenshot "${name}" is not a file.`);
        continue;
      }
      if (info.size === 0) {
        reasons.push(`screenshot "${name}" is empty (0 bytes).`);
      }
      if (info.size > CAPS.screenshots.max_bytes) {
        reasons.push(
          `screenshot "${name}" is ${info.size} bytes, over the ${CAPS.screenshots.max_bytes}-byte cap.`,
        );
      }
      const dot = name.lastIndexOf(".");
      const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
      if (!IMAGE_EXTENSIONS.has(ext)) {
        reasons.push(
          `screenshot "${name}" does not look like an image (expected .png, .jpg, .jpeg, .gif or .webp).`,
        );
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
        reasons.push(
          `screenshot name "${name}" contains characters outside letters, digits, ".", "_" and "-".`,
        );
      }
    }
  }

  return reasons;
}

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });

  // Copy the game in, wholesale. The kit only ever reads the output copy,
  // so the source tree stays untouched.
  await cp(join(ENTRY_ROOT, "game"), join(OUT_DIR, "game"), {
    recursive: true,
  });

  // Screenshots are optional in the source tree but the output folder is
  // always created, so downstream tools can rely on it existing.
  const shotsOut = join(OUT_DIR, "screenshots");
  await mkdir(shotsOut, { recursive: true });
  const shotsSrc = join(ENTRY_ROOT, "screenshots");
  if (await pathExists(shotsSrc)) {
    await cp(shotsSrc, shotsOut, { recursive: true });
  }

  let dossier: string;
  try {
    dossier = buildDossier(OUT_DIR, CAPS);
  } catch (err) {
    if (err instanceof DossierError) {
      const reasons = await enumerateRefusalReasons(OUT_DIR);
      console.error("dossier.json was refused. Problems found in the output:");
      if (reasons.length === 0) {
        console.error("  (none found by the local checks — see the kit error below)");
      }
      for (const reason of reasons) {
        console.error(`  - ${reason}`);
      }
      console.error(`kit error: ${err.message}`);
      console.error(
        `limits in force: dossier text <= ${DOSSIER_MAX_BYTES} bytes, ` +
          `at most ${DOSSIER_MAX_IMAGES} screenshots, ` +
          `index.html <= ${INDEX_HTML_MAX_BYTES} bytes, ` +
          `game paths <= ${GAME_PATH_MAX_BYTES} bytes.`,
      );
      process.exitCode = 1;
      return;
    }
    throw err; // Anything else is a real bug — let it surface loudly.
  }

  await writeFile(join(OUT_DIR, "dossier.json"), dossier, "utf8");
  console.log(`dossier.json written (${Buffer.byteLength(dossier, "utf8")} bytes) to ${OUT_DIR}`);
}

await main();
