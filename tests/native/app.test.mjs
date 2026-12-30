// Drives the real desktop app through its test-only WebDriver server.
// Run with `npm run test:native`, which builds the binary with that server first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { remote } from "webdriverio";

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
