import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/design-system/tokens.css", "utf8");

function luminance(token: string): number {
  const hex = css.match(new RegExp(`--color-${token}: #([0-9a-f]{6});`))?.[1];
  if (!hex) throw new Error(`no colour token ${token}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("WCAG AA", () => {
  const surfaces = ["canvas", "bg", "panel", "elevated"];

  it.each(["text", "text-muted", "accent-sfx", "accent-music", "warning", "danger", "voice-2", "voice-5"])(
    "%s as text",
    (fg) => {
      for (const surface of surfaces) expect(contrast(fg, surface), surface).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("control outlines are visible against the surfaces inputs sit on", () => {
    for (const surface of ["bg", "panel", "canvas"]) {
      expect(contrast("control-border", surface), surface).toBeGreaterThanOrEqual(3);
    }
  });

  it("primary button label", () => expect(contrast("bg", "text")).toBeGreaterThanOrEqual(4.5));
});
