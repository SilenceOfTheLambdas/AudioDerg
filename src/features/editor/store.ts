import { create } from "zustand";
import type { Asset } from "../../generated/Asset.ts";
import type { EditOp } from "../../generated/EditOp.ts";
import { ipc } from "../../lib/ipc.ts";
import { enqueueWrite, projectSession } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { useLibrary } from "../library/store.ts";

export type Range = { start: number; end: number };
type Snapshot = { edits: EditOp[]; loop: [number, number] | null };

export const loopOf = (asset: Asset): [number, number] | null =>
  asset.loopStart !== null && asset.loopEnd !== null ? [asset.loopStart, asset.loopEnd] : null;

/** Where the loop points end up once an operation has been applied. */
export function movedLoop(loop: [number, number] | null, op: EditOp, frames: number) {
  if (!loop) return null;
  let [start, end] = loop;
  if (op.op === "trim") {
    const length = Math.min(op.end, frames) - op.start;
    start = Math.max(0, Math.min(length, start - op.start));
    end = Math.max(0, Math.min(length, end - op.start));
  } else if (op.op === "reverse") {
    [start, end] = [frames - end, frames - start];
  }
  return start < end ? ([start, end] as [number, number]) : null;
}

type Editor = {
  assetId: string | null;
  cursor: number;
  selection: Range | null;
  /** Frames on screen; null shows everything. */
  view: Range | null;
  past: Record<string, Snapshot[]>;
  future: Record<string, Snapshot[]>;
  open: (id: string) => void;
  select: (range: Range) => void;
  zoom: (factor: number, around?: number) => void;
  scroll: (start: number) => void;
  apply: (op: EditOp) => Promise<void>;
  updateEdit: (target: EditOp, replacement: EditOp | null) => Promise<void>;
  setLoop: (loop: [number, number] | null) => Promise<void>;
  split: () => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  reset: () => void;
};

const current = () => useLibrary.getState().library.assets.find((a) => a.id === useEditor.getState().assetId);

const CLEAN = { assetId: null, cursor: 0, selection: null, view: null, past: {}, future: {} };

let era = 0;

/** Pin the target now, but read its latest state only when this operation reaches the front. */
async function withAsset(action: (asset: Asset, session: string, active: () => boolean) => Promise<void>) {
  const id = useEditor.getState().assetId;
  if (!id) return;
  const from = era;
  await enqueueWrite(`asset:${id}`, async (session) => {
    const active = () => from === era && session === projectSession();
    const asset = useLibrary.getState().library.assets.find((a) => a.id === id);
    if (asset && active()) await action(asset, session, active);
  });
}

type Direction = "past" | "future";

/** A successful write and its history change finish before the next operation starts. */
function change(next: ((asset: Asset) => Snapshot | null) | Direction) {
  return withAsset(async (asset, session, active) => {
    const { id, edits } = asset;
    const before = { edits, loop: loopOf(asset) };
    const snapshot = typeof next === "function" ? next(asset) : useEditor.getState()[next][id]?.at(-1);
    if (!snapshot) return;
    await useTransport.getState().stop();
    if (!active()) return;
    const stored = await ipc.setEdits(id, snapshot.edits, snapshot.loop, session);
    if (!active()) return;
    // Preserve unchanged edit identities for removals already queued from the list.
    useLibrary.getState().replaceAsset({ ...stored, edits: snapshot.edits });
    const { past, future, assetId } = useEditor.getState();
    const undo = past[id] ?? [];
    const redo = future[id] ?? [];
    useEditor.setState({
      past: { ...past, [id]: next === "past" ? undo.slice(0, -1) : [...undo, before] },
      future: {
        ...future,
        [id]: next === "past" ? [...redo, before] : next === "future" ? redo.slice(0, -1) : [],
      },
      ...(assetId === id && stored.frames !== asset.frames && { selection: null, view: null, cursor: 0 }),
    });
  });
}

export const useEditor = create<Editor>((set, get) => ({
  ...CLEAN,
  open: (assetId) => {
    if (assetId !== get().assetId) set({ assetId, cursor: 0, selection: null, view: null });
  },
  select: ({ start, end }) => set({ cursor: start, selection: end > start ? { start, end } : null }),
  zoom: (factor, around) => {
    const asset = current();
    if (!asset) return;
    const view = get().view ?? { start: 0, end: asset.frames };
    const middle = around ?? get().cursor;
    const width = Math.min(asset.frames, Math.max(64, Math.round((view.end - view.start) * factor)));
    const share = (middle - view.start) / Math.max(1, view.end - view.start);
    const anchor = share >= 0 && share <= 1 ? share : 0.5;
    const start = Math.round(Math.max(0, Math.min(asset.frames - width, middle - width * anchor)));
    set({ view: width >= asset.frames ? null : { start, end: start + width } });
  },
  scroll: (to) => {
    const asset = current();
    const view = get().view;
    if (!asset || !view) return;
    const width = view.end - view.start;
    const start = Math.round(Math.max(0, Math.min(asset.frames - width, to)));
    set({ view: { start, end: start + width } });
  },
  apply: (op) =>
    change((asset) => ({
      edits: [...asset.edits, op],
      loop: movedLoop(loopOf(asset), op, asset.frames),
    })),
  updateEdit: (target, replacement) =>
    change((asset) => {
      if (!asset.edits.includes(target)) return null;
      const edits = replacement
        ? asset.edits.map((op) => (op === target ? replacement : op))
        : asset.edits.filter((op) => op !== target);
      return { edits, loop: loopOf(asset) };
    }),
  setLoop: (loop) => change((asset) => ({ edits: asset.edits, loop })),
  split: () => {
    const at = get().cursor;
    return withAsset(async (asset, session, active) => {
      await ipc.splitAsset(asset.id, at, session);
      if (!active()) return;
      await useLibrary.getState().refresh();
      if (active() && get().assetId === asset.id) set({ selection: null });
    });
  },
  undo: () => change("past"),
  redo: () => change("future"),
  reset: () => {
    era++;
    set(CLEAN);
  },
}));

/** Play the selection if there is one, otherwise from the cursor. */
export function playAsset(asset: Asset, from = 0, selection: Range | null = null) {
  const loop = loopOf(asset);
  return useTransport
    .getState()
    .play(
      { kind: "asset", id: asset.id },
      selection
        ? { from: selection.start, until: selection.end }
        : { from: from < asset.frames ? from : 0, ...(loop && { cycle: loop }) },
    );
}

// Positions and history belong to the audio they were made on.
useLibrary.subscribe(({ library }, before) => {
  const { assetId, past, future } = useEditor.getState();
  const old = new Map(before.library.assets.map((a) => [a.id, a.revision]));
  const replaced = library.assets.filter((a) => old.has(a.id) && old.get(a.id) !== a.revision);
  if (replaced.length === 0) return;
  const undo = { ...past };
  const redo = { ...future };
  for (const { id } of replaced) {
    delete undo[id];
    delete redo[id];
  }
  useEditor.setState({
    past: undo,
    future: redo,
    ...(replaced.some((a) => a.id === assetId) && { selection: null, view: null, cursor: 0 }),
  });
});
