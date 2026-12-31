// Drives the real desktop app through its test-only WebDriver server.
// Run with `npm run test:native`, which builds the binary with that server first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, afterEach, test } from "node:test";
import { remote } from "webdriverio";
import { checkInGodot } from "../godot/check.mjs";

const BINARY = process.env.AUDIODERG_BIN ?? "target/debug/audioderg";
const work = mkdtempSync(join(tmpdir(), "audioderg-e2e-"));
const config = join(work, "config");
const projects = join(work, "projects");
const shots = "test-results/native";
mkdirSync(shots, { recursive: true });
const running = new Set();

// Stand-ins for the MCP clients, so that the tests never touch real settings.
const bin = join(work, "bin");
mkdirSync(bin);
for (const client of ["claude", "codex"]) {
  const entry = join(work, `${client}-entry`);
  writeFileSync(
    join(bin, client),
    `#!/usr/bin/env node
const { existsSync, readFileSync, unlinkSync, writeFileSync } = require("node:fs");
const entry = ${JSON.stringify(entry)};
const args = process.argv.slice(2);
const [, verb] = args;
if (verb === "add") {
  const [command, ...rest] = args.slice(args.indexOf("--") + 1);
  writeFileSync(entry, "  Command: " + command + "\\n  Args: " + rest.join(" ") + "\\n");
} else if (!existsSync(entry)) process.exit(1);
else if (verb === "get") process.stdout.write(readFileSync(entry));
else unlinkSync(entry);
`,
    { mode: 0o755 },
  );
}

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
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      AUDIODERG_CONFIG_DIR: config,
      TAURI_WEBDRIVER_PORT: String(port),
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  const exited = new Promise((resolve) => app.once("close", resolve));
  const quit = async () => {
    if (app.exitCode === null && app.signalCode === null) app.kill();
    await exited;
    running.delete(quit);
  };
  running.add(quit);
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
  return { browser, quit };
}

async function assertNoAlerts(browser) {
  const alerts = await browser.execute(() =>
    Array.from(document.querySelectorAll('[role="alert"]'), (el) => el.textContent),
  );
  // A machine with no sound server, as in CI, rightly says so when asked to play.
  const expected = process.env.AUDIODERG_NO_AUDIO ? "No usable audio output was found." : null;
  assert.deepEqual(
    alerts.filter((text) => text !== expected),
    [],
  );
}

const button = (browser, text) => browser.$(`//button[normalize-space(.)="${text}"]`);
const label = (browser, name) => browser.$(`[aria-label="${name}"]`);
/** Choose something from the Project menu. */
const menu = async (browser, name) => {
  await label(browser, "Project menu").click();
  await browser.$(`[role="menuitem"][aria-label="${name}"]`).click();
};
/** Open a section. The library has no tab: it is in the Project menu. */
const go = (browser, name) =>
  name === "Library" ? menu(browser, "All sounds") : browser.$(`nav [aria-label="${name}"]`).click();
/** The button that adds this kind of module to the graph. */
const addModule = (browser, name) =>
  browser.$(`//*[@aria-label="Add a module"]//button[normalize-space(.)="${name}"]`);
/** Input belonging to the visible <label> with this text. */
const field = async (browser, text) => {
  const id = await browser.$(`//label[normalize-space(.)="${text}"]`).getAttribute("for");
  return browser.$(`[id="${id}"]`);
};

// A failed test must release the shared project lock before the next launch.
afterEach(async () => {
  await Promise.all([...running].map((quit) => quit()));
});

after(() => {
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
  await menu(browser, "Save project"); // leaving the field stores it
  await browser.$('//*[@role="status" and contains(., "Project saved")]').waitForExist();
  await browser.saveScreenshot(join(shots, "project.png"));
  assert.ok(
    await browser.execute(() => document.fonts.check('13px "Instrument Sans Variable"')),
    "bundled font loaded",
  );

  // A second window must not be able to take the same project.
  const second = await launch();
  await button(second.browser, "New project").waitForExist();
  await menu(second.browser, "Open project");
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
  await menu(again.browser, "Close project");
  await button(again.browser, "New project").waitForExist();
  await again.quit();

  assert.match(readFileSync(join(config, "recent.json"), "utf8"), /Native Check/);
});

test("settings persist across launches", { timeout: 60_000 }, async () => {
  const first = await launch();
  await label(first.browser, "Hide inspector").click();
  await label(first.browser, "Show inspector").waitForExist();
  await first.quit();
  const again = await launch();
  await label(again.browser, "Show inspector").click();
  await label(again.browser, "Hide inspector").waitForExist();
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
  await browser.$('//nav//button[@aria-label="Sounds"]').click();
  await button(browser, "Quick").waitForExist();
  await button(browser, "Quick").click();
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

  // The second variation as a graph, changed while it goes round.
  const nodes = async () => (await browser.$$("[data-node]")).length;
  const until = (check) => browser.waitUntil(check, { timeout: 10_000, interval: 50 });
  await button(browser, "Open in graph").click();
  await until(async () => (await nodes()) > 3);
  await enabled("Pause");
  await until(() => browser.$('[aria-label="Waveform of the sound"]').isExisting());
  await browser.saveScreenshot(join(shots, "graph.png"));
  const count = await nodes();
  await addModule(browser, "Echo").click();
  await until(async () => (await nodes()) === count + 1);
  // Its picture is drawn once the new sound is ready.
  const changed = Date.now();
  await until(async () => (await browser.$$('[aria-label="Echo"] rect')).length > 0);
  console.log(`an edit was rendered within ${Date.now() - changed} ms (debug build)`);
  await new Promise((r) => setTimeout(r, 1500)); // longer than the sound
  assert.ok(await label(browser, "Pause").isExisting(), "still going round after the edit");
  await assertNoAlerts(browser);
  await browser.saveScreenshot(join(shots, "graph-echo.png"));
  await label(browser, "Undo").click();
  await until(async () => (await nodes()) === count);
  await button(browser, "Variations").click();
  await label(browser, "Variation 8").waitForExist({ timeout: 15_000 });
  await label(browser, "Variation 4").click();
  await enabled("Pause");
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
  const workspace = (name) => go(browser, name);

  await workspace("Sounds");
  await label(browser, "Output").waitForExist();
  // Muting the volume still opens a device on each graph edit.
  if (process.env.AUDIODERG_NO_AUDIO) {
    const autoPlay = button(browser, "Auto-play");
    if ((await autoPlay.getAttribute("aria-pressed")) === "true") await autoPlay.click();
    await until(async () => (await autoPlay.getAttribute("aria-pressed")) === "false");
  }
  await addModule(browser, "Room").click();
  await browser.waitUntil(async () => (await browser.$$('[aria-label="Room"] rect')).length > 0);
  const state = (text) =>
    browser.$(`//*[@aria-label="Sound state" and normalize-space(.)="${text}"]`).waitForExist();
  await state("New, not in library");
  await button(browser, "Save").waitForEnabled();
  await button(browser, "Save").click();
  await state("Saved");
  await browser.saveScreenshot(join(shots, "saved.png"));

  await workspace("Library");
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

  // The generated sound is the second row, as the import is newer. It opens
  // again as the graph it was made from.
  const chooseSecond = async () =>
    (await browser.$$(rows))[1].$("button[aria-pressed]:not([aria-label])").click();
  await chooseSecond();
  await button(browser, "Open in Sounds").click();
  await label(browser, "Room").waitForExist();
  // A library sound inside the graph.
  await addModule(browser, "Sample").click();
  await until(async () => (await count('[aria-label="Sample"] rect')) > 0);
  // Fit the graph before hit-testing its scaled ports. Measure and dispatch
  // in one frame so a layout update cannot shift the target mid-drag, and try
  // again while either port is still out of sight.
  const wires = () => count("[data-wire]");
  const joined = await wires();
  let blocked = null;
  const drag = async () => {
    await label(browser, "Show all").click();
    blocked = await browser.execute(() => {
      const canvas = document.querySelector('[data-testid="canvas"]');
      const center = (name) => {
        const rect = canvas.querySelector(`[aria-label="${name}"]`).getBoundingClientRect();
        return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
      };
      const names = ["Drag a wire from Sample", "Filter 1"];
      const [from, to] = names.map(center);
      const hidden = [from, to].findIndex((point, i) => {
        const element = canvas.querySelector(`[aria-label="${names[i]}"]`);
        return !element.contains(document.elementFromPoint(point.clientX, point.clientY));
      });
      if (hidden >= 0) {
        const { top, bottom, width } = canvas.getBoundingClientRect();
        const at = [from, to][hidden];
        return `${names[hidden]} hidden at ${at.clientX}, ${at.clientY}; window ${innerWidth}x${innerHeight}, canvas ${width} wide from ${top} to ${bottom}`;
      }
      // WebKit cannot capture a synthetic pointer. Deliver its captured
      // events to the canvas and restore native capture immediately.
      const send = (target, type, point, buttons) =>
        target.dispatchEvent(new PointerEvent(type, { ...point, buttons, bubbles: true, pointerId: 1 }));
      canvas.setPointerCapture = () => {};
      try {
        send(document.elementFromPoint(from.clientX, from.clientY), "pointerdown", from, 1);
        send(canvas, "pointermove", to, 1);
        send(canvas, "pointerup", to, 0);
      } finally {
        delete canvas.setPointerCapture;
      }
      return null;
    });
    return blocked === null;
  };
  await until(drag).catch(() => assert.fail(blocked ?? "the wire could not be dragged"));
  await until(async () => (await wires()) === joined + 1);
  await assertNoAlerts(browser);
  await browser.saveScreenshot(join(shots, "graph-sample.png"));
  await workspace("Library");
  await until(async () => (await count(rows)) === 2);
  // This driver does not send double-clicks, so go through the inspector.
  await chooseSecond();
  await button(browser, "Edit").click();
  await browser.$('[role="toolbar"][aria-label="Edit"]').waitForExist();
  const edits = () => count('section[aria-label="Edits"] li');
  // Fire both operations and Save before the first IPC response can arrive.
  await browser.execute(() => {
    const buttons = Array.from(document.querySelectorAll('[role="toolbar"][aria-label="Edit"] button'));
    for (const name of ["Reverse", "Normalise"]) buttons.find((b) => b.textContent.trim() === name).click();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true }));
  });
  await browser.$('//*[@role="status" and contains(., "Project saved")]').waitForExist();
  assert.equal(await edits(), 2);
  await label(browser, "Undo").click();
  await until(async () => (await edits()) === 1);
  await label(browser, "Redo").click();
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
  await workspace("Library");
  await until(async () => (await count(rows)) === 2);
  await chooseSecond();
  await button(browser, "Edit").click();
  await until(async () => (await edits()) === 2);
  const list = await browser.$('section[aria-label="Edits"]').getText();
  assert.match(list, /Reverse[\s\S]*Normalise/);
  await menu(browser, "Export history");
  await until(async () => (await count("tbody tr")) === 3);
  await app.quit();

  if (process.env.GODOT) console.log(checkInGodot(process.env.GODOT, out).join("\n"));
  else console.log("GODOT not set: Godot import not checked");
});

test("compose, build patterns, arrange, mix down and reopen", { timeout: 180_000 }, async () => {
  let app = await launch();
  let { browser } = app;
  const count = async (selector) => (await browser.$$(selector)).length;
  const until = (check) => browser.waitUntil(check, { timeout: 20_000 });
  const workspace = (name) => go(browser, name);
  // This driver does not raise change events when it picks an option.
  const select = (name, value) =>
    browser.execute(
      (name, value) => {
        const element = document.querySelector(`[aria-label="${name}"]`);
        element.value = value;
        element.dispatchEvent(new Event("change", { bubbles: true }));
      },
      name,
      value,
    );
  const clips = '[role="button"][aria-label^="Clip "]';
  const tracks = 'fieldset[aria-label^="Track "]';
  const pressed = (name) => label(browser, name).getAttribute("aria-pressed");

  await workspace("Music");
  await button(browser, "Generate loop").click();
  const seed = await field(browser, "Seed (the same seed and settings give the same loop)");
  await seed.setValue("42");
  let started = Date.now();
  await button(browser, "Generate").click();
  await until(async () => (await count(clips)) === 8);
  console.log(`8-bar loop on screen after ${Date.now() - started} ms`);
  assert.equal(await count(tracks), 4);
  started = Date.now();
  await browser.$('//*[@role="status" and contains(., "Peak")]').waitForExist({ timeout: 20_000 });
  console.log(`peak of the mix shown after another ${Date.now() - started} ms`);

  // A fifth track with a sound from the library.
  await button(browser, "Add track").click();
  await label(browser, "Track Track 5").waitForExist();
  await label(browser, "Track Track 5").click();
  const asset = await (await browser.$$('optgroup[label="Library"] option'))[0].getAttribute("value");
  await select("Add clip", asset);
  await until(async () => (await count(clips)) === 9);

  // A pattern of our own: one synth note and a kick. A new one opens on the melody.
  await button(browser, "Patterns").click();
  await button(browser, "New pattern").click();
  await button(browser, "Add Lead").waitForExist();
  await button(browser, "Add Lead").click();
  await label(browser, "Lead notes").waitForExist();
  // The middle of the row is the ninth of the sixteen steps.
  await browser.$('[aria-label="Lead notes"] [data-row="C4"]').click();
  await label(browser, "C4 step 9").waitForExist();
  await browser.saveScreenshot(join(shots, "melody.png"));
  // A second instrument is written against the first, shown faded behind it.
  await select("Add instrument", "synth:Bass");
  await label(browser, "Bass notes").waitForExist();
  assert.equal(await count('[aria-label="Bass notes"] [data-ghost]'), 1);
  await browser.saveScreenshot(join(shots, "ghost.png"));
  await label(browser, "Remove Bass").click();
  await label(browser, "Lead notes").waitForExist();
  await button(browser, "Drums").click();
  await label(browser, "Kick step 1").waitForExist();
  await label(browser, "Kick step 1").click();
  assert.equal(await pressed("Kick step 1"), "true");
  if (!process.env.AUDIODERG_NO_AUDIO) {
    // The pattern goes round with the transport's loop off, through edits.
    const position = async () => (await browser.$('[data-testid="position"]').getText()).trim();
    assert.equal(await pressed("Loop"), "false");
    await button(browser, "Loop pattern").click();
    await button(browser, "Stop").waitForExist();
    await new Promise((r) => setTimeout(r, 2600)); // longer than one bar at 120 BPM
    await label(browser, "Kick step 5").click();
    await new Promise((r) => setTimeout(r, 2600));
    assert.ok((await position()) < "00:00:02.000", "still inside the one bar");
    assert.ok(await button(browser, "Stop").isExisting(), "still playing");
    await browser.saveScreenshot(join(shots, "looping.png"));
    await button(browser, "Stop").click();
    await button(browser, "Loop pattern").waitForExist();
    // Choosing a beat writes the drums and plays them.
    await button(browser, "Beat map").click();
    await select("Beat style", "Battle");
    await label(browser, "Remove High tom").waitForExist();
    await button(browser, "Stop").waitForExist();
    await browser.saveScreenshot(join(shots, "beat-map.png"));
    await button(browser, "Stop").click();
    await label(browser, "Close beat map").click();
  }
  await browser.saveScreenshot(join(shots, "pattern.png"));

  await button(browser, "Arrange").click();
  const own = await browser.$('//optgroup[@label="Patterns"]/option[last()]').getAttribute("value");
  await label(browser, "Track Track 5").click();
  await select("Add clip", own);
  await until(async () => (await count(clips)) === 10);

  await button(browser, "Duplicate").click();
  await until(async () => (await count(clips)) === 11);
  await button(browser, "Delete clip").click();
  await until(async () => (await count(clips)) === 10);
  await label(browser, "Undo").click();
  await until(async () => (await count(clips)) === 11);
  await label(browser, "Solo Bass").click();
  assert.equal(await pressed("Solo Bass"), "true");
  await label(browser, "Solo Bass").click();
  await label(browser, "Mute Melody").click();
  assert.equal(await pressed("Mute Melody"), "true");
  await browser.saveScreenshot(join(shots, "arrange.png"));

  if (!process.env.AUDIODERG_NO_AUDIO) {
    // Still muted from the earlier tests.
    const position = async () => (await browser.$('[data-testid="position"]').getText()).trim();
    await label(browser, "Play").click();
    await label(browser, "Pause").waitForEnabled({ timeout: 20_000 });
    await until(async () => (await position()) > "00:00:00.500");
    // A change while playing is picked up without going back to the start.
    await label(browser, "Mute Melody").click();
    await new Promise((r) => setTimeout(r, 800));
    assert.ok((await position()) > "00:00:00.500", "kept its place");
    assert.equal(await browser.$('footer [role="alert"]').isExisting(), false);
    await label(browser, "Stop").click();
  }

  const out = join(work, "music");
  for (const [what, preset] of [
    ["Export mix", "Godot music loop"],
    ["Export loop", "Godot SFX"],
  ]) {
    await button(browser, what).click();
    const folder = await field(browser, "Folder (empty: the project's exports folder)");
    await folder.setValue(out);
    await button(browser, preset).click();
    await browser.$('//dialog//button[@type="submit"]').click();
    await browser.$('ul[aria-label="Results"]').waitForExist({ timeout: 30_000 });
    await button(browser, "Close").click();
  }
  assert.equal(readdirSync(out).length, 2, readdirSync(out).join());
  await app.quit();

  app = await launch();
  browser = app.browser;
  await workspace("Music");
  await until(async () => (await count(clips)) === 11);
  assert.equal(await count(tracks), 5);
  await app.quit();

  if (process.env.GODOT) console.log(checkInGodot(process.env.GODOT, out).join("\n"));
});

test("shape a soundscape, keep it and send it to the arrangement", { timeout: 180_000 }, async () => {
  const settings = join(config, "settings.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), volume: 0 }));
  let app = await launch();
  let { browser } = app;
  const count = async (selector) => (await browser.$$(selector)).length;
  const until = (check) => browser.waitUntil(check, { timeout: 30_000, interval: 50 });
  const workspace = (name) => go(browser, name);
  const measured = () => browser.$('//*[@role="status" and contains(., "Peak")]');
  const pad = () => label(browser, "Sound pad");

  await workspace("Ambience");
  let started = Date.now();
  await button(browser, "New soundscape").click();
  await until(() => measured().isExisting());
  console.log(`a one-minute soundscape rendered in ${Date.now() - started} ms (debug build)`);
  await until(() => label(browser, "Waveform of the soundscape").isExisting());
  await browser.saveScreenshot(join(shots, "synth.png"));

  const position = async () => (await browser.$('[data-testid="position"]').getText()).trim();
  if (!process.env.AUDIODERG_NO_AUDIO) {
    await button(browser, "Play soundscape").click();
    await until(async () => (await position()) > "00:00:01.000");
  }
  const described = () => pad().getAttribute("aria-description");
  const before = await described();
  started = Date.now();
  await pad().click();
  await browser.keys(["ArrowRight"]);
  await until(async () => (await described()) !== before);
  await until(() => measured().isExisting());
  console.log(`a moved dot was rendered within ${Date.now() - started} ms (debug build)`);
  if (!process.env.AUDIODERG_NO_AUDIO) {
    assert.ok((await position()) > "00:00:01.000", "kept its place");
    await label(browser, "Stop").click();
  }
  const shaped = await described();
  await assertNoAlerts(browser);

  await label(browser, "Name in the library").setValue("Native bed");
  await button(browser, "Save to library").click();
  await browser.$('//*[@role="status" and contains(., "Native bed")]').waitForExist({ timeout: 30_000 });

  await button(browser, "Send to Music").click();
  await label(browser, "Track Chords").waitForExist({ timeout: 30_000 });
  assert.ok((await count('fieldset[aria-label^="Track "]')) > 6, "each layer is a track");
  await assertNoAlerts(browser);
  await browser.saveScreenshot(join(shots, "synth-tracks.png"));

  await workspace("Library");
  await browser.$('//ul[@aria-label="Assets"]//button[contains(., "Native bed")]').click();
  await browser.$('//header//button[normalize-space(.)="Export"]').click();
  const out = join(work, "soundscape");
  await (await field(browser, "Folder (empty: the project's exports folder)")).setValue(out);
  await button(browser, "Godot music loop").click();
  await browser.$('//dialog//button[@type="submit"]').click();
  await browser.$('ul[aria-label="Results"]').waitForExist({ timeout: 30_000 });
  await button(browser, "Close").click();
  assert.equal(readdirSync(out).length, 1, readdirSync(out).join());
  await app.quit();

  app = await launch();
  browser = app.browser;
  await workspace("Ambience");
  await pad().waitForExist({ timeout: 30_000 });
  assert.equal(await described(), shaped, "the soundscape was kept with the project");
  await app.quit();

  if (process.env.GODOT) console.log(checkInGodot(process.env.GODOT, out).join("\n"));
});

test("render synth designs, breed, save and open the editable graph", { timeout: 120_000 }, async () => {
  const app = await launch();
  const { browser } = app;
  const workspace = (name) => go(browser, name);
  await workspace("Sounds");
  await button(browser, "Design").click();
  const ready = async (kind) => {
    await button(browser, "Play sound").waitForEnabled({ timeout: 30_000 });
    const text = await browser.$('main [role="status"]').getText();
    assert.ok(text.startsWith(kind), text);
    const peak = Number(text.split("Peak ")[1].split(" ")[0]);
    assert.ok(peak > -50 && peak <= 0, text);
    console.log(text);
    await assertNoAlerts(browser);
  };
  await ready("Riser");
  await button(browser, "Sweep").click();
  await ready("Sweep");
  await button(browser, "Drone").click();
  await ready("Drone");
  await button(browser, "Set A").click();
  await button(browser, "Breed variations").click();
  await ready("Drone");
  if (!process.env.AUDIODERG_NO_AUDIO) {
    await button(browser, "Play sound").click();
    await label(browser, "Pause").waitForEnabled({ timeout: 5000 });
    await label(browser, "Stop").click();
  }
  await browser.saveScreenshot(join(shots, "designer.png"));
  await label(browser, "Sound name").setValue("Bred drone");
  await button(browser, "Save to library").click();
  await browser.$('//*[@role="status" and contains(., "Bred drone")]').waitForExist({ timeout: 15000 });
  await button(browser, "Send to graph editor").click();
  await label(browser, "LFO").waitForExist();
  await label(browser, "Waveform of the sound").waitForExist({ timeout: 30000 });
  await assertNoAlerts(browser);
  await browser.saveScreenshot(join(shots, "bred-graph.png"));
  await workspace("Sounds");
  await button(browser, "Design").click();
  await ready("Drone");
  // A different graph must not evict the Synth preview.
  await label(browser, "Sound name").setValue("Second copy");
  await button(browser, "Save to library").click();
  await browser.$('//*[@role="status" and contains(., "Second copy")]').waitForExist({ timeout: 15000 });
  await workspace("Library");
  await browser.$('//ul[@aria-label="Assets"]//button[contains(., "Bred drone")]').waitForExist();
  await app.quit();
});

test("local MCP grant, render comparison, stale edits, library save and revocation", {
  timeout: 120_000,
}, async () => {
  const { createInterface } = await import("node:readline");
  const prefs = join(config, "settings.json");
  writeFileSync(prefs, JSON.stringify({ ...JSON.parse(readFileSync(prefs, "utf8")), volume: 0 }));
  const app = await launch();
  const { browser } = app;
  const settings = () => browser.$('nav [aria-label="Settings"]').click();
  await go(browser, "Library");
  // Wait for this import to finish even if an earlier test imported the same fixture.
  const rows = async () => (await browser.$$('ul[aria-label="Assets"] > li')).length;
  const count = await rows();
  await label(browser, "File path to import").setValue(resolve("tests/fixtures/tone.mp3"));
  await button(browser, "Import path").click();
  await browser.waitUntil(async () => (await rows()) === count + 1, { timeout: 15000 });
  await settings();
  await button(browser, "Enable MCP").waitForExist();
  // Set up once, by hand here, before any access is granted.
  await browser.$('//summary[contains(., "Set up by hand")]').click();
  const given = JSON.parse(await label(browser, "MCP configuration").getValue()).mcpServers.audioderg;
  assert.equal(given.command, resolve(BINARY));
  assert.deepEqual(given.args, ["--mcp"]);
  assert.equal(given.env, undefined);
  const start = () => {
    const child = spawn(BINARY, given.args, {
      env: { ...process.env, AUDIODERG_CONFIG_DIR: config },
    });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    let id = 0;
    const request = async (method, params) => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`);
      const response = JSON.parse((await lines.next()).value);
      assert.equal(response.id, id);
      assert.ok(!response.error, JSON.stringify(response.error));
      return response.result;
    };
    const call = async (name, args = {}, fails = false) => {
      const result = await request("tools/call", { name, arguments: args });
      assert.equal(!!result.isError, fails, `${name}: ${result.content[0].text.slice(0, 160)}`);
      return result.structuredContent;
    };
    const open = async () => {
      const hello = await request("initialize", {
        protocolVersion: "2025-11-25",
        clientInfo: { name: "native-test", version: "1" },
        capabilities: {},
      });
      assert.equal(hello.serverInfo.name, "audioderg");
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
      const { tools } = await request("tools/list", {});
      assert.ok(tools.some((tool) => tool.name === "create_sound"));
    };
    return { open, request, call, close: () => child.stdin.end() };
  };
  const connect = async (writable) => {
    if (writable) await browser.$('//label[contains(., "creating and editing")]/input').click();
    await button(browser, "Enable MCP").click();
    await button(browser, "Revoke access").waitForExist();
    const client = start();
    await client.open();
    return client;
  };
  // One process from start to finish, as a client would keep it.
  const early = start();
  await early.open();
  const off = await early.request("tools/call", { name: "inspect_session", arguments: {} });
  assert.ok(off.isError);
  assert.match(off.content[0].text, /access is off/);
  let toneId;
  const reader = await connect(false);
  try {
    const session = await reader.call("inspect_session");
    assert.equal(session.access, "inspect");
    assert.equal(session.project, "Native Check");
    const tone = session.assets.find((a) => a.name.startsWith("tone"));
    assert.ok(tone);
    toneId = tone.id;
    const report = await reader.call("describe_sound", { assetId: tone.id });
    assert.equal(report.frames, tone.frames);
    assert.ok(report.centroidHz > 0);
    assert.ok(!JSON.stringify(session).includes(projects));
    assert.ok(session.presets.some((p) => p.id === "scifi.laser"));
    await reader.call(
      "create_sound",
      { presetId: "scifi.laser", seed: 42, revision: session.revision },
      true,
    );
    assert.equal((await early.call("inspect_session")).access, "inspect");
    await button(browser, "Revoke access").click();
    await reader.call("inspect_session", {}, true);
  } finally {
    reader.close();
  }
  const writer = await connect(true);
  const { call } = writer;
  try {
    const start = await call("inspect_session");
    assert.equal(start.access, "edit");
    const shot = await call("create_sound", {
      presetId: "scifi.laser",
      seed: 7,
      durationSecs: 0.3,
      revision: start.revision,
    });
    // The agent works on a copy of its own.
    assert.equal((await call("inspect_session")).source, "working copy");
    const original = await call("describe_sound", { label: "zap" });
    assert.equal(typeof original.overCeilingDb, "number");
    assert.equal(original.frames, 14400);
    assert.ok(original.centroidHz > 0);
    await call("edit_sound", { revision: start.revision, lowpassHz: 900 }, true);
    const dark = await call("edit_sound", { revision: shot.revision, lowpassHz: 900 });
    const changed = await call("describe_sound", { label: "dark" });
    const comparison = await call("compare_sounds", { before: "zap", after: "dark" });
    assert.ok(comparison.sameLength);
    assert.ok(comparison.delta.centroidHz < 0, JSON.stringify(comparison));
    console.log("MCP laser centroid (Hz)", original.centroidHz, changed.centroidHz);
    if (!process.env.AUDIODERG_NO_AUDIO) {
      await call("preview_sound", { revision: dark.revision });
      await call("stop_playback");
    }
    const saved = await call("save_variation", { name: "Dark laser", revision: dark.revision });
    assert.equal(saved.frames, original.frames);
    const library = await call("describe_sound", { assetId: saved.assetId });
    assert.equal(library.frames, saved.frames);
    await call("undo_sound", { revision: dark.revision });
    assert.equal((await call("describe_sound")).centroidHz, original.centroidHz);
    const session = await call("inspect_session");
    assert.equal(session.totalAssets, start.totalAssets + 1);
    const out = session.sound.graph.nodes.find((n) => n.module.type === "output");
    await call(
      "set_parameter",
      { revision: session.revision, nodeId: out.id, key: "gain", value: 500 },
      true,
    );
    const adjusted = await call("set_parameter", {
      revision: session.revision,
      nodeId: out.id,
      key: "gain",
      value: 0.2,
    });
    assert.equal(
      (await call("inspect_session")).sound.graph.nodes.find((n) => n.id === out.id).module.gain,
      0.2,
    );
    // A saved sound opens as the modules it was made from.
    const reopened = await call("open_sound", { revision: adjusted.revision, assetId: saved.assetId });
    const modules = (await call("inspect_session")).sound.graph.nodes.map((n) => n.module.type);
    assert.ok(modules.length > 2 && !modules.includes("sample"), modules.join());

    // Arrangement changes, each against the revision before it.
    let song = await call("inspect_arrangement");
    const change = async (action, args, fails = false) => {
      const next = await call(
        "edit_arrangement",
        { revision: song.arrangementRevision, action, ...args },
        fails,
      );
      if (!fails) song = next;
    };
    const mine = () => song.tracks.find((t) => t.name === "Agent");
    await change("add_track", { name: "Agent" });
    await change("add_clip", { trackId: mine().id, assetId: saved.assetId, startSecs: 0 });
    await change("add_clip", { trackId: mine().id, assetId: saved.assetId, startSecs: 0.1 }, true);
    const clipId = mine().clips[0].id;
    await change("move_clip", { clipId, startSecs: 2 });
    assert.equal(mine().clips[0].startSecs, 2);
    const stale = song.arrangementRevision;
    await change("replace_clip", { clipId, assetId: toneId });
    assert.equal(mine().clips[0].assetId, toneId);
    await call("edit_arrangement", { revision: stale, action: "remove_clip", clipId }, true);
    song = await call("undo_arrangement", { revision: song.arrangementRevision });
    assert.equal(mine().clips[0].assetId, saved.assetId);
    await change("remove_clip", { clipId });
    assert.equal(mine().clips.length, 0);

    const sampled = await call("create_sound", {
      revision: reopened.revision,
      assetId: saved.assetId,
      seed: 8,
    });
    assert.equal((await call("describe_sound")).frames, saved.frames);
    await call("show_sound", { revision: sampled.revision });
    await label(browser, "Waveform of the sound").waitForExist();
    await button(browser, "Auto-play").click();
    await addModule(browser, "Echo").click();
    await call("edit_sound", { revision: sampled.revision, gain: 0.4 }, true);
    await settings();
    await browser.saveScreenshot(join(shots, "mcp.png"));
    await menu(browser, "Close project");
    await button(browser, "New project").waitForExist();
    await call("inspect_session", {}, true);

    // Access can be set to come on with a project.
    // The driver does not report a choice from this list, so the event is sent here.
    const onOpen = (value) =>
      browser.execute((value) => {
        const list = [...document.querySelectorAll("select")].find((s) =>
          s.querySelector('[value="inspect"]'),
        );
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(list, value);
        list.dispatchEvent(new Event("change", { bubbles: true }));
      }, value);
    await settings();
    await onOpen("inspect");
    await browser.waitUntil(() => readFileSync(prefs, "utf8").includes('"mcpOnOpen": "inspect"'));
    await menu(browser, "Open project");
    await (await field(browser, "Project folder (.adproj)")).setValue(join(projects, "Native Check.adproj"));
    await button(browser, "Open").click();
    await browser.$('//header//button[@aria-label="Revoke MCP access (inspection only)"]').waitForExist();
    assert.equal((await early.call("inspect_session")).access, "inspect");
    await settings();
    await onOpen("off");
    await button(browser, "Revoke access").click();
    await early.call("inspect_session", {}, true);

    // Clients are set up and removed with a button.
    await label(browser, "Add to Claude Code").click();
    await label(browser, "Remove from Claude Code").waitForExist();
    assert.match(readFileSync(join(work, "claude-entry"), "utf8"), /Args: --mcp\n/);
    await label(browser, "Add to Codex").click();
    await label(browser, "Remove from Codex").waitForExist();
    await label(browser, "Remove from Codex").click();
    await label(browser, "Add to Codex").waitForExist();
    assert.ok(!existsSync(join(work, "codex-entry")));
    await browser.saveScreenshot(join(shots, "mcp-setup.png"));
  } finally {
    writer.close();
    early.close();
  }
  await app.quit();
});

test("keep three of eight variations and export only those sounds", { timeout: 120_000 }, async () => {
  const app = await launch();
  const { browser } = app;
  const workspace = (name) => go(browser, name);
  await menu(browser, "New project");
  await (await field(browser, "Name")).setValue("Variations");
  await (await field(browser, "Create in")).setValue(projects);
  await button(browser, "Create project").click();
  // The last project may still be on screen, so wait for the new one by name.
  await browser.$('//header//span[normalize-space(.)="Variations"]').waitForExist();
  const project = join(projects, "Variations.adproj");
  const out = join(project, "exports");
  const sources = () => readdirSync(join(project, "sources")).length;
  await workspace("Sounds");
  await button(browser, "Quick").waitForExist();
  await button(browser, "Quick").click();
  await button(browser, "Generate").waitForEnabled();
  await button(browser, "Generate").click();
  await label(browser, "Variation 8").waitForExist();
  // Keep an unrelated sound and one that will also be checked.
  await button(browser, "Save").click();
  await button(browser, "Saved").waitForExist();
  await label(browser, "Variation 5").click();
  await button(browser, "Save").click();
  await button(browser, "Saved").waitForExist();
  for (const i of [8, 2, 5]) await label(browser, `Select variation ${i}`).click();
  await button(browser, "Save & export").click();
  await browser.$('//dialog//h2[normalize-space(.)="Export 3 sounds"]').waitForExist();
  assert.equal(sources(), 4);
  await button(browser, "Godot SFX").click();
  const name = await browser.$('//dialog//label[starts-with(., "File name")]/following-sibling::input');
  await name.setValue("impact_{index}_{variation}");
  await browser.$('//dialog//li[contains(., "impact_03_8.wav")]').waitForExist();
  await browser.saveScreenshot(join(shots, "variation-export.png"));
  await browser.$('//dialog//button[@type="submit"]').click();
  await browser.$('ul[aria-label="Results"]').waitForExist();
  assert.deepEqual(readdirSync(out).sort(), ["impact_01_2.wav", "impact_02_5.wav", "impact_03_8.wav"]);
  await button(browser, "Close").click();
  await button(browser, "Export selected").click();
  await button(browser, "Cancel").click();
  assert.equal(sources(), 4);
  if (process.env.GODOT) console.log(checkInGodot(process.env.GODOT, out).join("\n"));

  await workspace("Sounds");
  await button(browser, "Design").click();
  await button(browser, "Breed variations").click();
  await label(browser, "Select variation 2").click();
  await label(browser, "Select variation 4").click();
  await button(browser, "Save & export").click();
  await browser.$('//dialog//h2[normalize-space(.)="Export 2 sounds"]').waitForExist({ timeout: 30000 });
  assert.equal(sources(), 6);
  await button(browser, "Cancel").click();
  await button(browser, "Play sound").waitForEnabled();
  await assertNoAlerts(browser);
  await app.quit();
});

test("delete and restore a sound in use, then hammer the arrangement and reopen", {
  timeout: 180_000,
}, async () => {
  let app = await launch();
  let { browser } = app;
  const until = (check) => browser.waitUntil(check, { timeout: 20_000 });
  const workspace = (name) => go(browser, name);
  /** What the timeline shows: every clip and where it is, and the mutes. */
  const shown = () =>
    browser.execute(() =>
      [
        ...Array.from(document.querySelectorAll('[role="button"][aria-label^="Clip "]'), (clip) =>
          [clip.getAttribute("aria-label"), clip.style.left, clip.style.width].join(" "),
        ),
        ...Array.from(document.querySelectorAll('[aria-label^="Mute "]'), (mute) =>
          [mute.getAttribute("aria-label"), mute.getAttribute("aria-pressed")].join(" "),
        ),
      ].sort(),
    );
  const arranged = async () => {
    await workspace("Music");
    await until(async () => (await shown()).length > 5);
    return shown();
  };

  // The earlier test left another project open.
  await workspace("Home");
  await menu(browser, "Close project");
  await browser.$('//button[.//*[normalize-space(.)="Native Check"]]').waitForExist();
  await browser.$('//button[.//*[normalize-space(.)="Native Check"]]').click();
  await until(async () => (await browser.$("header").getText()).includes("Native Check"));
  const before = await arranged();
  // The library sound on the fifth track, rather than its own pattern.
  const used = before
    .map((line) => line.match(/^Clip (.+) on Track 5 /)?.[1])
    .find((name) => name && name !== "A");
  assert.ok(used, before.join("\n"));
  await workspace("Library");
  const row = `//ul[@aria-label="Assets"]/li[.//button[@aria-label="Play ${used}"]]`;
  const named = `${row}//button[@aria-pressed and not(@aria-label)]`;
  // Two sounds share the name; only one of them is in the music.
  const warned = '//button[normalize-space(.)="Confirm delete"]/following::p[@role="status"]';
  let warning = "";
  for (let n = 1; n <= (await browser.$$(named)).length && !warning.includes("Also removes"); n++) {
    await browser.$(`(${named})[${n}]`).click();
    await button(browser, "Delete").click();
    await button(browser, "Confirm delete").waitForExist();
    warning = await browser.$(warned).getText();
  }
  assert.match(warning, /Also removes .*Track 5/);
  await button(browser, "Confirm delete").click();
  await browser.$("summary*=Deleted sounds").waitForExist();
  assert.ok((await arranged()).length < before.length, "its clips are gone");
  await workspace("Library");
  await browser.$("summary*=Deleted sounds").click();
  await label(browser, `Restore ${used}`).click();
  await browser.$("summary*=Deleted sounds").waitForExist({ reverse: true });
  await until(async () => (await arranged()).join() === before.join());

  // Rapid edits, undo, redo and drags, without waiting for anything to settle.
  let seed = 7;
  const random = (below) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  if (!process.env.AUDIODERG_NO_AUDIO) await label(browser, "Play").click();
  for (let i = 0; i < 80; i++) {
    const action = ["drag", "drag", "right", "left", "copy", "delete", "undo", "redo", "mute"][random(9)];
    await browser.execute(
      (action, pick, dx, dy) => {
        const all = (selector) => document.querySelectorAll(selector);
        const clips = all('[role="button"][aria-label^="Clip "]');
        const clip = clips[pick % clips.length];
        const key = (name, ctrlKey = false) =>
          clip?.dispatchEvent(new KeyboardEvent("keydown", { key: name, ctrlKey, bubbles: true }));
        if (action === "undo" || action === "redo") {
          document.querySelector(`[aria-label="${action === "undo" ? "Undo" : "Redo"}"]`).click();
        } else if (action === "mute") {
          const mutes = all('[aria-label^="Mute "]');
          mutes[pick % mutes.length].click();
        } else if (action === "right") key("ArrowRight");
        else if (action === "left") key("ArrowLeft");
        else if (action === "copy") key("d", true);
        else if (action === "delete" && clips.length > 6) key("Delete");
        else if (action === "drag" && clip) {
          const box = clip.getBoundingClientRect();
          const send = (target, type, x, y, buttons) =>
            target.dispatchEvent(
              new PointerEvent(type, {
                clientX: x,
                clientY: y,
                buttons,
                button: 0,
                bubbles: true,
                pointerId: 1,
              }),
            );
          const [x, y] = [box.left + box.width / 2, box.top + 20];
          send(clip, "pointerdown", x, y, 1);
          send(window, "pointermove", x + dx, y + dy, 1);
          send(window, "pointerup", x + dx, y + dy, 0);
        }
      },
      action,
      random(1000),
      random(400) - 200,
      (random(3) - 1) * 72,
    );
  }
  if (!process.env.AUDIODERG_NO_AUDIO) await label(browser, "Stop").click();
  await menu(browser, "Save project");
  await browser.$('//*[@role="status" and contains(., "Project saved")]').waitForExist();
  const after = await shown();
  assert.notDeepEqual(after, before, "the edits changed something");
  await assertNoAlerts(browser);
  await app.quit();

  app = await launch();
  browser = app.browser;
  await until(async () => (await arranged()).join() === after.join());
  await app.quit();
});

test("a design in progress is back after a restart", { timeout: 120_000 }, async () => {
  let app = await launch();
  let { browser } = app;
  const until = (check) => browser.waitUntil(check, { timeout: 20_000 });
  const workspace = (name) => go(browser, name);
  const modules = async () => (await browser.$$("[data-node]")).length;
  await workspace("Sounds");
  await until(async () => (await modules()) > 1);
  const before = await modules();
  await addModule(browser, "Echo").click();
  await until(async () => (await modules()) === before + 1);
  await menu(browser, "Save project");
  await browser.$('//*[@role="status" and contains(., "Project saved")]').waitForExist();
  await assertNoAlerts(browser);
  await app.quit();

  app = await launch();
  browser = app.browser;
  await workspace("Sounds");
  await until(async () => (await modules()) === before + 1);
  await assertNoAlerts(browser);
  await app.quit();
});

test("save over a sound, then bring the old one back", { timeout: 120_000 }, async () => {
  const app = await launch();
  const { browser } = app;
  const workspace = (name) => go(browser, name);
  const state = (text) =>
    browser.$(`//*[@aria-label="Sound state" and normalize-space(.)="${text}"]`).waitForExist();
  const notice = (text) => browser.$(`//*[@role="status" and contains(., "${text}")]`).waitForExist();
  await workspace("Sounds");
  // Not about playback: with no sound server, as in CI, the error from auto-play
  // would take the place of the messages this waits for.
  await button(browser, "Auto-play").click();
  await label(browser, "New sound").selectByAttribute("value", "blank");
  await state("New, not in library");
  await label(browser, "Sound name").setValue("Versioned");
  await button(browser, "Save").click();
  await state("Saved");
  await addModule(browser, "Echo").click();
  await state("Changed");
  await button(browser, "Save").click();
  await notice("wherever it is used");
  await state("Saved");
  await browser.saveScreenshot(join(shots, "updated.png"));

  await workspace("Library");
  await browser.$('//ul[@aria-label="Assets"]//button[contains(., "Versioned")]').click();
  await label(browser, "Restore version 1").click();
  await notice("Brought back");
  await label(browser, "Restore version 2").waitForExist();
  await browser.saveScreenshot(join(shots, "versions.png"));
  await workspace("Sounds");
  await state("Changed");
  await assertNoAlerts(browser);
  await app.quit();
});

test("built-in sounds play, and dragging one makes a track", { timeout: 120_000 }, async () => {
  // Muting still opens the device and checks that the sound plays.
  const app = await launch();
  const { browser } = app;
  await go(browser, "Music");
  const panel = await browser.$('aside[aria-label="Library panel"]');
  if (!(await panel.isExisting())) await label(browser, "Library panel").click();
  await panel.waitForExist();
  const tracks = async () => (await browser.$$('[aria-label="Track name"]')).length;
  // The arrangement loads after the section opens.
  await browser.waitUntil(async () => (await tracks()) > 0);
  const before = await tracks();
  // Whichever built-in comes first.
  await browser.$('ul[aria-label="Built-in Sci-fi"]').waitForExist();
  const first = (await browser.$$('ul[aria-label^="Built-in"] button[title*="Drag onto"]'))[0];
  await first.waitForExist();
  const name = (await first.getAttribute("title")).split(". Drag")[0];
  await label(browser, `Play ${name}`).click();
  // The driver cannot drag with the pointer held, so the events are sent here.
  const point = (selector, type, dx, dy, buttons, from) =>
    browser.execute(
      (selector, type, dx, dy, buttons, from) => {
        const at = document.querySelector(from ?? selector);
        at.scrollIntoView({ block: "nearest" });
        const box = at.getBoundingClientRect();
        const target = from ? window : at;
        const event = { bubbles: true, pointerId: 1, button: 0, buttons };
        target.dispatchEvent(new PointerEvent(type, { ...event, clientX: box.x + dx, clientY: box.y + dy }));
      },
      selector,
      type,
      dx,
      dy,
      buttons,
      from,
    );
  const row = 'ul[aria-label^="Built-in"] button[title*="Drag onto"]';
  await point(row, "pointerdown", 5, 5, 1);
  await point(row, "pointermove", 60, 40, 1, row);
  // The place for a new track appears once something is being carried.
  const lane = '[data-lane="new"], [data-lane="empty"]';
  await browser.waitUntil(async () => (await browser.$$(lane)).length > 0);
  await point(lane, "pointermove", 120, 20, 1, lane);
  await point(lane, "pointerup", 120, 20, 0, lane);
  await browser.waitUntil(async () => (await tracks()) === before + 1, { timeout: 15_000 });
  await browser.$(`//*[@role="button" and starts-with(@aria-label, "Clip ${name} on")]`).waitForExist();
  await browser.saveScreenshot(join(shots, "library-panel.png"));

  // Enter on the clip opens its graph; saving updates it, and there is a way back.
  const clip = `//*[@role="button" and starts-with(@aria-label, "Clip ${name} on")]`;
  await browser.execute((track) => {
    const at = document.querySelector(`[aria-label="Clip ${track} on ${track}"]`);
    at.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }, name);
  const bar = await browser.$('[aria-label="Editing a clip"]');
  await bar.waitForExist();
  await label(browser, "Sound name").waitForExist();
  await addModule(browser, "Echo").click();
  await browser.$('//*[@aria-label="Sound state" and normalize-space(.)="Changed"]').waitForExist();
  await button(browser, "Save").click();
  await browser.$('//*[@aria-label="Sound state" and normalize-space(.)="Saved"]').waitForExist();
  await browser.saveScreenshot(join(shots, "editing-clip.png"));
  await button(browser, "Back to timeline").click();
  await browser.$(clip).waitForExist();
  await assertNoAlerts(browser);
  await app.quit();
});

test("right-click menus and the About screen", { timeout: 120_000 }, async () => {
  const app = await launch();
  const { browser } = app;
  await go(browser, "Music");
  await browser.$("(//*[@data-clip])[1]").waitForExist();
  const clips = async () => (await browser.$$("[data-clip]")).length;
  const before = await clips();
  const item = (name) => browser.$(`[role="menu"] [role="menuitem"][aria-label="${name}"]`);
  // The driver has no right button, so the event is sent here.
  const cancelled = await browser.execute(() => {
    const at = document.querySelector("[data-clip]");
    const box = at.getBoundingClientRect();
    const event = { bubbles: true, cancelable: true, clientX: box.x + 10, clientY: box.y + 10 };
    // Cancelled means the web view's own menu stays away.
    return !at.dispatchEvent(new MouseEvent("contextmenu", event));
  });
  assert.ok(cancelled);
  await item("Duplicate").waitForExist();
  await browser.saveScreenshot(join(shots, "clip-menu.png"));
  await item("Duplicate").click();
  await browser.waitUntil(async () => (await clips()) === before + 1);

  await menu(browser, "About AudioDerg");
  const about = await browser.$('//dialog[.//h2[normalize-space(.)="About AudioDerg"]]');
  await about.waitForExist();
  await browser.$('//dialog//summary[normalize-space(.)="Third-party software"]').click();
  // Read from a separate file, which the content security policy must allow.
  await browser.$('(//dialog//*[@aria-label="Third-party software"]//summary)[1]').waitForExist();
  await browser.saveScreenshot(join(shots, "about.png"));
  await button(browser, "Close").click();
  await about.waitForExist({ reverse: true });
  await assertNoAlerts(browser);
  await app.quit();
});
