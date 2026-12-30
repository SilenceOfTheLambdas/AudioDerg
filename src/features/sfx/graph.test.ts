import { describe, expect, it } from "vitest";
import type { Graph } from "../../generated/Graph.ts";
import {
  addCurve,
  addModule,
  curveAt,
  duplicateNode,
  findNode,
  insertPoint,
  join,
  lengthen,
  likelyPort,
  MODULES,
  movePoint,
  nodeName,
  refusal,
  removeNode,
} from "./graph.ts";

/** Oscillator 1 → level 2 → output 4, with curve 3 on the level. */
const graph: Graph = {
  nodes: [
    { id: 1, x: 0, y: 0, module: MODULES.oscillator.fresh() },
    { id: 2, x: 208, y: 0, module: MODULES.level.fresh() },
    { id: 3, x: 208, y: 132, module: MODULES.curve.fresh() },
    { id: 4, x: 416, y: 0, module: MODULES.output.fresh() },
  ],
  wires: [
    { from: 1, to: 2, port: "in", amount: 1 },
    { from: 3, to: 2, port: "level", amount: 1 },
    { from: 2, to: 4, port: "in", amount: 1 },
  ],
};
const wires = (g: Graph) => g.wires.map((w) => `${w.from}>${w.to}.${w.port}`).sort();

describe("graph editing", () => {
  it("puts an effect after the selected module and makes room", () => {
    const { graph: next, id } = addModule(graph, MODULES.filter.fresh(), 1);
    expect(wires(next)).toEqual([`1>${id}.in`, "2>4.in", "3>2.level", `${id}>2.in`]);
    expect(findNode(next, id)).toMatchObject({ x: 208, y: 0 });
    expect(findNode(next, 2)?.x).toBe(416);
  });

  it("puts an effect before the output when nothing is selected", () => {
    const { graph: next, id } = addModule(graph, MODULES.room.fresh(), null);
    expect(wires(next)).toEqual(["1>2.in", `2>${id}.in`, "3>2.level", `${id}>4.in`]);
  });

  it("connects sources to the output and movement to the selected module", () => {
    const noise = addModule(graph, MODULES.noise.fresh(), 2);
    expect(wires(noise.graph)).toContain(`${noise.id}>4.in`);
    const lfo = addModule(graph, MODULES.lfo.fresh(), 1);
    expect(lfo.graph.wires.at(-1)).toEqual({ from: lfo.id, to: 1, port: "pitch", amount: 12 });
    // The level's volume already has a curve; there is no other port.
    const curve = addModule(graph, MODULES.curve.fresh(), 2);
    expect(wires(curve.graph)).toContain(`${curve.id}>2.level`);
  });

  it("closes the gap when a module is removed, and keeps the output", () => {
    expect(wires(removeNode(graph, 2))).toEqual(["1>4.in"]);
    expect(removeNode(graph, 4)).toBe(graph);
  });

  it("refuses loops, sound from curves and doubled wires", () => {
    const effects = addModule(graph, MODULES.filter.fresh(), 2);
    expect(refusal(effects.graph, effects.id, 2, "in")).toMatch(/into itself/);
    expect(refusal(graph, 3, 4, "in")).toMatch(/no sound/);
    expect(refusal(graph, 1, 2, "in")).toMatch(/already/);
    expect(refusal(graph, 4, 2, "in")).not.toBeNull();
    expect(join(graph, 3, 4, "in")).toBe(graph);
    expect(likelyPort(graph, 3, 1)).toBe("pitch");
    expect(likelyPort(graph, 3, 4)).toBeNull();
  });

  it("copies a module with its wires", () => {
    const copy = duplicateNode(graph, 1);
    expect(wires(copy.graph)).toContain(`${copy.id}>2.in`);
    expect(nodeName(copy.graph, 1)).toBe("Oscillator 1");
    expect(nodeName(copy.graph, copy.id)).toBe("Oscillator 2");
    expect(nodeName(graph, 1)).toBe("Oscillator");
  });

  it("adds a curve to a chosen port", () => {
    const { graph: next, id } = addCurve(graph, 1, "amount");
    expect(next.wires.at(-1)).toEqual({ from: id, to: 1, port: "amount", amount: 0.5 });
  });
});

describe("curve points", () => {
  it("keep their time when the sound gets longer", () => {
    const longer = findNode(lengthen(graph, 2), 3)?.module;
    expect(longer).toMatchObject({
      points: [
        [0, 1],
        [0.5, 0],
      ],
    });
  });

  const points: [number, number][] = [
    [0, 0],
    [0.5, 1],
    [1, 0],
  ];
  it("stay in order and in range", () => {
    expect(movePoint(points, 1, 1.4, 3, 0)[1]).toEqual([1, 1]);
    expect(movePoint(points, 1, -2, -3, 0)[1]).toEqual([0, 0]);
    expect(movePoint(points, 1, 0.4, -3, -1)[1]).toEqual([0.4, -1]);
    expect(insertPoint(points, 0.7, 0.2)).toMatchObject({ index: 2 });
  });
  it("are joined by straight lines", () => {
    expect(curveAt(points, 0.25)).toBeCloseTo(0.5);
    expect(curveAt(points, 1)).toBe(0);
    expect(curveAt([], 0.3)).toBe(0);
  });
});
