import { describe, expect, it } from "vitest";
import { breed, controls, designSound, starters, type Trait } from "./design.ts";

describe("Synth sound design", () => {
  const [riser, sweep, drone] = starters;
  it("builds repeatable graphs with distinct pitch, filter and drone motion", () => {
    for (const design of starters) {
      const sound = designSound(design);
      expect(sound).toEqual(designSound({ ...design }));
      expect(sound.durationSecs).toBe(design.length);
      expect(sound.graph.wires.find((w) => w.port === "pitch")?.amount).toBe(design.rise);
      expect(sound.graph.wires.find((w) => w.port === "cutoff")?.amount).toBe(design.sweep);
      expect(sound.graph.nodes.filter((n) => n.module.type === "oscillator")).toHaveLength(
        design === drone ? 2 : 1,
      );
    }
  });
  it("crosses both parents without modifying either and allows breeding descendants", () => {
    const children = breed(riser, sweep, 42, 0);
    expect(children.map((d) => d.frequency)).toEqual([127, 144, 162, 179]);
    expect(children.map((d) => d.kind)).toEqual(["Riser", "Riser", "Sweep", "Sweep"]);
    expect(breed(children[0] ?? drone, drone, 9, 10)).toHaveLength(4);
    expect(riser.frequency).toBe(110);
    expect(sweep.frequency).toBe(196);
  });
  it("bounds mutations and repeats them from the same seed", () => {
    const children = breed(drone, sweep, 4294967295, 30);
    expect(children).toEqual(breed(drone, sweep, 4294967295, 30));
    expect(children).not.toEqual(breed(drone, sweep, 123, 30));
    for (const child of children) {
      expect(child.seed).toBeGreaterThanOrEqual(0);
      expect(child.seed).toBeLessThan(4294967296);
      for (const key of Object.keys(controls) as Trait[]) {
        expect(child[key]).toBeGreaterThanOrEqual(controls[key][1]);
        expect(child[key]).toBeLessThanOrEqual(controls[key][2]);
      }
    }
  });
});
