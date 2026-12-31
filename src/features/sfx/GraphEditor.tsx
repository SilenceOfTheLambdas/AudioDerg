import { Maximize, Minus, Plus } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { openMenu } from "../../design-system/ContextMenu.tsx";
import type { Graph } from "../../generated/Graph.ts";
import type { Node } from "../../generated/Node.ts";
import type { Port } from "../../generated/Port.ts";
import type { Scope } from "../../generated/Scope.ts";
import type { Wire } from "../../generated/Wire.ts";
import { useStore } from "../../lib/store.ts";
import { useSize } from "../../lib/useSize.ts";
import { useLibrary } from "../library/store.ts";
import {
  addModule,
  duplicateNode,
  findNode,
  HEIGHT,
  isMotion,
  join,
  type Kind,
  likelyPort,
  MAX_NODES,
  MODULES,
  motionPorts,
  moveNode,
  nodeName,
  portName,
  refusal,
  WIDTH,
  wireKey,
} from "./graph.ts";
import { Sketch } from "./Sketch.tsx";
import { gesture, useSfx } from "./store.ts";

const GRID = 4;
type Point = { x: number; y: number };
type View = Point & { zoom: number };

/** Where a module's sound or movement comes out. */
const outAt = (node: Node): Point =>
  isMotion(node.module) ? { x: node.x + WIDTH / 2, y: node.y } : { x: node.x + WIDTH, y: node.y + 50 };

/** Sound enters at the side, movement from below. */
function portAt(node: Node, port: Port): Point {
  if (port === "in") return { x: node.x, y: node.y + 50 };
  const ports = motionPorts(node.module);
  return { x: node.x + (WIDTH * (ports.indexOf(port) + 1)) / (ports.length + 1), y: node.y + HEIGHT };
}

function route(from: Point, up: boolean, to: Point, below: boolean) {
  const reach = Math.min(120, Math.max(24, Math.hypot(to.x - from.x, to.y - from.y) * 0.4));
  const a = up ? `${from.x} ${from.y - reach}` : `${from.x + reach} ${from.y}`;
  const b = below ? `${to.x} ${to.y + reach}` : `${to.x - reach} ${to.y}`;
  return `M${from.x} ${from.y}C${a} ${b} ${to.x} ${to.y}`;
}

const hertz = (f: number) =>
  f >= 1000 ? `${Number((f / 1000).toFixed(1))} kHz` : `${Number(f.toFixed(f < 10 ? 1 : 0))} Hz`;

/** The one value worth seeing without selecting the module. */
function summary({ module }: Node): string {
  if ("freq" in module) return hertz(module.freq);
  if (module.type === "filter") return hertz(module.cutoff);
  if (module.type === "lfo") return hertz(module.rate);
  if (module.type === "echo") return `${Math.round(module.time * 1000)} ms`;
  if (module.type === "drive") return `×${Number(module.amount.toFixed(1))}`;
  if (module.type === "noise") return module.colour;
  if (module.type === "level" || module.type === "output") return `${Math.round(module.gain * 100)}%`;
  if (module.type === "room" || module.type === "chorus") return `${Math.round(module.mix * 100)}%`;
  return "";
}

function WireLine(props: { graph: Graph; wire: Wire; picked: boolean; onPick: () => void }) {
  const { graph, wire } = props;
  const from = findNode(graph, wire.from);
  const to = findNode(graph, wire.to);
  if (!from || !to) return null;
  const d = route(outAt(from), isMotion(from.module), portAt(to, wire.port), wire.port !== "in");
  return (
    <g>
      <path
        d={d}
        stroke={props.picked ? "var(--color-text)" : MODULES[from.module.type].color}
        strokeWidth={props.picked ? 3 : 2}
        strokeDasharray={wire.port === "in" ? undefined : "2 6"}
        strokeLinecap="round"
      />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Delete removes the picked wire */}
      <path
        d={d}
        data-wire={wireKey(wire)}
        stroke="transparent"
        strokeWidth="14"
        className="pointer-events-auto cursor-pointer"
        onPointerDown={(event) => {
          event.stopPropagation();
          props.onPick();
        }}
        onContextMenu={(event) => {
          props.onPick();
          openMenu(event, "Wire", [
            { label: "Delete wire", keys: "Del", run: () => useSfx.getState().removePicked() },
          ]);
        }}
      />
    </g>
  );
}

const DOT =
  "absolute z-10 size-6 -translate-1/2 rounded-full before:absolute before:inset-[6px] before:rounded-full before:border-2 before:border-canvas before:bg-(--dot) hover:before:inset-[3px]";

/** What right-clicking a module offers. */
function moduleMenu(graph: Graph, node: Node) {
  const { editGraph, pick, removePicked } = useSfx.getState();
  const output = node.module.type === "output";
  const wired = graph.wires.some((w) => w.from === node.id || w.to === node.id);
  return [
    {
      label: "Duplicate module",
      disabled: output || graph.nodes.length >= MAX_NODES,
      detail: "A copy with the same settings and wires.",
      run: () => {
        let made = node.id;
        editGraph((g) => {
          const added = duplicateNode(g, node.id);
          made = added.id;
          return added.graph;
        });
        pick({ node: made });
      },
    },
    {
      label: "Disconnect wires",
      disabled: !wired,
      run: () =>
        editGraph((g) => ({ ...g, wires: g.wires.filter((w) => w.from !== node.id && w.to !== node.id) })),
    },
    "separator" as const,
    {
      label: "Delete module",
      keys: "Del",
      disabled: output,
      detail: output ? "Every sound needs its output." : undefined,
      run: removePicked,
    },
  ];
}

function NodeCard(props: {
  graph: Graph;
  node: Node;
  scope: Scope | undefined;
  picked: boolean;
  /** Seen from afar: a bigger name and no small print. */
  far: number | null;
  /** Lit while a wire that fits is being dragged. */
  open: (port: Port) => boolean;
  onGrab: (event: PointerEvent) => void;
  onWire: (event: PointerEvent) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onPick: () => void;
}) {
  const { graph, node, picked } = props;
  const { module } = node;
  const spec = MODULES[module.type];
  const name = nodeName(graph, node.id);
  const used = (port: Port) => graph.wires.some((w) => w.to === node.id && w.port === port);
  const at = ({ x, y }: Point) => ({ left: x - node.x, top: y - node.y });
  const dot = (port: Port) =>
    props.open(port)
      ? "var(--color-text)"
      : used(port)
        ? port === "in"
          ? "var(--color-voice-1)"
          : "var(--color-voice-3)"
        : "var(--color-control-border)";
  const moved = motionPorts(module);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: right-click only; the keyboard reaches it from what is inside
    <div
      className="absolute"
      data-node={node.id}
      onContextMenu={(event) => {
        props.onPick();
        openMenu(event, name, moduleMenu(graph, node));
      }}
      style={{ left: node.x, top: node.y, width: WIDTH, height: HEIGHT }}
    >
      <button
        type="button"
        aria-label={name}
        aria-pressed={picked}
        onPointerDown={props.onGrab}
        onClick={props.onPick}
        onKeyDown={props.onKeyDown}
        className="flex size-full cursor-grab touch-none flex-col rounded-[14px] bg-panel px-3 pt-2 text-left text-[12px] outline-offset-0 hover:bg-[#1f2025] active:cursor-grabbing aria-pressed:bg-elevated aria-pressed:outline-2 aria-pressed:outline-(--own)"
        style={{ "--own": spec.color } as React.CSSProperties}
      >
        <span className="flex w-full items-baseline justify-between gap-1 whitespace-nowrap">
          <span className="truncate font-semibold" style={props.far ? { fontSize: props.far } : undefined}>
            {name}
          </span>
          {!props.far && <span className="text-[11px] text-text-muted">{summary(node)}</span>}
        </span>
        <span className={props.far ? "block" : "mt-1.5 block"}>
          <Sketch module={module} levels={props.scope?.levels} />
        </span>
      </button>
      {MODULES[module.type].ports.includes("in") && (
        <span
          data-port="in"
          title="Sound in"
          className={DOT}
          style={{ ...at(portAt(node, "in")), "--dot": dot("in") } as React.CSSProperties}
        />
      )}
      {moved.map((port) => (
        <span key={port}>
          {!props.far && (
            <span
              className="pointer-events-none absolute -translate-x-1/2 text-[10px] text-text-muted"
              style={{ left: at(portAt(node, port)).left, top: HEIGHT - 21 }}
            >
              {portName(module, port)}
            </span>
          )}
          <span
            data-port={port}
            title={`${portName(module, port)}: join a curve, an LFO or a sound`}
            className={DOT}
            style={{ ...at(portAt(node, port)), "--dot": dot(port) } as React.CSSProperties}
          />
        </span>
      ))}
      {module.type !== "output" && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Drag a wire from ${name}`}
          title="Drag to another module to connect"
          onPointerDown={props.onWire}
          className={`${DOT} cursor-crosshair touch-none`}
          style={{ ...at(outAt(node)), "--dot": spec.color } as React.CSSProperties}
        />
      )}
    </div>
  );
}

const GROUPS: Kind[][] = [
  ["oscillator", "noise", "sample"],
  ["filter", "drive", "ring", "comb"],
  ["chorus", "echo", "room"],
  ["level"],
  ["curve", "lfo"],
];

/**
 * Add a module of `kind`: wired after the selected one, or at `at` on the
 * canvas, going into the sound there as if none were selected.
 */
function addKind(kind: Kind, at?: Point) {
  const { picked, editGraph, pick } = useSfx.getState();
  const sample = useLibrary.getState().library.assets.find((a) => !a.missing);
  let made = 0;
  editGraph((graph) => {
    const module = MODULES[kind].fresh();
    if (module.type === "sample" && sample) module.assetId = sample.id;
    const selected = !at && picked && "node" in picked ? picked.node : null;
    const added = addModule(graph, module, selected);
    made = added.id;
    return at ? moveNode(added.graph, added.id, at.x, at.y) : added.graph;
  });
  pick({ node: made });
}

function AddBar() {
  const { sound } = useSfx();
  const usable = useLibrary((s) => s.library.assets.some((a) => !a.missing));
  const full = (sound?.graph.nodes.length ?? 0) >= MAX_NODES;
  return (
    <div role="toolbar" aria-label="Add a module" className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {GROUPS.map((group) => (
        <div key={group[0]} className="flex rounded-full bg-panel p-0.5">
          {group.map((kind) => {
            const missing = kind === "sample" && !usable;
            return (
              <button
                key={kind}
                type="button"
                disabled={full || missing}
                title={
                  missing ? "Needs a sound in the library" : full ? "This graph is full" : "Add to the graph"
                }
                onClick={() => addKind(kind)}
                className="flex h-7 items-center gap-1.5 rounded-full px-2 text-text-muted hover:enabled:bg-elevated hover:enabled:text-text disabled:opacity-40"
              >
                <span className="size-2 rounded-full" style={{ background: MODULES[kind].color }} />
                {MODULES[kind].name}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

type Drag =
  | { kind: "pan"; from: Point; view: View; moved: boolean }
  /** `to` is where it has been dragged, stored only when it is dropped. */
  | { kind: "node"; id: number; from: Point; at: Point; to?: Point; tag: string }
  | { kind: "wire"; id: number };

const STEPS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

export function GraphEditor() {
  const { sound, picked, pick, editGraph, fit, generation, selected } = useSfx();
  const scale = useStore((s) => s.app?.settings.uiScale ?? 1);
  const surface = useRef<HTMLDivElement>(null);
  const size = useSize(surface);
  const [view, setView] = useState<View>({ x: 40, y: 40, zoom: 1 });
  /** Set once the user has chosen their own view. */
  const own = useRef(false);
  const drag = useRef<Drag | null>(null);
  /** Where the module being dragged is, until it is dropped. */
  const [moving, setMoving] = useState<{ id: number; x: number; y: number } | null>(null);
  /** The loose end of a wire being dragged. */
  const [loose, setLoose] = useState<{ from: number; to: Point } | null>(null);
  const graph = sound && moving ? moveNode(sound.graph, moving.id, moving.x, moving.y) : sound?.graph;

  const showAll = useCallback(() => {
    const nodes = useSfx.getState().sound?.graph.nodes ?? [];
    if (nodes.length === 0 || size.width === 0) return;
    const left = Math.min(...nodes.map((n) => n.x));
    const top = Math.min(...nodes.map((n) => n.y));
    const width = Math.max(...nodes.map((n) => n.x)) + WIDTH - left;
    const height = Math.max(...nodes.map((n) => n.y)) + HEIGHT - top;
    const room = Math.min((size.width - 48) / width, (size.height - 40) / height);
    const zoom = Math.max(0.35, Math.min(1.15 * scale, room));
    setView({
      zoom,
      // Too big to fit: start from its beginning.
      x: Math.max(24, (size.width - width * zoom) / 2) - left * zoom,
      y: Math.max(20, (size.height - height * zoom) / 2) - top * zoom,
    });
    own.current = false;
  }, [size.width, size.height, scale]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new graph asks for a new view through `fit`
  useEffect(showAll, [fit]);
  useEffect(() => {
    if (!own.current) showAll();
  }, [showAll]);

  // A module that lands out of sight is brought into view.
  const newest = Math.max(0, ...(graph?.nodes.map((n) => n.id) ?? []));
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when a module is added
  useEffect(() => {
    const node = graph && findNode(graph, newest);
    if (!node) return;
    const left = node.x * view.zoom + view.x;
    const top = node.y * view.zoom + view.y;
    const right = left + WIDTH * view.zoom;
    const bottom = top + HEIGHT * view.zoom;
    if (left < 0 || top < 0 || right > size.width || bottom > size.height) showAll();
  }, [newest]);

  const zoomAt = useCallback((factor: number, at: Point) => {
    own.current = true;
    setView((v) => {
      const zoom = Math.min(3, Math.max(0.25, v.zoom * factor));
      const by = zoom / v.zoom;
      return { zoom, x: at.x - (at.x - v.x) * by, y: at.y - (at.y - v.y) * by };
    });
  }, []);

  /** Let go of whatever is held, changing nothing. */
  const abandon = useCallback(() => {
    drag.current = null;
    setLoose(null);
    setMoving(null);
  }, []);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !drag.current) return;
      event.stopPropagation();
      abandon();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [abandon]);

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const lines = event.deltaMode === 1 ? 24 : 1;
      if (event.shiftKey || (event.deltaX !== 0 && !event.ctrlKey)) {
        own.current = true;
        const [dx, dy] = event.deltaX === 0 ? [event.deltaY, 0] : [event.deltaX, event.deltaY];
        setView((v) => ({ ...v, x: v.x - dx * lines, y: v.y - dy * lines }));
      } else {
        const at = { x: event.clientX - box.left, y: event.clientY - box.top };
        zoomAt(Math.exp(-event.deltaY * lines * 0.0015), at);
      }
    };
    // React's own wheel listener cannot stop the page from scrolling.
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  if (!sound || !graph) return null;
  const scopes = generation?.variations[selected]?.scopes ?? [];
  const pickedNode = picked && "node" in picked ? picked.node : null;
  const pickedWire = picked && "wire" in picked ? picked.wire : null;

  const world = (event: PointerEvent): Point => {
    const box = surface.current?.getBoundingClientRect();
    return {
      x: (event.clientX - (box?.left ?? 0) - view.x) / view.zoom,
      y: (event.clientY - (box?.top ?? 0) - view.y) / view.zoom,
    };
  };
  const hold = (event: PointerEvent, next: Drag) => {
    event.stopPropagation();
    // The right button opens a menu; it drags nothing.
    if (event.button === 2) return;
    surface.current?.setPointerCapture(event.pointerId);
    drag.current = next;
  };

  const move = (event: PointerEvent) => {
    const now = drag.current;
    if (!now) return;
    if (now.kind === "pan") {
      const x = event.clientX - now.from.x;
      const y = event.clientY - now.from.y;
      if (!now.moved && Math.hypot(x, y) < 4) return;
      now.moved = true;
      own.current = true;
      setView({ ...now.view, x: now.view.x + x, y: now.view.y + y });
    } else if (now.kind === "node") {
      const at = world(event);
      const snap = (v: number) => Math.round(v / GRID) * GRID;
      const x = snap(now.at.x + at.x - now.from.x);
      const y = snap(now.at.y + at.y - now.from.y);
      own.current = true;
      now.to = { x, y };
      setMoving({ id: now.id, x, y });
    } else {
      setLoose({ from: now.id, to: world(event) });
    }
  };

  const release = (event: PointerEvent) => {
    const now = drag.current;
    drag.current = null;
    setLoose(null);
    setMoving(null);
    if (now?.kind === "pan" && !now.moved) pick(null);
    if (now?.kind === "node" && now.to) {
      const { x, y } = now.to;
      const node = findNode(sound.graph, now.id);
      if (node && (node.x !== x || node.y !== y)) {
        editGraph((g) => moveNode(g, now.id, x, y), { tag: now.tag, silent: true });
      }
    }
    if (now?.kind !== "wire") return;
    // The pointer is captured, so look for what is under it.
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const to = Number(under?.closest("[data-node]")?.getAttribute("data-node"));
    if (!to || to === now.id) return;
    const exact = under?.closest("[data-port]")?.getAttribute("data-port") as Port | null | undefined;
    const port = exact ?? likelyPort(graph, now.id, to);
    const ports = MODULES[findNode(graph, to)?.module.type ?? "output"].ports;
    const problem = refusal(graph, now.id, to, port ?? ports[0] ?? "in");
    if (problem || !port) return useStore.setState({ notice: problem });
    editGraph((g) => join(g, now.id, to, port));
    pick(port === "in" ? { node: to } : { wire: `${now.id}-${to}-${port}` });
  };

  const looseFrom = loose && findNode(graph, loose.from);
  const middle = { x: size.width / 2, y: size.height / 2 };

  return (
    <section aria-label="Sound graph" className="flex min-h-0 flex-1 flex-col gap-2">
      <AddBar />
      <div className="relative min-h-40 flex-1">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the module bar adds with the keyboard */}
        <div
          ref={surface}
          data-testid="canvas"
          className="dots absolute inset-0 cursor-default touch-none overflow-hidden rounded-2xl"
          onPointerDown={(event) => {
            hold(event, { kind: "pan", from: { x: event.clientX, y: event.clientY }, view, moved: false });
          }}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={abandon}
          onContextMenu={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const snap = (v: number) => Math.round(v / GRID) * GRID;
            const at = {
              x: snap((event.clientX - box.left - view.x) / view.zoom),
              y: snap((event.clientY - box.top - view.y) / view.zoom),
            };
            const full = graph.nodes.length >= MAX_NODES;
            const sample = useLibrary.getState().library.assets.some((a) => !a.missing);
            openMenu(event, "Graph", [
              { label: "Show all", run: showAll },
              ...GROUPS.flatMap((group) => [
                "separator" as const,
                ...group.map((kind) => ({
                  label: `Add ${MODULES[kind].name}`,
                  disabled: full || (kind === "sample" && !sample),
                  run: () => addKind(kind, at),
                })),
              ]),
            ]);
          }}
        >
          <div
            className="absolute top-0 left-0 origin-top-left"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
          >
            <svg
              width="1"
              height="1"
              aria-hidden
              className="pointer-events-none absolute overflow-visible fill-none"
            >
              {graph.wires.map((wire) => (
                <WireLine
                  key={wireKey(wire)}
                  graph={graph}
                  wire={wire}
                  picked={wireKey(wire) === pickedWire}
                  onPick={() => pick({ wire: wireKey(wire) })}
                />
              ))}
              {loose && looseFrom && (
                <path
                  d={route(outAt(looseFrom), isMotion(looseFrom.module), loose.to, false)}
                  stroke={MODULES[looseFrom.module.type].color}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray={isMotion(looseFrom.module) ? "2 6" : undefined}
                />
              )}
            </svg>
            {graph.nodes.map((node) => (
              <NodeCard
                key={node.id}
                graph={graph}
                node={node}
                scope={scopes.find((s) => s.node === node.id)}
                picked={pickedNode === node.id}
                far={view.zoom < 0.75 * scale ? Math.min(21, (9.5 * scale) / view.zoom) : null}
                open={(port) => loose !== null && refusal(graph, loose.from, node.id, port) === null}
                onPick={() => pick({ node: node.id })}
                onGrab={(event) => {
                  pick({ node: node.id });
                  const at = { x: node.x, y: node.y };
                  hold(event, { kind: "node", id: node.id, from: world(event), at, tag: gesture() });
                }}
                onWire={(event) => {
                  if (event.button === 2) return;
                  hold(event, { kind: "wire", id: node.id });
                  setLoose({ from: node.id, to: world(event) });
                }}
                onKeyDown={(event) => {
                  const step = STEPS[event.key];
                  if (!step) return;
                  const by = event.shiftKey ? 40 : 8;
                  const [x, y] = [node.x + step.x * by, node.y + step.y * by];
                  editGraph((g) => moveNode(g, node.id, x, y), { tag: `nudge:${node.id}`, silent: true });
                  event.preventDefault();
                }}
              />
            ))}
          </div>
        </div>
        <div className="absolute right-2 bottom-2 flex rounded-full bg-panel">
          <Button variant="ghost" aria-label="Zoom out" onClick={() => zoomAt(0.8, middle)}>
            <Minus size={14} />
          </Button>
          <Button variant="ghost" aria-label="Zoom in" onClick={() => zoomAt(1.25, middle)}>
            <Plus size={14} />
          </Button>
          <Button variant="ghost" aria-label="Show all" title="Show the whole graph" onClick={showAll}>
            <Maximize size={14} />
          </Button>
        </div>
      </div>
    </section>
  );
}
