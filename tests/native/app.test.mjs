// Drives the real desktop app through its test-only WebDriver server.
// Run with `npm run test:native`, which builds the binary with that server first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { remote } from "webdriverio";
import { checkInGodot } from "../godot/check.mjs";

const BINARY = process.env.AUDIODERG_BIN ?? "target/debug/audioderg";
const work = mkdtempSync(join(tmpdir(), "audioderg-e2e-"));
const config = join(work, "config");
const projects = join(work, "projects");
const shots = "test-results/native";
mkdirSync(shots, { recursive: true });
const running = new Set();

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function launch() {
  const port = await freePort();
  const app = spawn(BINARY, {
    env: { ...process.env, AUDIODERG_CONFIG_DIR: config, TAURI_WEBDRIVER_PORT: String(port) },
    stdio: ["ignore", "inherit", "inherit"],
  });
  running.add(app);
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (app.exitCode !== null) throw new Error(`the app exited with ${app.exitCode}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/status`)).ok) break;
    } catch {
      if (Date.now() > deadline) throw new Error("the app did not start");
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const browser = await remote({ hostname: "127.0.0.1", port, capabilities: {}, logLevel: "error" });
  await browser.$('nav[aria-label="Workspaces"]').waitForExist({ timeout: 15_000 });
  const quit = () =>
    new Promise((resolve) => {
      running.delete(app);
      app.once("exit", resolve);
      app.kill();
    });
  return { browser, quit };
}

const button = (browser, text) => browser.$(`//button[normalize-space(.)="${text}"]`);
const label = (browser, name) => browser.$(`[aria-label="${name}"]`);
/** Input belonging to the visible <label> with this text. */
const field = async (browser, text) => {
  const id = await browser.$(`//label[normalize-space(.)="${text}"]`).getAttribute("for");
  return browser.$(`[id="${id}"]`);
};

after(() => {
  for (const app of running) app.kill();
  console.log(`test data left in ${work}`);
});

test("create, save, reopen and lock a project", { timeout: 120_000 }, async () => {
  const first = await launch();
  const { browser } = first;
  await button(browser, "New project").click();
  await (await field(browser, "Name")).setValue("Native Check");
  await (await field(browser, "Create in")).setValue(projects);
  await button(browser, "Create project").click();
  const dir = join(projects, "Native Check.adproj");
  const description = await browser.$("#description");
  await description.waitForExist();
  assert.ok(existsSync(join(dir, "project.db")));
  await description.setValue("Written through the real app");
  await label(browser, "Save project").click(); // leaving the field stores it
  await browser.$('[role="status"]').waitForExist();
  await browser.saveScreenshot(join(shots, "project.png"));
  assert.ok(await browser.execute(() => document.fonts.check('13px "Inter"')), "bundled font loaded");

  // A second window must not be able to take the same project.
  const second = await launch();
  await button(second.browser, "New project").waitForExist();
  await label(second.browser, "Open project").click();
  await (await field(second.browser, "Project folder (.adproj)")).setValue(dir);
  await button(second.browser, "Open").click();
  const alert = await second.browser.$('dialog [role="alert"]');
  await alert.waitForExist();
  assert.match(await alert.getText(), /already open/);
  await second.browser.saveScreenshot(join(shots, "locked.png"));
  await second.quit();
  await first.quit();

  const again = await launch();
  await again.browser.$("#description").waitForExist();
  assert.equal(await again.browser.$("#description").getValue(), "Written through the real app");
  await button(again.browser, "Close project").click();
  await button(again.browser, "New project").waitForExist();
  await again.quit();

  assert.match(readFileSync(join(config, "recent.json"), "utf8"), /Native Check/);
});

test("settings persist across launches", { timeout: 60_000 }, async () => {
  const first = await launch();
  await label(first.browser, "Collapse sidebar").click();
  await label(first.browser, "Expand sidebar").waitForExist();
  await first.quit();
  const again = await launch();
  await label(again.browser, "Expand sidebar").waitForExist();
  await again.quit();
});

test("generate, play, pause and loop on the real audio stack", {
  timeout: 60_000,
  skip: !!process.env.AUDIODERG_NO_AUDIO,
}, async () => {
  // Muted before the app starts, so the test makes no noise.
  const settings = join(config, "settings.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), volume: 0 }));
  const app = await launch();
  const { browser } = app;
  await browser.$('//nav//button[contains(., "Sound FX") or @aria-label="Sound FX Studio"]').click();
  await button(browser, "Generate").waitForEnabled();
  const position = async () => (await browser.$('[data-testid="position"]').getText()).trim();
  const enabled = (name) => label(browser, name).waitForEnabled({ timeout: 5_000 });

  await label(browser, "Loop").click();
  const started = Date.now();
  await button(browser, "Generate").click();
  await label(browser, "Variation 8").waitForExist();
  console.log(`8 variations on screen after ${Date.now() - started} ms`);
  await enabled("Pause");
  await browser.waitUntil(async () => (await position()) !== "00:00:00.000", { timeout: 5_000 });
  await label(browser, "Pause").click();
  await enabled("Play");
  const held = await position();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await position(), held, "paused audio does not move");
  await label(browser, "Stop").click();
  await browser.waitUntil(async () => (await position()) === "00:00:00.000", { timeout: 5_000 });
  await label(browser, "Variation 2").click();
  await enabled("Pause");
  assert.equal(await browser.$('footer [role="alert"]').isExisting(), false);
  await browser.saveScreenshot(join(shots, "sfx.png"));
  await app.quit();
});

test("save, import, edit, export and reopen", { timeout: 180_000 }, async () => {
  const settings = join(config, "settings.json");
  const muted = { ...JSON.parse(readFileSync(settings, "utf8")), volume: 0 };
  writeFileSync(settings, JSON.stringify(muted));
  let app = await launch();
  let { browser } = app;
  const count = async (selector) => (await browser.$$(selector)).length;
  const until = (check) => browser.waitUntil(check, { timeout: 15_000 });
  const rows = 'ul[aria-label="Assets"] > li';
  const workspace = (name) => browser.$(`nav [aria-label="${name}"]`).click();

  await workspace("Sound FX Studio");
  await button(browser, "Generate").waitForEnabled();
  await button(browser, "Generate").click();
  await button(browser, "Save to library").waitForEnabled();
  await button(browser, "Save to library").click();
  await button(browser, "Saved").waitForExist();
  await browser.saveScreenshot(join(shots, "saved.png"));

  await workspace("Asset Library");
  await label(browser, "File path to import").setValue(resolve("tests/fixtures/tone.mp3"));
  await button(browser, "Import path").click();
  await until(async () => (await count(rows)) === 2);
  await browser.saveScreenshot(join(shots, "library.png"));

  const sources = join(projects, "Native Check.adproj", "sources");
  const hashes = () =>
    readdirSync(sources)
      .sort()
      .map((f) =>
        createHash("sha256")
          .update(readFileSync(join(sources, f)))
          .digest("hex"),
      );
  const before = hashes();

  // Edit the generated sound: the second row, as the import is newer.
  const second = (await browser.$$(rows))[1];
  // This driver does not send double-clicks, so go through the inspector.
  await second.$("button[aria-pressed]:not([aria-label])").click();
  await button(browser, "Edit").click();
  await browser.$('[role="toolbar"][aria-label="Edit"]').waitForExist();
  const edits = () => count('section[aria-label="Edits"] li');
  await button(browser, "Reverse").click();
  await until(async () => (await edits()) === 1);
  await label(browser, "Undo").click();
  await until(async () => (await edits()) === 0);
  await label(browser, "Redo").click();
  await until(async () => (await edits()) === 1);
  await button(browser, "Normalise").click();
  await until(async () => (await edits()) === 2);
  await browser.$('[role="application"]').click();
  await browser.keys(["Home"]);
  await browser.keys(["Shift", "End"]);
  await button(browser, "Set loop").waitForEnabled();
  await button(browser, "Set loop").click();
  await button(browser, "Clear loop").waitForEnabled();
  await browser.saveScreenshot(join(shots, "editor.png"));

  const out = join(work, "exported");
  await browser.$('//header//button[normalize-space(.)="Export"]').click();
  const folder = await field(browser, "Folder (empty: the project's exports folder)");
  await folder.setValue(out);
  const results = () => browser.$('ul[aria-label="Results"]');
  for (const [preset, extension] of [
    ["Godot SFX", ".wav"],
    ["Godot music loop", ".ogg"],
    ["Archive (FLAC)", ".flac"],
  ]) {
    await button(browser, preset).click();
    await browser.$('//dialog//button[@type="submit"]').click();
    await until(
      async () => (await results().isExisting()) && (await results().getText()).includes(extension),
    );
  }
  await browser.saveScreenshot(join(shots, "export.png"));
  await button(browser, "Close").click();
  assert.equal(readdirSync(out).length, 3, readdirSync(out).join());
  assert.deepEqual(hashes(), before, "editing and exporting leave the sources alone");
  await app.quit();

  app = await launch();
  browser = app.browser;
  await workspace("Asset Library");
  await until(async () => (await count(rows)) === 2);
  await workspace("Exports");
  await until(async () => (await count("tbody tr")) === 3);
  await app.quit();

  if (process.env.GODOT) console.log(checkInGodot(process.env.GODOT, out).join("\n"));
  else console.log("GODOT not set: Godot import not checked");
});
