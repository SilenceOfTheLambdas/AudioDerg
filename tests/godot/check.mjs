// Imports every WAV and OGG in a folder into a throwaway Godot project and
// checks each one loads and makes sound. GODOT=/path/to/godot node check.mjs DIR
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function checkInGodot(godot, folder) {
  const files = readdirSync(folder).filter((f) => /\.(wav|ogg)$/.test(f));
  assert.ok(files.length > 0, `nothing to check in ${folder}`);
  const project = mkdtempSync(join(tmpdir(), "audioderg-godot-"));
  writeFileSync(join(project, "project.godot"), "config_version=5\n");
  for (const file of files) copyFileSync(join(folder, file), join(project, file));
  copyFileSync(fileURLToPath(new URL("check.gd", import.meta.url)), join(project, "check.gd"));
  const run = (...args) =>
    execFileSync(godot, ["--headless", "--path", project, ...args], {
      encoding: "utf8",
      timeout: 120_000,
    });
  run("--import");
  const report = run("--script", "res://check.gd").split("\n");
  for (const file of files) {
    const line = report.find((l) => l.startsWith(`${file}: `));
    assert.ok(line && !line.includes("NOT IMPORTED"), `Godot did not import ${file}`);
    assert.ok(Number(/peak=([\d.]+)/.exec(line)?.[1]) > 0, `Godot got silence from ${file}`);
  }
  return report.filter((l) => /\.(wav|ogg): /.test(l));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(checkInGodot(process.env.GODOT ?? "godot", process.argv[2]).join("\n"));
}
