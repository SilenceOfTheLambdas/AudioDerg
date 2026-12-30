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
      project: open ? project : null,
      recents: [
        { name: project.name, path: project.path, missing: false },
        { name: "Old Jam Game", path: "/media/usb/Old Jam Game.adproj", missing: true },
      ],
      settings: {
        uiScale: 1,
        inspectorCollapsed: false,
        reopenLastProject: true,
        projectFolder: "/home/dev/Documents/AudioDerg",
        audioDevice: "",
        bufferSize: 512,
        volume: 0.8,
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
    let stored: unknown = song;
    const invoke = async (command: string, args?: { request: { variations: number }; song?: unknown }) => {
      if (command === "song") return structuredClone(stored);
      if (command === "save_song") {
        stored = args?.song;
        return stored;
      }
      if (command === "song_info") return { frames: bar * 4, peakDb: -3.2, levels: [0.5] };
      if (command === "instruments") return [{ name: "Bass", patch }];
      if (command === "preset_layers") {
        return [
          {
            source: "saw",
            gain: 0.5,
            pan: 0,
            freq: 880,
            delay: 0,
            length: 1,
            env: [0, 0.2, 0.5, 0.3],
            pitch: [
              [0, 12],
              [1, -12],
            ],
            lfo: null,
            filter: { kind: "low", cutoff: 4000, q: 0.7, sweep: [] },
            drive: null,
            repeat: 0,
          },
        ];
      }
      if (command === "list_presets") {
        return [{ id: "scifi.laser", name: "Laser", category: "scifi", ...preset }];
      }
      if (command === "generate") {
        const variation = { durationSecs: 0.5, peakDb: -6, limitedDb: 0 };
        const request = args?.request;
        return { id: 1, request, variations: Array(request?.variations).fill(variation) };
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

    test("sound studio", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Sound FX Studio" }).click();
      await page.getByRole("button", { name: "Generate" }).click();
      await expect(page.getByRole("button", { name: "Variation 8" })).toBeInViewport();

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
      await page.getByRole("button", { name: "Asset Library" }).click();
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
      await page.getByRole("button", { name: "Music Studio" }).click();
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
      // The note grid stays put while drums are being entered.
      await expect(page.getByRole("group", { name: "Bass notes" })).toBeVisible();
      await page.getByRole("button", { name: "Bass", exact: true }).last().click();
      await page.getByRole("button", { name: "G3 step 3", exact: true }).click();
      await expect(page.getByRole("button", { name: "G3 step 3", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(
        page.getByRole("complementary", { name: "Inspector" }).getByText("Cutoff", { exact: true }),
      ).toBeVisible();
      expect(await overflow()).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-pattern.png` });

      await page.getByRole("button", { name: "Generate loop" }).click();
      await expect(page.getByRole("dialog", { name: "Generate loop" })).toBeVisible();
      await page.screenshot({ path: `test-results/shots/${width}-compose.png` });
    });

    test("nothing spills out at the largest interface scale", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "24px";
      });
      for (const name of ["Sound FX Studio", "Music Studio", "Asset Library"]) {
        await page.getByRole("button", { name }).click();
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

    test("layer editor", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Sound FX Studio" }).click();
      await page.getByRole("button", { name: "Generate" }).click();
      await page.getByRole("button", { name: /Advanced/ }).click();
      await expect(page.getByRole("group", { name: "Layer 1" })).toBeVisible();
      const main = page.getByRole("main");
      expect(await main.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-layers.png` });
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
