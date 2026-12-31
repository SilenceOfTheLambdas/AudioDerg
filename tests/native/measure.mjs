// Times the real app against the targets in docs/product/requirements.md.
// Build it first, then run:
//   npm run build && cargo build --release -p audioderg --features e2e
//   node tests/native/measure.mjs [minutes of playback]
// Plays at zero volume. Everything it makes goes in a temporary folder.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { remote } from "webdriverio";

const BINARY = process.env.AUDIODERG_BIN ?? "target/release/audioderg";
const minutes = Number(process.argv[2] ?? 10);
const work = mkdtempSync(join(tmpdir(), "audioderg-measure-"));
const config = join(work, "config");
const sounds = join(work, "sounds");
mkdirSync(sounds, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function launch() {
  const port = await freePort();
  const started = performance.now();
  const app = spawn(BINARY, {
    env: { ...process.env, AUDIODERG_CONFIG_DIR: config, TAURI_WEBDRIVER_PORT: String(port) },
    stdio: "ignore",
  });
  for (;;) {
    if (app.exitCode !== null) throw new Error(`the app exited with ${app.exitCode}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/status`)).ok) break;
    } catch {
      if (performance.now() - started > 30_000) throw new Error("the app did not start");
    }
    await sleep(20);
  }
  const browser = await remote({ hostname: "127.0.0.1", port, capabilities: {}, logLevel: "error" });
  await browser.$('nav[aria-label="Workspaces"]').waitForExist({ timeout: 15_000, interval: 20 });
  const ms = performance.now() - started;
  const quit = () =>
    new Promise((resolve) => {
      app.once("close", resolve);
      app.kill();
    });
  return { browser, app, ms, quit };
}

/** A command, as the interface would send it. */
async function call(browser, command, args) {
  const reply = await browser.execute(
    (command, args) =>
      window.__TAURI_INTERNALS__.invoke(command, args).then(
        (value) => ({ value }),
        (error) => ({ error: JSON.stringify(error) }),
      ),
    command,
    args ?? {},
  );
  if (reply.error) throw new Error(`${command}: ${reply.error}`);
  return reply.value;
}

/** Proportional memory of the app and the processes it started, in MB. */
function memory(root) {
  const parents = new Map();
  for (const entry of readdirSync("/proc").filter((e) => /^\d+$/.test(e))) {
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      parents.set(Number(entry), Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]));
    } catch {}
  }
  const tree = [root];
  for (const pid of tree) for (const [child, parent] of parents) if (parent === pid) tree.push(child);
  let kb = 0;
  for (const pid of tree) {
    try {
      kb += Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"))?.[1] ?? 0);
    } catch {}
  }
  return Math.round(kb / 1024);
}

/** PipeWire's running count of late buffers for the app's stream. */
function dropouts() {
  const lines = execFileSync("pw-top", ["-b", "-n", "3"], { encoding: "utf8" })
    .split("\n")
    .filter((l) => /audioderg/i.test(l));
  const last = lines.at(-1)?.trim().split(/\s+/);
  return last ? { errors: Number(last[8]), quantum: Number(last[2]), rate: Number(last[3]) } : null;
}

/** A short 16-bit mono tone, different for each number. */
function wav(n) {
  const frames = 4800;
  const out = Buffer.alloc(44 + frames * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + frames * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(48000, 24);
  out.writeUInt32LE(96000, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    out.writeInt16LE(Math.round(8000 * Math.sin((i * (100 + n)) / 2000)), 44 + i * 2);
  }
  return out;
}

const timed = async (work) => {
  const at = performance.now();
  const value = await work();
  return [Math.round(performance.now() - at), value];
};

const report = (name, value) => console.log(`${name.padEnd(44)} ${value}`);
let app;
try {
  report("machine", `${cpus().length} threads, ${Math.round(totalmem() / 2 ** 30)} GB`);
  app = await launch();
  await app.quit();
  const launches = [];
  for (let i = 0; i < 5; i++) {
    app = await launch();
    launches.push(Math.round(app.ms));
    if (i < 4) await app.quit();
  }
  report("NR-1 launch to window, warm, 5 runs (ms)", launches.join(", "));
  const { browser } = app;
  await browser.setTimeout({ script: 300_000 });

  let state = await call(browser, "app_state");
  await call(browser, "update_settings", { settings: { ...state.settings, volume: 0 } });
  state = await call(browser, "create_project", { parent: work, name: "Measure" });
  const session = state.projectSession;
  report("NR-2 memory, empty project (MB)", memory(app.app.pid));

  const generate = {
    presetId: (await call(browser, "list_presets"))[0].id,
    durationSecs: 2,
    pitch: 0,
    intensity: 0.5,
    texture: 0.5,
    randomness: 0.5,
    seed: 7,
    variations: 8,
    layers: null,
    graph: null,
  };
  const [generated] = await timed(() => call(browser, "generate", { request: generate, live: true }));
  report("NR-5 eight variations of 2 s (ms)", generated);

  // Eight tracks of generated loops.
  let song = await call(browser, "song");
  song = await call(browser, "compose_loop", { song, request: { mood: "heroic", bars: 16, seed: 3 } });
  const made = song.tracks.filter((t) => t.clips.length > 0);
  const tracks = Array.from({ length: 8 }, (_, i) => {
    const from = made[i % made.length];
    return {
      ...from,
      id: `measure-track-${i}`,
      name: `${from.name} ${i + 1}`,
      gainDb: -12,
      clips: from.clips.map((c, j) => ({ ...c, id: `measure-clip-${i}-${j}` })),
    };
  });
  song = await call(browser, "save_song", { song: { ...song, tracks }, expectedSession: session });
  const [mixed] = await timed(() => call(browser, "song_info", { song }));
  report("first mix of 8 tracks (ms)", mixed);
  const [remixed] = await timed(() =>
    call(browser, "song_info", { song: { ...song, masterDb: song.masterDb - 1 } }),
  );
  report("mix again after a level change (ms)", remixed);

  for (let n = 0; n < 1000; n++) writeFileSync(join(sounds, `tone-${n}.wav`), wav(n));
  const paths = readdirSync(sounds).map((f) => join(sounds, f));
  const [imported] = await timed(() => call(browser, "import_files", { paths, expectedSession: session }));
  report("import 1000 short files (ms)", imported);
  const [listed] = await timed(() => call(browser, "library"));
  report("list a 1000-sound library (ms)", listed);

  await app.quit();
  app = await launch();
  const again = app.browser;
  await again.setTimeout({ script: 300_000 });
  report("launch with that project (ms)", Math.round(app.ms));
  // The longest gap between frames while the app is busy.
  await again.execute(() => {
    window.__stall = 0;
    let last = performance.now();
    const tick = (now) => {
      window.__stall = Math.max(window.__stall, now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const stall = async () => Math.round(await again.execute(() => window.__stall));
  const reset = () => again.execute(() => (window.__stall = 0));
  await sleep(500);
  await reset();
  const [shown] = await timed(async () => {
    await again.$('//nav//button[normalize-space(.)="Library"]').click();
    await again.$('ul[aria-label="Assets"] li:first-child').waitForExist({ timeout: 60_000 });
  });
  report("open the Library view (ms)", shown);
  report("NR-6 longest frame gap opening it (ms)", await stall());

  state = await call(again, "app_state");
  song = await call(again, "song");
  await reset();
  await call(again, "export_song", {
    expectedSession: state.projectSession,
    what: "song",
    wrap: false,
    settings: {
      format: "ogg",
      sampleRate: 48000,
      depth: "pcm16",
      quality: 6,
      channels: 2,
      normalizeDb: null,
      folder: "",
      nameTemplate: "{name}",
      replace: true,
    },
  });
  report("NR-6 longest frame gap during export (ms)", await stall());

  // How long until the engine says it is playing. Not the speaker.
  await call(again, "song_info", { song });
  const responses = [];
  for (let i = 0; i < 5; i++) {
    responses.push(
      await again.execute((song) => {
        const { invoke, transformCallback } = window.__TAURI_INTERNALS__;
        let done;
        const heard = new Promise((resolve) => (done = resolve));
        let at = 0;
        let answered = false;
        const id = transformCallback((message) => {
          const state = message.message ?? message;
          if (at && !answered && state.status === "playing" && state.positionSecs > 0) {
            answered = true;
            done(Math.round(performance.now() - at));
          }
        });
        invoke("watch_transport", { channel: `__CHANNEL__:${id}` }).then(() => {
          at = performance.now();
          invoke("play", { target: { kind: "song", song }, repeat: true });
        });
        return heard;
      }, song),
    );
    await call(again, "stop_playback");
    await sleep(300);
  }
  report("NR-3 play to engine progress (ms)", responses.join(", "));

  await call(again, "set_loop", { looping: true });
  await call(again, "play", { target: { kind: "song", song }, repeat: true });
  await sleep(5000);
  const before = dropouts();
  await reset();
  report("NR-2 memory, playing, 1000 sounds (MB)", memory(app.app.pid));
  await sleep(minutes * 60_000);
  const after = dropouts();
  if (before && after) {
    report("buffer", `${after.quantum} frames at ${after.rate} Hz`);
    report(`NR-4 late buffers in ${minutes} min of 8 tracks`, after.errors - before.errors);
  } else {
    report("NR-4", "no AudioDerg stream seen by pw-top");
  }
  report("NR-2 memory after playback (MB)", memory(app.app.pid));
  await call(again, "stop_playback");
} finally {
  await app?.quit();
  rmSync(work, { recursive: true, force: true });
}
