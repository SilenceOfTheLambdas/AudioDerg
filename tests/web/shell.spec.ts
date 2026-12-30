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
        sidebarCollapsed: false,
        inspectorCollapsed: false,
        reopenLastProject: true,
        projectFolder: "/home/dev/Documents/AudioDerg",
        audioDevice: "",
        bufferSize: 512,
        volume: 0.8,
      },
    };
    const preset = { durationSecs: 0.5, intensity: 60, texture: 40, randomness: 25 };
    const invoke = async (command: string, args?: { request: { variations: number } }) => {
      if (command === "list_presets") {
        return [{ id: "scifi.laser", name: "Laser", category: "scifi", ...preset }];
      }
      if (command === "generate") {
        const variation = { durationSecs: 0.5, peakDb: -6, limitedDb: 0 };
        const request = args?.request;
        return { id: 1, request, variations: Array(request?.variations).fill(variation) };
      }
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
        await expect(page.getByRole("button", { name: "Play" })).toBeInViewport();
        await page.screenshot({ path: `test-results/shots/${width}-${open ? "project" : "empty"}.png` });
      });
    }

    test("sound studio", async ({ page }) => {
      await mockBackend(page, true);
      await page.goto("/");
      await page.getByRole("button", { name: "Sound FX Studio" }).click();
      await page.getByRole("button", { name: "Generate" }).click();
      await expect(page.getByRole("button", { name: "Variation 8" })).toBeInViewport();
      const main = page.getByRole("main");
      expect(await main.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);
      await page.screenshot({ path: `test-results/shots/${width}-sfx.png` });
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
