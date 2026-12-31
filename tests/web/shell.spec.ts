import { expect, type Page, test } from "@playwright/test";

/** Stand in for the Rust side: `invoke` goes through this object. */
async function mockBackend(page: Page, open: boolean) {
  await page.addInitScript((open) => {
    const project = {
      id: "1",
      name: "Starfall Prototype",
      path: "/home/dev/Documents/AudioDerg/Starfall Prototype.adproj",
      description: "Sound set for the first playable.",
      createdAt: "2026-12-30T12:00:00Z",
    };
    const state = {
      version: "0.1.0",
      errorLog: "/home/dev/.config/AudioDerg/errors.log",
      project: open ? project : null,
      projectSession: open ? "test" : null,
      recents: [
        { name: project.name, path: project.path, missing: false },
        { name: "Old Jam Game", path: "/media/usb/Old Jam Game.adproj", missing: true },
      ],
      settings: {
        uiScale: 1,
        inspectorCollapsed: false,
        libraryCollapsed: false,
        reopenLastProject: true,
        projectFolder: "/home/dev/Documents/AudioDerg",
        audioDevice: "",
        bufferSize: 512,
        volume: 0.8,
        mcpOnOpen: "off",
      },
    };
    const preset = { durationSecs: 0.5, intensity: 60, texture: 40, randomness: 25 };
    // A small arrangement: four tracks of one-bar clips.
    const patch = {
      wave: "saw",
      detune: 0,
      sub: 0.5,
      attack: 0.01,
      decay: 0.2,
      sustain: 0.5,
      release: 0.1,
      cutoff: 800,
      resonance: 1,
      sweep: 1,
      drive: 0,
      gain: 0.5,
      into: "sine",
      morph: 0,
      voices: 1,
      width: 0,
      drift: 0,
      motion: 0,
      glide: 0,
      chorus: 0,
      echo: 0,
      reverb: 0,
    };
    const notes = (steps: number[], pitch: number) =>
      steps.map((step) => ({ step, length: 2, pitch, velocity: 0.8 }));
    const bar = 96_000;
    const song = {
      tempo: 120,
      beatsPerBar: 4,
      key: 0,
      scale: "minor",
      masterDb: 0,
      loopRegion: [0, bar * 4],
      patterns: [
        {
          id: "p",
          name: "A",
          bars: 1,
          swing: 0,
          parts: [
            { name: "Kick", instrument: { type: "drum", voice: "kick" }, notes: notes([0, 4, 8, 12], 36) },
            { name: "Snare", instrument: { type: "drum", voice: "snare" }, notes: notes([4, 12], 38) },
            { name: "Bass", instrument: { type: "synth", patch }, notes: notes([0, 6, 10], 48) },
          ],
        },
      ],
      tracks: ["Drums", "Bass", "Harmony", "Melody"].map((name, t) => ({
        id: name,
        name,
        color: ["#ff8a5c", "#5fd4ff", "#b6a2ff", "#ffd84d"][t],
        gainDb: -t,
        pan: 0,
        mute: false,
        solo: false,
        clips: [0, 2].map((at) => ({
          id: `${name}-${at}`,
          source: { kind: "pattern", id: "p" },
          start: (at + (t % 2)) * bar,
          sourceIn: 0,
          length: bar,
          gainDb: 0,
          fadeIn: 0,
          fadeOut: 0,
        })),
      })),
    };
    // A laser: two layers, each with movement underneath.
    const wire = (from: number, to: number, port = "in", amount = 1) => ({ from, to, port, amount });
    const at = (id: number, column: number, row: number, module: object) => ({
      id,
      x: column * 208,
      y: row * 132,
      module,
    });
    const tone = { type: "oscillator", wave: "saw", into: "sine", morph: 0, freq: 880 };
    const curve = (...points: number[][]) => ({ type: "curve", points });
    const graph = {
      nodes: [
        at(1, 0, 0, { ...tone, voices: 3, detune: 12, width: 0.5, drift: 0, table: [] }),
        at(2, 0, 1, curve([0, 1], [0.3, 0.2], [1, -1])),
        at(3, 1, 0, { type: "filter", kind: "low", cutoff: 4200, q: 2 }),
        at(4, 1, 1, { type: "lfo", shape: "sine", rate: 9 }),
        at(5, 2, 0, { type: "level", gain: 0.7, pan: 0 }),
        at(6, 2, 1, curve([0, 0], [0.04, 1], [0.35, 0.5], [1, 0])),
        at(7, 0, 2.2, { type: "noise", colour: "pink" }),
        at(8, 1, 2.2, { type: "level", gain: 0.3, pan: 0 }),
        at(9, 1, 3.2, curve([0, 1], [0.12, 0.2], [0.3, 0])),
        at(10, 3, 1.1, {
          type: "output",
          gain: 1,
          drive: 1,
          start: 0,
          end: 1,
          fadeIn: 0,
          fadeOut: 0,
          blend: 0,
          reverse: false,
        }),
      ],
      wires: [
        wire(1, 3),
        wire(3, 5),
        wire(5, 10),
        wire(7, 8),
        wire(8, 10),
        wire(2, 1, "pitch", 24),
        wire(4, 3, "cutoff", 1.5),
        wire(6, 5, "level"),
        wire(9, 8, "level"),
      ],
    };
    const scene = {
      mood: "calm",
      tempo: 66,
      key: 2,
      scale: "major",
      bars: 16,
      chordBars: 2,
      chords: [
        { degree: 0, kind: "seventh" },
        { degree: 3, kind: "ninth" },
        { degree: 5, kind: "triad" },
        { degree: 4, kind: "seventh" },
      ],
      layers: ["drone", "chords", "pulse", "arp", "sparkle"].map((role, i) => ({
        role,
        on: role !== "pulse",
        level: 0.7,
        x: 0.35,
        y: 0.4,
        corners: ["Velvet pad", "Wide saws", "Slow glass", "Night drive"],
        density: 0.4,
        joins: i < 2 ? 0 : 0.2 * i,
        seed: i,
      })),
      journey: [
        [0, 0.35],
        [0.25, 0.55],
        [0.5, 0.75],
        [0.75, 0.5],
        [1, 0.35],
      ],
      space: 0.6,
      looped: true,
    };
    let made = 0;
    let stored: unknown = song;
    type Request = { variations: number; graph: { nodes: { id: number }[] } | null };
    const invoke = async (command: string, args?: { request: Request; song?: unknown }) => {
      if (command === "song") return structuredClone(stored);
      if (command === "save_song") {
        stored = args?.song;
        return stored;
      }
      if (command === "song_info") return { frames: bar * 4, peakDb: -3.2, levels: [0.5] };
      if (command === "instruments") {
        const names = ["Bass", "Velvet pad", "Wide saws", "Slow glass", "Night drive"];
        return names.map((name) => ({ name, patch }));
      }
      if (command === "scene") return null;
      if (command === "new_scene") return structuredClone(scene);
      if (command === "save_scene") return args;
      if (command === "scene_info") return { frames: 96000, peakDb: -2.4, levels: [0.4] };
      if (command === "sound_graph") return graph;
      if (command === "list_presets") {
        return [{ id: "scifi.laser", name: "Laser", category: "scifi", ...preset }];
      }
      if (command === "generate") {
        const request = args?.request;
        // Each module as loud as its volume curve would make it.
        const levels = Array.from({ length: 48 }, (_, i) => Math.min(1, i / 3) * (1 - i / 48) ** 1.5);
        const scopes = request?.graph?.nodes.map(({ id }) => ({ node: id, levels }));
        const variation = { durationSecs: 0.5, peakDb: -6, limitedDb: 0, graph: request?.graph, scopes };
        made += 1;
        return {
          id: made,
          request,
          variations: Array.from({ length: request?.variations ?? 0 }, (_, seed) => ({ ...variation, seed })),
        };
      }
      if (command === "library") {
        const asset = {
          kind: "sfx",
          category: "impacts",
          favourite: false,
          tags: ["metal", "door"],
          collections: [],
          licence: "",
          attribution: "",
          licenceUrl: "",
          termsNote: "",
          origin: "import",
          format: "wav",
          sampleRate: 48000,
          channels: 2,
          frames: 96000,
          edits: [{ op: "gain", db: -3 }],
          loopStart: 24000,
          loopEnd: 72000,
          originalFilename: "door.wav",
          request: null,
          variation: null,
          revision: 1,
          createdAt: "2026-12-30T12:00:00Z",
          missing: false,
        };
        return {
          assets: ["Door slam", "Engine hum", "Menu click"].map((name, i) => ({
            ...asset,
            name,
            id: String(i),
            favourite: i === 0,
            missing: i === 2,
          })),
          collections: [{ id: "c", name: "Level one" }],
          orphans: 0,
          trash: [{ id: "gone", name: "Old whoosh" }],
        };
      }
      if (command === "waveform") {
        const wave = Array.from({ length: 600 }, (_, i) => {
          const level = Math.abs(Math.sin(i / 40)) * (1 - i / 700);
          return [-level, level];
        }).flat();
        return { frames: 96000, channels: [wave, wave] };
      }
      if (command === "export_history") return [];
      if (command === "mcp_setup" || command === "mcp_register") {
        const state = command === "mcp_register" ? "added" : "absent";
        return {
          command: "/usr/bin/audioderg",
          args: ["--mcp"],
          clients: [
            { id: "claude", name: "Claude Code", state },
            { id: "codex", name: "Codex", state: "missing" },
          ],
        };
      }
      if (command === "asset_usage") return { clips: 2, tracks: ["Drums"], patterns: [] };
      if (command === "update_settings") {
        state.settings = (args as unknown as { settings: typeof state.settings }).settings;
      }
      if (command === "save_variation" || command === "save_design") {
        const { name } = args as unknown as { name: string };
        return {
          id: `saved-${name}`,
          name,
          kind: "sfx",
          category: "",
          favourite: false,
          tags: [],
          collections: [],
          origin: "procedural",
          frames: 24000,
          channels: 1,
          edits: [],
          revision: 1,
          request: null,
          missing: false,
        };
      }
      if (command === "draft" || command === "save_draft" || command === "log_error") return null;
      if (command === "audio_devices") return [{ id: "a", name: "Built-in Audio Analog Stereo" }];
      return structuredClone(state);
    };
    Object.assign(window, { __TAURI_INTERNALS__: { invoke, transformCallback: () => 1 } });
  }, open);
}

for (const [width, height] of [
  [1280, 720],
  [1920, 1080],
] as const) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    for (const open of [false, true]) {
      test(`shell fits, ${open ? "with" : "without"} a project`, async ({ page }) => {
        await mockBackend(page, open);
        await page.goto("/");
        await expect(page.getByRole("navigation", { name: "Workspaces" })).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(overflow).toBe(0);
        await expect(page.getByRole("button", { name: "Play", exact: true })).toBeInViewport();
        await page.screenshot({ path: `test-results/shots/${width}-${open ? "project" : "empty"}.png` });
      });
    }

    test("quick sound studio", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Sounds", exact: true }).click();
      await page.getByRole("button", { name: "Quick" }).click();
      await page.getByRole("button", { name: "Generate" }).click();
      await expect(page.getByRole("button", { name: "Variation 8" })).toBeInViewport();
      for (const i of [2, 5, 8]) await page.getByLabel(`Select variation ${i}`, { exact: true }).check();
      await expect(page.getByText("3 selected", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Save & export" })).toBeInViewport();

      // Dials turn by dragging, by arrow keys and by typing.
      const dial = page.getByRole("slider", { name: "Intensity slider" });
      const number = page.getByLabel("Intensity", { exact: true });
      const at = await dial.boundingBox();
      if (!at) throw new Error("no dial");
      await page.mouse.move(at.x + 20, at.y + 20);
      await page.mouse.down();
      await page.mouse.move(at.x + 20, at.y - 10, { steps: 3 });
      await page.mouse.up();
      await expect(number).toHaveValue("80");
      await page.keyboard.press("ArrowDown");
      await expect(number).toHaveValue("79");
      await number.fill("60");
      await expect(dial).toHaveValue("600");
      const main = page.getByRole("main");
      expect(await main.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-sfx.png` });
    });

    test("library, editor and export", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Project menu" }).click();
      await page.getByRole("menuitem", { name: "All sounds" }).click();
      await page.getByRole("button", { name: /^Door slam/ }).click();
      const main = page.getByRole("main");
      const overflow = () => main.evaluate((m) => m.scrollWidth - m.clientWidth);
      expect(await overflow()).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-library.png` });
      await page.getByRole("button", { name: /^Door slam/ }).dblclick();
      await expect(page.getByRole("toolbar", { name: "Edit" })).toBeVisible();
      const canvas = page.getByRole("application").getByRole("img");
      const box = await canvas.boundingBox();
      if (!box) throw new Error("no waveform");
      await page.mouse.move(box.x + box.width * 0.6, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.8, box.y + 20);
      await page.mouse.up();
      await expect(page.getByRole("button", { name: "Trim to selection" })).toBeEnabled();
      expect(await overflow()).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-editor.png` });
      await page.keyboard.press("Control+e");
      await expect(page.getByRole("dialog", { name: "Export Door slam" })).toBeVisible();
      await page.screenshot({ path: `test-results/shots/${width}-export.png` });
    });

    test("music studio", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Music", exact: true }).click();
      const main = page.getByRole("main");
      const overflow = () => main.evaluate((m) => m.scrollWidth - m.clientWidth);
      const clips = page.getByRole("button", { name: /^Clip / });
      await expect(clips).toHaveCount(8);
      await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();

      // Move a clip two bars later by dragging it (60 px per second).
      const clip = page.getByRole("button", { name: "Clip A on Drums" }).last();
      const before = await clip.boundingBox();
      if (!before) throw new Error("no clip");
      await page.mouse.move(before.x + 40, before.y + 20);
      await page.mouse.down();
      await page.mouse.move(before.x + 40 + 240, before.y + 20);
      await page.mouse.up();
      await expect.poll(async () => (await clip.boundingBox())?.x).toBeCloseTo(before.x + 240, 0);
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await clip.boundingBox())?.x).toBeCloseTo(before.x, 0);

      await clip.focus();
      await page.keyboard.press("Control+d");
      await expect(clips).toHaveCount(9);
      await page.keyboard.press("Delete");
      await expect(clips).toHaveCount(8);

      // Bar numbers sit over the bars they name.
      const lane = await page.getByTestId("lane-Drums").boundingBox();
      expect((await page.getByTestId("ruler").boundingBox())?.x).toBe(lane?.x);

      // Drag the ruler to set a loop region of one bar.
      const ruler = await page.getByTestId("ruler").boundingBox();
      if (!ruler) throw new Error("no ruler");
      // From beat 3, clear of the playhead at the start.
      await page.mouse.move(ruler.x + 60, ruler.y + 8);
      await page.mouse.down();
      await page.mouse.move(ruler.x + 180, ruler.y + 8);
      await page.mouse.up();
      await expect
        .poll(async () => (await page.getByTestId("loop-region").boundingBox())?.width)
        .toBeCloseTo(120, 0);

      await page.getByRole("button", { name: "Solo Bass" }).click();
      await expect(page.getByRole("button", { name: "Solo Bass" })).toHaveAttribute("aria-pressed", "true");
      await clips.first().click();
      expect(await overflow()).toBe(0);
      await expect(page.getByRole("button", { name: "Play", exact: true })).toBeInViewport();
      await page.screenshot({ path: `test-results/shots/${width}-arrange.png` });

      await page.getByRole("button", { name: "Patterns" }).click();
      await expect(page.getByRole("button", { name: "Loop pattern" })).toBeEnabled();
      // A pattern with a melody opens on it; drums are the other half.
      const half = page.getByRole("group", { name: "Editing" });
      await expect(page.getByRole("application", { name: "Bass notes" })).toBeVisible();
      await half.getByRole("button", { name: "Drums" }).click();
      const step = page.getByRole("button", { name: "Snare step 1", exact: true });
      await step.click();
      await expect(step).toHaveAttribute("aria-pressed", "true");
      // Arrow keys walk the grid; Enter toggles.
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: "Snare step 2", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      // The same cells set velocity, chance and rolls.
      const mode = page.getByRole("group", { name: "Clicking a step changes" });
      await mode.getByRole("button", { name: "Roll" }).click();
      await step.click();
      await step.click();
      await mode.getByRole("button", { name: "Chance" }).click();
      const second = page.getByRole("button", { name: "Snare step 2", exact: true });
      await second.click();
      await mode.getByRole("button", { name: "Velocity" }).click();
      await second.click();
      await expect(step).toHaveAttribute("aria-description", "velocity 80%, chance 100%, 3 hits");
      await expect(second).toHaveAttribute("aria-description", "velocity 75%, chance 75%, 1 hit");
      await expect(page.getByRole("button", { name: "Reroll" })).toBeVisible();
      // An empty square takes a note in every mode.
      const third = page.getByRole("button", { name: "Snare step 3", exact: true });
      await third.click();
      await expect(third).toHaveAttribute("aria-pressed", "true");
      await mode.getByRole("button", { name: "Notes" }).click();
      // A row edited by hand is locked; clearing it unlocks it.
      const lock = page.getByRole("button", { name: "Lock Snare" });
      await expect(lock).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Clear Snare" }).click();
      await expect(third).toHaveAttribute("aria-pressed", "false");
      await expect(lock).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("Control+z");
      await expect(third).toHaveAttribute("aria-pressed", "true");
      expect(await overflow()).toBe(0);
      // The beat map writes drum steps only once it is moved, as one undo.
      await page.getByRole("button", { name: "Beat map", exact: true }).click();
      const pad = page.getByRole("application", { name: "Beat pad" });
      const written = page.locator('[aria-label^="Closed hat step"][aria-pressed="true"]');
      await expect(written).toHaveCount(0);
      // The map sits beside the drums, which stay on screen.
      await expect(page.getByRole("button", { name: "Snare step 3", exact: true })).toBeInViewport();
      const square = await pad.boundingBox();
      if (!square) throw new Error("no pad");
      await page.mouse.move(square.x + 30, square.y + square.height - 30);
      await page.mouse.down();
      await page.mouse.move(square.x + square.width - 30, square.y + 30, { steps: 8 });
      await page.mouse.up();
      await expect(written.first()).toBeVisible();
      expect(await overflow()).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-beatmap.png` });
      await expect(third).toHaveAttribute("aria-pressed", "true");
      // A style uses more drums than the three.
      await page.getByLabel("Beat style").selectOption("Battle");
      await expect(page.getByRole("button", { name: "Remove High tom" })).toBeVisible();
      await page.getByRole("button", { name: "Undo beat" }).click();
      await expect(written).toHaveCount(0);
      await page.getByRole("button", { name: "Beat map", exact: true }).click();
      // The hat row the map added went with it.
      await expect(page.getByRole("button", { name: "Remove Closed hat" })).toHaveCount(0);
      await page.getByRole("button", { name: "Remove Snare" }).click();
      await expect(third).toHaveCount(0);
      await page.keyboard.press("Control+z");
      await expect(third).toBeVisible();
      await page.getByRole("button", { name: "Beat map", exact: true }).click();
      await page.getByRole("button", { name: "Close beat map" }).click();
      await expect(pad).toHaveCount(0);
      // The beat map belongs to the drums and goes away with them.
      await page.getByRole("button", { name: "Beat map", exact: true }).click();
      await half.getByRole("button", { name: "Melody" }).click();
      await expect(pad).toHaveCount(0);
      const grid = page.getByRole("application", { name: "Bass notes" });
      await expect(grid).toBeVisible();
      await expect(
        page.getByRole("complementary", { name: "Inspector" }).getByText("Cutoff", { exact: true }),
      ).toBeVisible();
      const at = (name: string, step: number) =>
        page.getByRole("button", { name: `${name} step ${step}`, exact: true });
      const spot = async (name: string, step: number) => {
        const row = grid.locator(`[data-row="${name}"]`);
        await row.scrollIntoViewIfNeeded();
        const box = await row.boundingBox();
        if (!box) throw new Error(`no row ${name}`);
        const cell = box.width / 16;
        return { x: box.x + (step - 0.5) * cell, y: box.y + box.height / 2, cell, row: box.height };
      };
      // Click to place, drag to move, drag the end to lengthen, click to remove.
      let from = await spot("G3", 3);
      await page.mouse.click(from.x, from.y);
      await expect(at("G3", 3)).toHaveAttribute(
        "aria-description",
        "2 steps, velocity 80%, chance 100%, 1 hit",
      );
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + from.cell * 2, from.y - from.row, { steps: 4 });
      await page.mouse.up();
      // One row up in C minor is G sharp.
      await expect(at("G♯3", 5)).toBeVisible();
      await expect(at("G3", 3)).toHaveCount(0);
      const end = await at("G♯3", 5).getByTestId("note-end").boundingBox();
      if (!end) throw new Error("no end");
      await page.mouse.move(end.x + 3, end.y + 5);
      await page.mouse.down();
      await page.mouse.move(end.x + 3 + from.cell * 2, end.y + 5, { steps: 4 });
      await page.mouse.up();
      await expect(at("G♯3", 5)).toHaveAttribute("aria-description", /^4 steps/);
      from = await spot("G♯3", 5);
      await page.mouse.click(from.x, from.y);
      await expect(at("G♯3", 5)).toHaveCount(0);
      // Dragging while placing makes a longer note.
      from = await spot("C4", 9);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + from.cell * 3, from.y, { steps: 4 });
      await page.mouse.up();
      await expect(at("C4", 9)).toHaveAttribute("aria-description", /^4 steps/);
      // The keyboard does the same.
      await grid.focus();
      for (const key of ["ArrowRight", "Enter"]) await page.keyboard.press(key);
      await expect(grid).toHaveAttribute("aria-description", /Cursor on/);
      // One click places a chord from the key.
      await page.getByLabel("Place").selectOption("chord");
      from = await spot("C3", 13);
      await page.mouse.click(from.x, from.y);
      for (const name of ["C3", "D♯3", "G3"]) await expect(at(name, 13)).toBeVisible();
      // Two bars: repeat the first into the second.
      await page.getByLabel("Bars").selectOption("2");
      await page.getByRole("button", { name: "Bar 1", exact: true }).click();
      await page.getByRole("button", { name: "Repeat", exact: true }).click();
      await expect(at("C3", 29)).toBeVisible();
      await page.getByRole("button", { name: "Suggest a melody" }).click();
      await expect(at("C3", 29)).toHaveCount(0);
      await page.keyboard.press("Control+z");
      await expect(at("C3", 29)).toBeVisible();
      await page.getByRole("button", { name: "Suggest a melody" }).click();
      // Another instrument shows the bass behind it, on the same pitches, out of reach.
      const bassNotes = await grid.getByRole("button").count();
      await page.getByLabel("Add instrument").selectOption("synth:Velvet pad");
      const pad2 = page.getByRole("application", { name: "Velvet pad notes" });
      await expect(pad2.locator("[data-ghost]")).toHaveCount(bassNotes);
      await expect(pad2.getByRole("button")).toHaveCount(0);
      await page.getByRole("button", { name: "Find Bass" }).click();
      const ghost = pad2.locator("[data-ghost]").first();
      await expect(ghost).toBeInViewport();
      // A click passes through it and places this instrument's note.
      const under = await ghost.boundingBox();
      if (!under) throw new Error("no ghost");
      await page.mouse.click(under.x + 4, under.y + under.height / 2);
      await expect(pad2.getByRole("button")).not.toHaveCount(0);
      expect(await overflow()).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-pattern.png` });
      await page.getByLabel("Show others").uncheck();
      await expect(pad2.locator("[data-ghost]")).toHaveCount(0);

      await page.getByRole("button", { name: "Generate loop" }).click();
      await expect(page.getByRole("dialog", { name: "Generate loop" })).toBeVisible();
      await page.screenshot({ path: `test-results/shots/${width}-compose.png` });
    });

    test("a clip drag can be cancelled, refused and carried past the edge", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Music", exact: true }).click();
      const clip = page.getByRole("button", { name: "Clip A on Drums" }).first();
      const left = async () => Math.round((await clip.boundingBox())?.x ?? Number.NaN);
      await expect(clip).toBeVisible();
      const home = await clip.boundingBox();
      if (!home) throw new Error("no clip");
      const y = home.y + 20;
      const grab = async () => {
        await page.mouse.move(home.x + 40, y);
        await page.mouse.down();
      };
      const by = (dx: number) => page.mouse.move(home.x + 40 + dx, y, { steps: 3 });

      // Escape puts it back, and the release that follows does nothing.
      await grab();
      await by(240);
      await expect.poll(left).toBe(Math.round(home.x + 240));
      await page.keyboard.press("Escape");
      await expect.poll(left).toBe(Math.round(home.x));
      await page.mouse.up();
      await expect.poll(left).toBe(Math.round(home.x));

      // Dragged away and back again, it stays where it began.
      await grab();
      await by(240);
      await by(1);
      await page.mouse.up();
      await expect.poll(left).toBe(Math.round(home.x));

      // Its neighbour starts two bars on: that spot is shown and refused.
      await grab();
      await by(180);
      await expect(clip).toContainText("occupied");
      await page.mouse.up();
      await expect.poll(left).toBe(Math.round(home.x));

      // Trimming the end shortens the clip once it is let go.
      const end = await clip.getByTestId("trim-end").boundingBox();
      if (!end) throw new Error("no trim handle");
      await page.mouse.move(end.x + end.width / 2, end.y + 20);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width / 2 - 60, end.y + 20, { steps: 3 });
      await page.mouse.up();
      await expect.poll(async () => (await clip.boundingBox())?.width).toBeCloseTo(home.width - 60, 0);
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await clip.boundingBox())?.width).toBeCloseTo(home.width, 0);

      // Held at the right edge, the timeline scrolls and the clip goes on.
      const timeline = page.locator("[data-timeline]");
      const area = await timeline.boundingBox();
      if (!area) throw new Error("no timeline");
      await grab();
      await page.mouse.move(area.x + area.width - 4, y, { steps: 3 });
      await expect.poll(() => timeline.evaluate((e) => e.scrollLeft)).toBeGreaterThan(200);
      await page.mouse.up();
      const moved = await timeline.evaluate((e) => e.scrollLeft);
      const carried = page.getByRole("button", { name: "Clip A on Drums" }).last();
      expect(((await carried.boundingBox())?.x ?? 0) + moved).toBeGreaterThan(area.x + area.width - 100);
    });

    test("start buttons lead to each studio, and a set is kept and exported by keyboard", async ({
      page,
    }) => {
      await mockBackend(page, true);
      await page.goto("/");
      const home = () => page.getByRole("button", { name: "Home", exact: true }).click();
      for (const name of ["Quick variations", "Edit graph", "Design a riser or drone", "Make a loop"]) {
        await expect(page.getByRole("button", { name })).toBeInViewport();
      }
      await page.getByRole("button", { name: "Make a loop" }).click();
      await expect(page.getByRole("dialog", { name: "Generate loop" })).toBeVisible();
      await page.keyboard.press("Escape");
      await home();
      await page.getByRole("button", { name: "Quick variations" }).click();
      await page.keyboard.press("Control+Enter");
      await expect(page.getByRole("button", { name: "Variation 8" })).toBeVisible();
      for (const key of ["2", "k", "5", "k", "8", "k"]) await page.keyboard.press(key);
      await expect(page.getByText("3 selected", { exact: true })).toBeVisible();
      await page.keyboard.press("Control+e");
      await expect(page.getByRole("dialog")).toBeVisible();
    });

    test("sounds are dragged from the library onto the timeline", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Music", exact: true }).click();
      const panel = page.getByRole("complementary", { name: "Library panel" });
      // A narrow window has room for the panel or the inspector, not both.
      if (width < 1440) {
        await expect(panel).toHaveCount(0);
        await page.getByRole("button", { name: "Library panel" }).click();
      }
      await expect(panel).toBeInViewport();
      await expect(panel.getByRole("list", { name: "My sounds" })).toBeVisible();
      await expect(panel.getByRole("list", { name: "Built-in Sci-fi" })).toBeVisible();
      const main = page.getByRole("main");
      expect(await main.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);

      const clips = page.getByRole("button", { name: /^Clip / });
      const count = await clips.count();
      const source = await panel.getByRole("button", { name: /^Door slam/ }).boundingBox();
      const lane = await page.getByTestId("lane-Drums").boundingBox();
      if (!source || !lane) throw new Error("nothing to drag");
      const carry = async (x: number, y: number) => {
        await page.mouse.move(source.x + 20, source.y + 10);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 4 });
      };

      // On top of a clip it says so and drops nothing.
      await carry(lane.x + 10, lane.y + 30);
      await expect(page.getByTestId("arriving")).toContainText("occupied");
      await page.mouse.up();
      await expect(clips).toHaveCount(count);

      // Below the last track it makes a new one.
      await carry(lane.x + 10, lane.y + 30);
      const added = await page.getByTestId("lane-new").boundingBox();
      if (!added) throw new Error("no place for a new track");
      await page.mouse.move(added.x + 240, added.y + 30, { steps: 4 });
      await expect(page.getByTestId("arriving")).toContainText("Door slam");
      await page.screenshot({ path: `test-results/shots/${width}-carry.png` });
      await page.mouse.up();
      await expect(page.getByRole("button", { name: "Clip Door slam on Door slam" })).toBeVisible();
      await expect(clips).toHaveCount(count + 1);

      // Escape leaves everything as it was.
      await carry(added.x + 400, added.y + 30);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(clips).toHaveCount(count + 1);
    });

    test("double-clicking a clip opens what made it, with a way back", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Music", exact: true }).click();
      const bar = page.getByRole("region", { name: "Editing a clip" });
      const clip = page.getByRole("button", { name: "Clip A on Drums" }).first();
      await clip.dblclick();
      await expect(bar).toContainText("Editing pattern A from track Drums");
      await expect(page.getByRole("button", { name: "Loop pattern" })).toBeInViewport();
      await page.screenshot({ path: `test-results/shots/${width}-editing.png` });
      await bar.getByRole("button", { name: "Back to timeline" }).click();
      await expect(clip).toBeFocused();
      await expect(bar).toHaveCount(0);
      // The keyboard does the same.
      await page.keyboard.press("Enter");
      await expect(bar).toBeVisible();
    });

    test("the project menu holds saving and opening", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Project menu" }).click();
      for (const name of ["New project", "Open project", "Save project", "Save project as"]) {
        await expect(page.getByRole("menuitem", { name, exact: true })).toBeInViewport();
      }
      await page.screenshot({ path: `test-results/shots/${width}-menu.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(page.getByRole("status", { name: "Save state" })).toHaveText("Saved");
    });

    test("nothing spills out at the largest interface scale", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "24px";
      });
      for (const name of ["Sounds", "Ambience", "Music"]) {
        await page.getByRole("button", { name, exact: true }).click();
        const spill = await page.evaluate(
          () =>
            [...document.querySelectorAll("header, footer, header button, footer button")].filter(
              (e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth,
            ).length,
        );
        expect(spill, name).toBe(0);
      }
      await page.screenshot({ path: `test-results/shots/${width}-scaled.png` });
    });

    test("synth studio", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Ambience", exact: true }).click();
      await page.getByRole("button", { name: "New soundscape" }).click();
      const pad = page.getByRole("application", { name: "Sound pad" });
      await expect(pad).toBeVisible();
      const main = page.getByRole("main");
      const spill = () =>
        main.evaluate((m) => [m.scrollWidth - m.clientWidth, m.scrollHeight - m.clientHeight]);
      expect(await spill()).toEqual([0, 0]);
      await expect(page.getByRole("button", { name: "Save to library" })).toBeInViewport();

      // Dragging moves the dot: right is brighter, up is busier.
      const box = await pad.boundingBox();
      if (!box) throw new Error("no pad");
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.25, { steps: 4 });
      await page.mouse.up();
      await expect(pad).toHaveAttribute("aria-description", /Brightness 75%, movement 75%/);
      await page.keyboard.press("ArrowLeft");
      await expect(pad).toHaveAttribute("aria-description", /Brightness 70%/);

      // A journey point is dragged, added and removed.
      const curve = page.getByRole("application", { name: "Journey curve" });
      const points = page.getByRole("slider", { name: /^Journey point/ });
      await expect(points).toHaveCount(5);
      const third = await points.nth(2).boundingBox();
      const area = await curve.boundingBox();
      if (!third || !area) throw new Error("no curve");
      await page.mouse.move(third.x + third.width / 2, third.y + third.height / 2);
      await page.mouse.down();
      await page.mouse.move(third.x + third.width / 2, area.y + 2, { steps: 3 });
      await page.mouse.up();
      await expect(points.nth(2)).toHaveAttribute("aria-valuenow", "100");
      await page.mouse.click(area.x + area.width * 0.12, area.y + area.height * 0.5);
      await expect(points).toHaveCount(6);
      await points.nth(1).focus();
      await page.keyboard.press("Delete");
      await expect(points).toHaveCount(5);
      await page.keyboard.press("Control+z");
      await expect(points).toHaveCount(6);
      await page.screenshot({ path: `test-results/shots/${width}-synth.png` });
    });

    test("breed a sound and continue editing its graph", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      await button("Sounds").click();
      await button("Design").click();
      await button("Drone").click();
      await button("Set A").click();
      await button("Breed variations").click();
      await expect(page.getByRole("button", { name: /^Variation [1-4]/ })).toHaveCount(4);
      await page.getByRole("button", { name: /^Variation 2/ }).click();
      await page.getByLabel("Select variation 1", { exact: true }).check();
      await page.getByLabel("Select variation 3", { exact: true }).check();
      await expect(button("Save & export")).toBeInViewport();
      await button("Set B").click();
      await expect(button("Select parent B")).toHaveAttribute("aria-pressed", "true");
      await button("Undo").click();
      await expect(button("Select parent B")).toHaveText(/Sweep/);
      await button("Redo").click();
      await expect(button("Play sound")).toBeEnabled();
      const main = page.getByRole("main");
      expect(
        await main.evaluate((m) => [m.scrollWidth - m.clientWidth, m.scrollHeight - m.clientHeight]),
      ).toEqual([0, 0]);
      await page.screenshot({ path: `test-results/shots/${width}-design.png` });
      await button("Send to graph editor").click();
      await expect(page.locator("[data-node]")).toHaveCount(12);
      await expect(page.locator("[data-wire]")).toHaveCount(13);
      // The family is still there on the way back.
      await button("Design").click();
      await expect(button("Select parent B")).toHaveAttribute("aria-pressed", "true");
      await button("Ambience").click();
      await expect(button("New soundscape")).toBeVisible();
    });

    test("graph editor", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Sounds", exact: true }).click();
      await expect(page.getByRole("status", { name: "Sound state" })).toHaveText("New, not in library");
      for (const name of ["Sound name", "New sound", "Open sound"]) {
        await expect(page.getByLabel(name, { exact: true })).toBeInViewport();
      }
      await expect(page.getByRole("button", { name: "Save as new" })).toBeInViewport();
      const canvas = page.getByTestId("canvas");
      const node = (name: string) => canvas.getByRole("button", { name, exact: true });
      const wires = page.locator("[data-wire]");
      await expect(wires).toHaveCount(9);
      const main = page.getByRole("main");
      expect(await main.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);
      expect(await main.evaluate((m) => m.scrollHeight - m.clientHeight)).toBe(0);
      // The whole graph is in view, and nothing covers a module's own parts.
      const area = await canvas.boundingBox();
      const last = await node("Curve 3").boundingBox();
      if (!area || !last) throw new Error("no graph");
      expect(last.y + last.height).toBeLessThanOrEqual(area.y + area.height);
      await page.screenshot({ path: `test-results/shots/${width}-graph.png` });

      const middle = async (target: ReturnType<typeof node>) => {
        const box = await target.boundingBox();
        if (!box) throw new Error("not on screen");
        return [box.x + box.width / 2, box.y + box.height / 2] as const;
      };
      const drag = async (from: readonly [number, number], to: readonly [number, number]) => {
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
        await page.mouse.move(...to);
        await page.mouse.up();
      };

      // Drag a wire from the LFO to the second level.
      const plug = canvas.getByRole("button", { name: "Drag a wire from LFO" });
      await drag(await middle(plug), await middle(node("Level 2")));
      await expect(wires).toHaveCount(10);
      await expect(page.getByLabel("Level 2 volume", { exact: true })).toHaveValue("1");
      await page.keyboard.press("Delete");
      await expect(wires).toHaveCount(9);
      // A curve makes no sound, so the output refuses it.
      await drag(
        await middle(canvas.getByRole("button", { name: /from Curve 1/ })),
        await middle(node("Output")),
      );
      await expect(wires).toHaveCount(9);

      // Move a module; one undo puts it back.
      const before = await middle(node("Noise"));
      await drag(before, [before[0] + 60, before[1]]);
      await expect.poll(async () => (await middle(node("Noise")))[0]).toBeGreaterThan(before[0] + 50);
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await middle(node("Noise")))[0]).toBeCloseTo(before[0], 0);

      // An effect lands after the selected module, and is heard there.
      await node("Filter").click();
      await page.getByRole("toolbar", { name: "Add a module" }).getByRole("button", { name: "Echo" }).click();
      await expect(page.locator('[data-wire="3-11-in"]')).toHaveCount(1);
      await expect(page.locator('[data-wire="11-5-in"]')).toHaveCount(1);
      await page.screenshot({ path: `test-results/shots/${width}-graph-echo.png` });

      // A new source gets its own row, and the view follows it.
      await page
        .getByRole("toolbar", { name: "Add a module" })
        .getByRole("button", { name: "Noise" })
        .click();
      const added = await node("Noise 2").boundingBox();
      if (!added) throw new Error("not added");
      expect(added.y).toBeGreaterThanOrEqual(area.y);
      expect(added.y + added.height).toBeLessThanOrEqual(area.y + area.height);
      await page.keyboard.press("Control+z");

      // Draw on the volume curve: a click adds a point, dragging moves it.
      await page.getByRole("button", { name: "Pitch · Oscillator" }).click();
      const points = page.getByRole("slider", { name: /Pitch · Oscillator, point/ });
      await expect(points).toHaveCount(3);
      const curves = await page.getByTestId("curve-area").boundingBox();
      if (!curves) throw new Error("no curve");
      const spot = (x: number, y: number) =>
        [curves.x + curves.width * x, curves.y + curves.height * y] as const;
      await drag(spot(0.6, 0.3), spot(0.7, 0.5));
      await expect(points).toHaveCount(4);
      await expect(points.nth(2)).toHaveAttribute("aria-valuetext", /at 0\.350 s/);
      await page.screenshot({ path: `test-results/shots/${width}-graph-curve.png` });
      await page.keyboard.press("Control+z");
      await expect(points).toHaveCount(3);

      // Trim by dragging the end.
      await page.getByRole("button", { name: "Trim and fades" }).click();
      await drag([curves.x + curves.width - 3, curves.y + curves.height - 8], spot(0.8, 0.9));
      await expect(page.getByRole("slider", { name: "End", exact: true })).toHaveAttribute(
        "aria-valuenow",
        "80",
      );

      // Draw a wave by hand.
      await node("Oscillator").click();
      await page.getByRole("combobox", { name: "Wave", exact: true }).selectOption("drawn");
      const wave = await page.getByRole("img", { name: "Drawn wave" }).boundingBox();
      if (!wave) throw new Error("no wave");
      await drag([wave.x + 20, wave.y + 20], [wave.x + wave.width - 30, wave.y + wave.height - 20]);
      await page.getByRole("button", { name: "Variations", exact: true }).click();
      await expect(page.getByRole("button", { name: "Variation 8" })).toBeInViewport();
      await page.getByLabel("Select variation 2", { exact: true }).check();
      await page.getByLabel("Select variation 6", { exact: true }).check();
      await expect(page.getByRole("button", { name: "Save & export" })).toBeInViewport();
      expect(await main.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-graph-wave.png` });
    });

    test("right-clicking offers what can be done to the thing", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Music", exact: true }).click();
      const menu = page.getByRole("menu");
      const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
      const clips = page.getByRole("button", { name: /^Clip / });
      await expect(clips).toHaveCount(8);
      const inside = async () => {
        const box = await menu.boundingBox();
        if (!box) throw new Error("no menu");
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      };

      const clip = page.getByRole("button", { name: "Clip A on Drums" }).first();
      await clip.click({ button: "right" });
      await expect(menu).toHaveAccessibleName("Clip A");
      await expect(clip).toHaveAttribute("aria-pressed", "true");
      await expect(item("Edit pattern")).toBeFocused();
      await inside();
      await page.screenshot({ path: `test-results/shots/${width}-clip-menu.png` });
      await item("Duplicate").click();
      await expect(menu).toHaveCount(0);
      await expect(clips).toHaveCount(9);

      // The keyboard opens it too, and Escape gives the focus back.
      await clip.focus();
      await page.keyboard.press("Shift+F10");
      await expect(menu).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await expect(item("Play from here")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(clip).toBeFocused();
      await page.keyboard.press("ContextMenu");
      await item("Delete clip").click();
      await expect(clips).toHaveCount(8);

      // Near the bottom corner it still fits in the window.
      await page.getByTestId("ruler").click({ button: "right", position: { x: 200, y: 10 } });
      await expect(item("Move playhead here")).toBeVisible();
      await inside();
      await page.mouse.click(5, 5);
      await expect(menu).toHaveCount(0);

      const header = page.getByRole("group", { name: "Track Drums" });
      await header.click({ button: "right", position: { x: 6, y: 40 } });
      await expect(item("Move track up")).toBeDisabled();
      await item("Mute").click();
      await expect(page.getByRole("button", { name: "Mute Drums" })).toHaveAttribute("aria-pressed", "true");
      // A field being typed in keeps the system's own menu.
      await header.getByLabel("Track name").click({ button: "right" });
      await expect(menu).toHaveCount(0);
      await page.keyboard.press("Escape");

      // A library sound: renaming and deleting ask first.
      if (width < 1440) await page.getByRole("button", { name: "Library panel" }).click();
      const panel = page.getByRole("complementary", { name: "Library panel" });
      await panel.getByRole("button", { name: /^Door slam/ }).click({ button: "right" });
      await expect(item("Add to timeline")).toBeVisible();
      await page.screenshot({ path: `test-results/shots/${width}-sound-menu.png` });
      await item("Rename…").click();
      const rename = page.getByRole("dialog", { name: "Rename sound" });
      await expect(rename.getByLabel("Name")).toHaveValue("Door slam");
      await page.keyboard.press("Escape");
      await expect(rename).toHaveCount(0);
      await panel.getByRole("button", { name: /^Door slam/ }).click({ button: "right" });
      await item("Delete…").click();
      const remove = page.getByRole("dialog", { name: "Delete Door slam?" });
      await expect(remove).toContainText("2 clips on Drums");
      await remove.getByRole("button", { name: "Cancel" }).click();
      await expect(remove).toHaveCount(0);

      // A module, and the canvas behind it.
      await page.getByRole("button", { name: "Sounds", exact: true }).click();
      const canvas = page.getByTestId("canvas");
      const nodes = page.locator("[data-node]");
      await expect(page.locator("[data-wire]")).toHaveCount(9);
      const count = await nodes.count();
      await canvas.getByRole("button", { name: "Output", exact: true }).click({ button: "right" });
      await expect(item("Delete module")).toBeDisabled();
      await page.keyboard.press("Escape");
      const room = await canvas.boundingBox();
      if (!room) throw new Error("no canvas");
      await page.mouse.click(room.x + 30, room.y + room.height - 30, { button: "right" });
      await expect(menu).toHaveAccessibleName("Graph");
      await inside();
      await page.screenshot({ path: `test-results/shots/${width}-canvas-menu.png` });
      await item("Add Noise").click();
      await expect(nodes).toHaveCount(count + 1);
    });

    test("about shows the version and the third-party licences", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Project menu" }).click();
      await page.getByRole("menuitem", { name: "About AudioDerg" }).click();
      const about = page.getByRole("dialog", { name: "About AudioDerg" });
      await expect(about).toContainText("version 0.1.0");
      await page.screenshot({ path: `test-results/shots/${width}-about.png` });
      await about.getByText("Third-party software").click();
      await about.getByLabel("Search third-party software").fill("lucide");
      const list = about.getByRole("list", { name: "Third-party software" });
      await list.getByText("lucide-react").click();
      await expect(list).toContainText("ISC License");
      await expect(about.getByRole("button", { name: "Close" })).toBeInViewport();
      await page.screenshot({ path: `test-results/shots/${width}-about-licences.png` });
      await about.getByRole("button", { name: "Close" }).click();
      await expect(about).toHaveCount(0);
    });

    test("MCP clients are set up from Settings, by button or by hand", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      const list = page.getByRole("list", { name: "MCP clients" });
      await expect(list).toContainText("Not found on this computer");
      await list.getByRole("button", { name: "Add to Claude Code" }).click();
      await expect(list.getByRole("button", { name: "Remove from Claude Code" })).toBeVisible();
      await page.getByText("Set up by hand").click();
      await expect(page.getByLabel("MCP configuration")).toHaveValue(/"--mcp"/);
      await page.getByRole("button", { name: "Copy configuration" }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/shots/${width}-mcp.png` });
    });

    test("settings and the new project dialog", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.screenshot({ path: `test-results/shots/${width}-settings.png` });
      await page.keyboard.press("Control+n");
      await expect(page.getByRole("dialog", { name: "New project" })).toBeVisible();
      await page.screenshot({ path: `test-results/shots/${width}-dialog.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
  });
}
