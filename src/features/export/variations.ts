import { create } from "zustand";
import type { Asset } from "../../generated/Asset.ts";
import { enqueueWrite, projectSession, useStore } from "../../lib/store.ts";
import { useLibrary } from "../library/store.ts";
import { useExport } from "./store.ts";

type Variation = {
  base: string;
  save: (name: string, session: string) => Promise<Asset>;
};

type Selection = {
  items: Variation[];
  marked: number[];
  saved: Record<number, string>;
  saving: boolean;
  begin: (items: Variation[]) => void;
  toggle: (index: number) => void;
  markAll: (all: boolean) => void;
  save: (index: number, name?: string) => Promise<void>;
  exportSelected: () => Promise<void>;
};

function nextName(base: string) {
  const taken = new Set(useLibrary.getState().library.assets.map((a) => a.name));
  let n = 1;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Each studio has an audition target and an independent set of export picks. */
function createSelection() {
  const selection = create<Selection>((set, get) => {
    async function keep(indices: number[], exporting: boolean, name?: string) {
      const { items, saving } = get();
      if (saving || !indices.length || !projectSession() || useStore.getState().switching) return;
      const ids: string[] = [];
      set({ saving: true });
      useStore.setState({ error: null, notice: null });
      const ok = await enqueueWrite("variations", async (session) => {
        for (const i of indices) {
          const item = items[i];
          if (!item || items !== get().items || session !== projectSession()) return;
          const saved = get().saved[i];
          if (saved) {
            ids.push(saved);
            continue;
          }
          const asset = await item.save(name || nextName(item.base), session);
          if (session !== projectSession()) return;
          useLibrary.setState(({ library }) => ({
            library: { ...library, assets: [asset, ...library.assets.filter((a) => a.id !== asset.id)] },
          }));
          if (items !== get().items) return;
          // Remember every success immediately. A retry skips completed saves.
          set({ saved: { ...get().saved, [i]: asset.id } });
          ids.push(asset.id);
          if (!exporting) useStore.setState({ notice: `Saved “${asset.name}” to the library` });
        }
      });
      if (get().items !== items) return;
      set({ saving: false });
      if (ok && exporting && ids.length === indices.length && !useStore.getState().switching) {
        useExport.getState().open(ids);
      }
    }
    return {
      items: [],
      marked: [],
      saved: {},
      saving: false,
      begin: (items) => set({ items, marked: [], saved: {}, saving: false }),
      toggle: (index) => {
        const { items, marked, saving } = get();
        if (saving || !items[index]) return;
        set({
          marked: marked.includes(index)
            ? marked.filter((i) => i !== index)
            : [...marked, index].sort((a, b) => a - b),
        });
      },
      markAll: (all) => {
        if (!get().saving) set({ marked: all ? get().items.map((_, i) => i) : [] });
      },
      save: (index, name) => keep([index], false, name),
      exportSelected: () => keep(get().marked, true),
    };
  });
  useStore.subscribe((state, before) => {
    if (state.app?.projectSession !== before.app?.projectSession) {
      const { items, begin } = selection.getState();
      begin([...items]);
    }
  });
  useLibrary.subscribe((state, before) => {
    if (state.library === before.library) return;
    const { saved } = selection.getState();
    const available = Object.entries(saved).filter(([, id]) =>
      state.library.assets.some((a) => a.id === id && !a.missing),
    );
    if (available.length !== Object.keys(saved).length)
      selection.setState({ saved: Object.fromEntries(available) });
  });
  return selection;
}

export const useSoundSelection = createSelection();
export const useSynthSelection = createSelection();
export type VariationSelection = typeof useSoundSelection;
