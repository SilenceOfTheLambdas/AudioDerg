import { create } from "zustand";
import type { Generation } from "../../generated/Generation.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { useSynthSelection } from "../export/variations.ts";
import { requestOf } from "../sfx/store.ts";
import { breed, type Design, designSound, starters } from "./design.ts";

export type Family = {
  current: Design;
  a: Design;
  b: Design;
  children: Design[];
  mutation: number;
  seed: number;
};
type State = {
  designing: boolean;
  family: Family;
  past: Family[];
  future: Family[];
  preview: Generation | null;
  busy: boolean;
  edit: (change: Partial<Family>, tag?: string) => void;
  breed: () => void;
  undo: () => void;
  redo: () => void;
  play: () => Promise<void>;
};

const first = starters[0];
const initial: Family = { current: first, a: first, b: starters[1], children: [], mutation: 8, seed: 42 };
let lastTag = "";
let lastTime = 0;
export const previewTarget = (g: Generation) => ({ kind: "variation" as const, generation: g.id, index: 0 });

export const useFamily = create<State>((set, get) => {
  function update(family: Family, past: Family[], future: Family[]) {
    const changed = family.current !== get().family.current;
    set({ family, past, future, ...(changed && { preview: null }) });
  }
  return {
    designing: false,
    family: initial,
    past: [],
    future: [],
    preview: null,
    busy: false,
    edit: (change, tag = "") => {
      const { family, past } = get();
      const merge = past.length && tag && tag === lastTag && Date.now() - lastTime < 800;
      lastTag = tag;
      lastTime = Date.now();
      update({ ...family, ...change }, merge ? past : [...past, family].slice(-100), []);
    },
    breed: () => {
      const { a, b, seed, mutation } = get().family;
      const children = breed(a, b, seed, mutation);
      get().edit({ children, current: children[0], seed: (seed + 4) >>> 0 });
    },
    undo: () => {
      const { past, family, future } = get();
      const prev = past.at(-1);
      lastTag = "";
      if (prev) update(prev, past.slice(0, -1), [family, ...future]);
    },
    redo: () => {
      const { past, family, future } = get();
      lastTag = "";
      if (future[0]) update(future[0], [...past, family], future.slice(1));
    },
    play: async () => {
      const { preview } = get();
      if (preview) await useTransport.getState().play(previewTarget(preview));
    },
  };
});

// Only one render in flight. A slow answer cannot replace a more recent choice.
export async function renderDesign(requested?: Design) {
  const { busy, family, preview } = useFamily.getState();
  if (busy || preview || (requested && family.current !== requested)) return;
  useFamily.setState({ busy: true });
  await guard(async () => {
    const made = await ipc.previewSynth(requestOf(designSound(family.current), 1));
    if (useFamily.getState().family.current === family.current) useFamily.setState({ preview: made });
  });
  useFamily.setState({ busy: false });
  const latest = useFamily.getState();
  if (latest.designing && latest.family.current !== family.current) void renderDesign();
}

useFamily.subscribe(({ family }, previous) => {
  if (family.children === previous.family.children) return;
  useSynthSelection.getState().begin(
    family.children.map((child) => ({
      base: child.kind,
      save: (name, session) => ipc.saveDesign(requestOf(designSound(child), 1), name, session),
    })),
  );
});
