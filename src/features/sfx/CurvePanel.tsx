import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import type { Graph } from "../../generated/Graph.ts";
import type { Port } from "../../generated/Port.ts";
import { useTransport } from "../../lib/transport.ts";
import { useSize } from "../../lib/useSize.ts";
import {
  addCurve,
  changeModule,
  curveFloor,
  depthOf,
  findNode,
  insertPoint,
  MAX_POINTS,
  motionPorts,
  movePoint,
  nodeName,
  type Of,
  outputOf,
  type Points,
  portName,
} from "./graph.ts";
import { gesture, useSfx } from "./store.ts";

/** Room above and below for the handles. */
const PAD = 14;
const COLORS: Partial<Record<Port, string>> = {
  level: "var(--color-voice-5)",
  pitch: "var(--color-voice-4)",
  cutoff: "var(--color-voice-2)",
};

/** What a curve does, from the first thing it is joined to. */
function purpose(graph: Graph, id: number) {
  const wire = graph.wires.find((w) => w.from === id);
  const target = wire && findNode(graph, wire.to);
  if (!wire || !target)
    return { label: `${nodeName(graph, id)} (not joined)`, color: "var(--color-voice-3)" };
  return {
    label: `${portName(target.module, wire.port)} · ${nodeName(graph, target.id)}`,
    color: COLORS[wire.port] ?? "var(--color-voice-3)",
    wire,
    target,
  };
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

type Box = { width: number; height: number };

function CurveLine(props: { graph: Graph; id: number; box: Box; secs: number; active: boolean }) {
  const { graph, id, box, secs, active } = props;
  const editGraph = useSfx((s) => s.editGraph);
  /** The point being worked on; its value is written next to it. */
  const [chosen, setChosen] = useState(-1);
  const drag = useRef<{ index: number; tag: string } | null>(null);
  const node = findNode(graph, id);
  if (node?.module.type !== "curve") return null;
  const { points } = node.module;
  const { color, label, wire, target } = purpose(graph, id);
  const floor = curveFloor(graph, id);
  const inner = box.height - 2 * PAD;
  const x = (t: number) => t * box.width;
  const y = (v: number) => PAD + (1 - (v - floor) / (1 - floor)) * inner;
  const path = points.map(([t, v], i) => `${i ? "L" : "M"}${x(t)} ${y(v)}`).join("");
  const first = points[0];
  const last = points.at(-1);
  // A curve holds its first and last value to the edges.
  const line = first && last ? `M0 ${y(first[1])}L${path.slice(1)}L${box.width} ${y(last[1])}` : "";
  if (!active) {
    return <path d={line} fill="none" stroke={color} strokeWidth="1.5" opacity="0.35" />;
  }
  const store = (next: Points, tag?: string) =>
    editGraph((g) => changeModule(g, id, { points: next }), { tag });
  const at = (event: PointerEvent<SVGElement>): [number, number] => {
    const area = (event.currentTarget.ownerSVGElement ?? event.currentTarget).getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (event.clientX - area.left) / box.width)),
      Math.min(1, Math.max(floor, 1 - ((event.clientY - area.top - PAD) / inner) * (1 - floor))),
    ];
  };
  const remove = (index: number) => {
    if (points.length > 2) store(points.toSpliced(index, 1));
    setChosen(-1);
  };
  const amount = (v: number) => {
    if (!wire || !target || wire.port === "level") return `${Math.round(v * 100)}%`;
    const { unit } = depthOf(target.module, wire.port);
    const moved = v * wire.amount;
    return `${moved > 0 ? "+" : ""}${Number(moved.toFixed(2))} ${unit}`.trim();
  };
  const shown = points[chosen];
  return (
    <g>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the points themselves take the keyboard */}
      <rect
        data-testid="curve-area"
        width={box.width}
        height={box.height}
        fill="transparent"
        className="cursor-crosshair touch-none"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          const [t, v] = at(event);
          const reach = (p: [number, number]) => Math.hypot(x(p[0]) - x(t), y(p[1]) - y(v));
          const near = points.findIndex((p) => reach(p) < 12 && reach(p) === Math.min(...points.map(reach)));
          const tag = gesture();
          if (near >= 0) {
            drag.current = { index: near, tag };
            setChosen(near);
          } else if (points.length < MAX_POINTS) {
            const added = insertPoint(points, t, v);
            store(added.points, tag);
            drag.current = { index: added.index, tag };
            setChosen(added.index);
          }
        }}
        onPointerMove={(event) => {
          const now = drag.current;
          if (now) store(movePoint(points, now.index, ...at(event), floor), now.tag);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onDoubleClick={() => chosen >= 0 && remove(chosen)}
      />
      <g className="pointer-events-none">
        <path d={`${line}V${y(0)}H0Z`} fill={color} opacity="0.1" />
        {floor < 0 && <path d={`M0 ${y(0)}H${box.width}`} stroke="var(--color-border)" strokeWidth="1" />}
        <path d={line} fill="none" stroke={color} strokeWidth="2.25" strokeLinejoin="round" />
        {points.map(([t, v], index) => (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: points are identified by position
            key={index}
            role="slider"
            tabIndex={0}
            aria-label={`${label}, point ${index + 1}`}
            aria-valuemin={floor * 100}
            aria-valuemax={100}
            aria-valuenow={Math.round(v * 100)}
            aria-valuetext={`${amount(v)} at ${(t * secs).toFixed(3)} s`}
            cx={x(t)}
            cy={y(v)}
            r={index === chosen ? 6 : 4.5}
            fill={index === chosen ? "var(--color-text)" : color}
            stroke="var(--color-canvas)"
            strokeWidth="2"
            onFocus={() => setChosen(index)}
            onKeyDown={(event: KeyboardEvent) => {
              const arrow = ARROWS[event.key];
              const by = event.shiftKey ? 0.05 : 0.01;
              if (arrow) {
                store(
                  movePoint(points, index, t + arrow[0] * by, v + arrow[1] * by, floor),
                  `point:${id}:${index}`,
                );
              } else if (event.key === "Delete" || event.key === "Backspace") remove(index);
              else return;
              event.preventDefault();
              event.stopPropagation();
            }}
          />
        ))}
        {shown && (
          <text
            x={Math.min(box.width - 6, Math.max(6, x(shown[0])))}
            y={y(shown[1]) < 34 ? y(shown[1]) + 22 : y(shown[1]) - 12}
            textAnchor={shown[0] > 0.85 ? "end" : shown[0] < 0.15 ? "start" : "middle"}
            className="fill-text text-[0.75rem]"
            stroke="var(--color-canvas)"
            strokeWidth="4"
            paintOrder="stroke"
          >
            {amount(shown[1])} at {(shown[0] * secs).toFixed(2)} s
          </text>
        )}
      </g>
    </g>
  );
}

type Edge = "start" | "end" | "fadeIn" | "fadeOut";

/** Trim and fade handles over the whole sound. */
function Cuts({ graph, box, secs }: { graph: Graph; box: Box; secs: number }) {
  const editGraph = useSfx((s) => s.editGraph);
  const drag = useRef("");
  const node = outputOf(graph);
  if (!node) return null;
  const set: Of<"output"> = node.module;
  const length = set.end - set.start;
  const seamless = set.blend > 0;
  const places: Record<Edge, number> = {
    start: set.start,
    end: set.end,
    fadeIn: set.start + set.fadeIn * length,
    fadeOut: set.end - set.fadeOut * length,
  };
  const x = (t: number) => t * box.width;
  const put = (edge: Edge, t: number, tag: string) => {
    const share = (v: number, most: number) => Number(Math.min(most, Math.max(0, v)).toFixed(4));
    const changes = {
      start: { start: share(t, set.end - 0.01) },
      end: { end: Math.max(set.start + 0.01, share(t, 1)) },
      fadeIn: { fadeIn: share((t - set.start) / length, 1 - set.fadeOut) },
      fadeOut: { fadeOut: share((set.end - t) / length, 1 - set.fadeIn) },
    }[edge];
    editGraph((g) => changeModule(g, node.id, changes), { tag });
  };
  const handles: [Edge, string][] = [
    ["start", "Start"],
    ["end", "End"],
    ...(seamless
      ? []
      : ([
          ["fadeIn", "Fade in"],
          ["fadeOut", "Fade out"],
        ] as [Edge, string][])),
  ];
  const low = box.height - PAD;
  return (
    <g>
      <rect width={x(set.start)} height={box.height} fill="var(--color-canvas)" opacity="0.75" />
      <rect
        x={x(set.end)}
        width={box.width - x(set.end)}
        height={box.height}
        fill="var(--color-canvas)"
        opacity="0.75"
      />
      {!seamless && (
        <path
          d={`M${x(set.start)} ${low}L${x(places.fadeIn)} ${PAD}H${x(places.fadeOut)}L${x(set.end)} ${low}`}
          fill="none"
          stroke="var(--color-text)"
          strokeWidth="2"
        />
      )}
      {handles.map(([edge, name]) => {
        const fade = edge.startsWith("fade");
        const at = x(places[edge]);
        return (
          <g
            key={edge}
            role="slider"
            tabIndex={0}
            aria-label={name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(places[edge] * 100)}
            aria-valuetext={`${(places[edge] * secs).toFixed(3)} s`}
            className="cursor-ew-resize touch-none"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = gesture();
            }}
            onPointerMove={(event) => {
              const area = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
              if (drag.current && area) put(edge, (event.clientX - area.left) / box.width, drag.current);
            }}
            onPointerUp={() => {
              drag.current = "";
            }}
            onKeyDown={(event) => {
              const arrow = ARROWS[event.key];
              if (!arrow?.[0]) return;
              put(edge, places[edge] + arrow[0] * (event.shiftKey ? 0.05 : 0.005), `cut:${edge}`);
              event.preventDefault();
            }}
          >
            {!fade && <path d={`M${at} 0V${box.height}`} stroke="var(--color-text)" strokeWidth="2" />}
            <rect
              x={at - 7}
              y={fade ? 3 : box.height - 20}
              width="14"
              height={fade ? 14 : 20}
              rx={fade ? 7 : 4}
              fill="var(--color-text)"
              stroke="var(--color-canvas)"
              strokeWidth="2"
            />
            <title>{name}</title>
          </g>
        );
      })}
    </g>
  );
}

/** The sound with its curves on top: the part of the graph that is drawn in time. */
export function CurvePanel() {
  const { sound, picked, pick, editGraph, generation, selected } = useSfx();
  const area = useRef<HTMLDivElement>(null);
  const box = useSize(area);
  /** What was shown last, for when something else is selected in the graph. */
  const [shown, setShown] = useState<number | null>(null);
  const graph = sound?.graph;
  const output = graph && outputOf(graph);
  const playhead = useTransport((s) =>
    generation && s.loaded === `variation:${generation.id}:${selected}` && s.state.status !== "stopped"
      ? s.state.positionSecs
      : null,
  );
  if (!sound || !graph || !output) return null;
  const curves = graph.nodes.filter((n) => n.module.type === "curve");
  const wanted = picked && "node" in picked ? picked.node : null;
  const drawn = (id: number | null) => id === output.id || curves.some((c) => c.id === id);
  const volume = curves.find((c) => graph.wires.some((w) => w.from === c.id && w.port === "level"));
  const active = drawn(wanted) ? wanted : drawn(shown) ? shown : (volume ?? curves[0] ?? output).id;
  const show = (id: number) => {
    setShown(id);
    pick({ node: id });
  };
  const free = graph.nodes.flatMap((n) =>
    motionPorts(n.module)
      .filter((port) => {
        const moving = graph.wires.filter((w) => w.to === n.id && w.port === port);
        return !moving.some((w) => findNode(graph, w.from)?.module.type === "curve");
      })
      .map((port) => ({ id: n.id, port, label: `${portName(n.module, port)} · ${nodeName(graph, n.id)}` })),
  );
  const cuts = output.module;
  const { start, end, reverse } = cuts;
  const place = playhead === null ? null : playhead / sound.durationSecs;
  const at = place === null ? null : reverse ? end - place : start + place;
  const chip =
    "flex h-7 items-center gap-1.5 rounded-full px-3 text-text-muted hover:text-text aria-pressed:bg-elevated aria-pressed:text-text";
  const change = (changes: Partial<Of<"output">>) => editGraph((g) => changeModule(g, output.id, changes));
  return (
    <section aria-label="Curves" className="flex shrink-0 flex-col gap-2">
      <div className="flex items-center gap-1">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          <button
            type="button"
            className={`${chip} shrink-0`}
            aria-pressed={active === output.id}
            onClick={() => show(output.id)}
          >
            <span className="size-2 rounded-full bg-text" /> Trim and fades
          </button>
          {curves.map((c) => {
            const { label, color } = purpose(graph, c.id);
            return (
              <button
                key={c.id}
                type="button"
                className={`${chip} shrink-0`}
                aria-pressed={active === c.id}
                onClick={() => show(c.id)}
              >
                <span className="size-2 rounded-full" style={{ background: color }} /> {label}
              </button>
            );
          })}
        </div>
        <select
          aria-label="Add a curve"
          className="control w-34 shrink-0"
          value=""
          disabled={free.length === 0}
          onChange={(event) => {
            const choice = free[Number(event.target.value)];
            if (!choice) return;
            let made = 0;
            editGraph((g) => {
              const added = addCurve(g, choice.id, choice.port);
              made = added.id;
              return added.graph;
            });
            show(made);
          }}
        >
          <option value="">Add a curve…</option>
          {free.map((choice, i) => (
            <option key={`${choice.id}-${choice.port}`} value={i}>
              {choice.label}
            </option>
          ))}
        </select>
        <Button
          aria-pressed={cuts.reverse}
          title="Play the finished sound backwards"
          onClick={() => change({ reverse: !cuts.reverse })}
        >
          Reverse
        </Button>
        <Button
          aria-pressed={cuts.blend > 0}
          title="Blend the end into the start, so the sound loops without a seam"
          onClick={() => change({ blend: cuts.blend > 0 ? 0 : 0.25 })}
        >
          Seamless loop
        </Button>
      </div>
      <div className="h-[clamp(7rem,19vh,14rem)] overflow-hidden rounded-2xl bg-canvas px-2.5">
        <div ref={area} className="relative h-full">
          {generation?.request.graph && (
            <Waveform
              target={{ kind: "draft", generation: generation.id, index: selected }}
              label="Waveform of the sound"
              color="#3b4a52"
              className="absolute inset-0 size-full"
            />
          )}
          {box.width > 0 && (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a drawing
            <svg
              width={box.width}
              height={box.height}
              className="absolute inset-0 overflow-visible"
              role="group"
              aria-label="Curve points"
            >
              {curves
                .filter((c) => c.id !== active)
                .map((c) => (
                  <CurveLine
                    key={c.id}
                    graph={graph}
                    id={c.id}
                    box={box}
                    secs={sound.durationSecs}
                    active={false}
                  />
                ))}
              {active === output.id ? (
                <Cuts graph={graph} box={box} secs={sound.durationSecs} />
              ) : (
                active !== null && (
                  <CurveLine
                    key={active}
                    graph={graph}
                    id={active}
                    box={box}
                    secs={sound.durationSecs}
                    active
                  />
                )
              )}
              {at !== null && at >= 0 && at <= 1 && (
                <path d={`M${at * box.width} 0V${box.height}`} stroke="var(--color-text)" strokeWidth="1" />
              )}
            </svg>
          )}
        </div>
      </div>
    </section>
  );
}
