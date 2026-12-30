import { create } from "zustand";
import type { Asset } from "../../generated/Asset.ts";
import type { EditOp } from "../../generated/EditOp.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard } from "../../lib/store.ts";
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
  setEdits: (edits: EditOp[]) => Promise<void>;
  setLoop: (loop: [number, number] | null) => Promise<void>;
  split: () => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  reset: () => void;
};

const current = () => useLibrary.getState().library.assets.find((a) => a.id === useEditor.getState().assetId);

const CLEAN = { assetId: null, cursor: 0, selection: null, view: null, past: {}, future: {} };

/** Store an edit list, then show what the backend now says. */
async function write(asset: Asset, next: Snapshot) {
  const ok = await guard(async () => {
    // The sound being heard is about to be out of date.
    await useTransport.getState().stop();
    await ipc.setEdits(asset.id, next.edits, next.loop);
  });
  if (ok) {
    await useLibrary.getState().refresh();
    // Positions only stay meaningful if the length did not change.
    if (current()?.frames !== asset.frames) {
      useEditor.setState({ selection: null, view: null, cursor: 0 });
    }
  }
  return ok;
}

/** Make a change that can be undone. */
async function change(next: (asset: Asset) => Snapshot) {
  const asset = current();
  if (!asset) return;
  const before = { edits: asset.edits, loop: loopOf(asset) };
  if (await write(asset, next(asset))) {
    const { past, future } = useEditor.getState();
    useEditor.setState({
      past: { ...past, [asset.id]: [...(past[asset.id] ?? []), before] },
      future: { ...future, [asset.id]: [] },
    });
  }
}

/** Move one step between the two history stacks. */
async function step(from: "past" | "future", to: "past" | "future") {
  const asset = current();
  if (!asset) return;
  const stack = useEditor.getState()[from][asset.id] ?? [];
  const snapshot = stack.at(-1);
  if (!snapshot) return;
  const here = { edits: asset.edits, loop: loopOf(asset) };
  if (await write(asset, snapshot)) {
    const state = useEditor.getState();
    useEditor.setState({
      [from]: { ...state[from], [asset.id]: stack.slice(0, -1) },
      [to]: { ...state[to], [asset.id]: [...(state[to][asset.id] ?? []), here] },
    });
  }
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
  setEdits: (edits) => change((asset) => ({ edits, loop: loopOf(asset) })),
  setLoop: (loop) => change((asset) => ({ edits: asset.edits, loop })),
  split: async () => {
    const asset = current();
    if (!asset) return;
    if (await guard(() => ipc.splitAsset(asset.id, get().cursor))) {
      await useLibrary.getState().refresh();
      useEditor.setState({ selection: null });
    }
  },
  undo: () => step("past", "future"),
  redo: () => step("future", "past"),
  reset: () => set(CLEAN),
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
