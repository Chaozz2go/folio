#!/usr/bin/env node
// Sets Folio's version everywhere at once: node scripts/set-version.mjs 1.2.0
// package.json is the source (tauri.conf.json and the app read it from there);
// package-lock.json, Cargo.toml and Cargo.lock are carried along.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = (process.argv[2] ?? "").replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error("Aufruf: node scripts/set-version.mjs 1.2.0");
  process.exit(1);
}

/** Replaces the version that `pattern` finds (group 1 is what stays before it). */
function edit(file, pattern) {
  const path = join(root, file);
  const before = readFileSync(path, "utf8");
  if (!pattern.test(before)) throw new Error(`${file}: Version nicht gefunden`);
  writeFileSync(path, before.replace(pattern, `$1"${version}"`));
  console.log(`${file} → ${version}`);
}

// Only the app's own version, everything else (and the formatting) stays as it is.
edit("package.json", /^(  "version": )"[^"]*"/m);
edit("package-lock.json", /^(\{\n  "name": "buch-app",\n  "version": )"[^"]*"/);
edit("package-lock.json", /(\n    "": \{\n      "name": "buch-app",\n      "version": )"[^"]*"/);
edit("src-tauri/Cargo.toml", /(\[package\][^[]*?\nversion = )"[^"]*"/);
edit("src-tauri/Cargo.lock", /(\nname = "buch-app"\nversion = )"[^"]*"/);
console.log(`Fertig. Release: git tag v${version} && git push origin v${version}`);
