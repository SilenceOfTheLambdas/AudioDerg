import { create } from "zustand";
import type { Asset } from "../../generated/Asset.ts";
import type { AssetDetails } from "../../generated/AssetDetails.ts";
import type { ImportReport } from "../../generated/ImportReport.ts";
import type { Library } from "../../generated/Library.ts";
import type { SoundUpdate } from "../../generated/SoundUpdate.ts";
import { ipc } from "../../lib/ipc.ts";
import { enqueueWrite, guard, projectSession, useStore, waitForWrite } from "../../lib/store.ts";
import { useMusic } from "../music/store.ts";

export type Filters = {
  search: string;
  kind: string;
  origin: string;
  category: string;
  favourite: boolean;
  collection: string;
};

export const NO_FILTERS: Filters = {
  search: "",
  kind: "",
  origin: "",
  category: "",
  favourite: false,
  collection: "",
};

/** Every word of the search must appear in the name or a tag. */
export function matches(asset: Asset, filters: Filters) {
  const text = [asset.name, ...asset.tags].join(" ").toLowerCase();
  return (
    filters.search
      .toLowerCase()
      .split(/\s+/)
      .every((word) => text.includes(word)) &&
    (!filters.kind || asset.kind === filters.kind) &&
    (!filters.origin || asset.origin === filters.origin) &&
    (!filters.category || asset.category === filters.category) &&
    (!filters.favourite || asset.favourite) &&
    (!filters.collection || asset.collections.includes(filters.collection))
  );
}

export function details(asset: Asset): AssetDetails {
  const { name, kind, category, favourite, tags, collections } = asset;
  const { licence, attribution, licenceUrl, termsNote } = asset;
  return { name, kind, category, favourite, tags, collections, licence, attribution, licenceUrl, termsNote };
}

type LibraryStore = {
  library: Library;
  selectedId: string | null;
  markedIds: string[];
  mark: (ids: string[]) => void;
  filters: Filters;
  lastImport: ImportReport | null;
  /** Forget everything and read the open project's library. */
  reset: (projectOpen: boolean) => Promise<void>;
  refresh: () => Promise<void>;
  replaceAsset: (asset: Asset) => void;
  select: (id: string | null) => void;
  filter: (changes: Partial<Filters>) => void;
  imported: (report: ImportReport) => Promise<void>;
  importPaths: (paths: string[]) => Promise<void>;
  pickAndImport: () => Promise<void>;
  update: (id: string, changes: Partial<AssetDetails>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  restore: (id: string) => Promise<void>;
  /** Save over a sound, or bring a version back, and take up what changed. */
  replaceSound: (write: (session: string) => Promise<SoundUpdate>) => Promise<SoundUpdate | null>;
  /** The project's copy of a built-in sound, made if there is none. */
  addBuiltin: (id: string) => Promise<Asset | null>;
  relink: (id: string) => Promise<void>;
};

const EMPTY: Library = { assets: [], collections: [], orphans: 0, trash: [] };

export const useLibrary = create<LibraryStore>((set, get) => ({
  library: EMPTY,
  selectedId: null,
  markedIds: [],
  mark: (markedIds) => set({ markedIds }),
  filters: NO_FILTERS,
  lastImport: null,
  reset: async (projectOpen) => {
    set({ library: EMPTY, selectedId: null, markedIds: [], filters: NO_FILTERS, lastImport: null });
    if (projectOpen) await get().refresh();
  },
  refresh: async () => {
    const session = projectSession();
    await guard(async () => {
      // A concurrent edit may finish while this snapshot is in flight.
      while (session === projectSession()) {
        const before = get().library;
        const library = await ipc.library();
        if (session !== projectSession()) return;
        if (before !== get().library) continue;
        const available = new Set(library.assets.filter((a) => !a.missing).map((a) => a.id));
        set({ library, markedIds: get().markedIds.filter((id) => available.has(id)) });
        return;
      }
    });
  },
  replaceAsset: (asset) => {
    const library = get().library;
    set({ library: { ...library, assets: library.assets.map((a) => (a.id === asset.id ? asset : a)) } });
  },
  select: (selectedId) => set({ selectedId }),
  filter: (changes) => set({ filters: { ...get().filters, ...changes } }),
  imported: async (report) => {
    const session = projectSession();
    set({ lastImport: report });
    await get().refresh();
    if (session !== projectSession()) return;
    const first = report.imported[0];
    if (first) set({ selectedId: first, filters: NO_FILTERS });
    useStore.getState().show("Library");
  },
  importPaths: async (paths) => {
    if (paths.length === 0) return;
    await enqueueWrite("import", async (session) => {
      const report = await ipc.importFiles(paths, session);
      if (session === projectSession()) await get().imported(report);
    });
  },
  pickAndImport: async () => {
    const session = projectSession();
    if (!session) return;
    await guard(async () => {
      const paths = await ipc.pickAudioFiles();
      if (session === projectSession() && !useStore.getState().switching) await get().importPaths(paths);
    });
  },
  update: async (id, changes) => {
    const asset = get().library.assets.find((a) => a.id === id);
    if (!asset) return;
    await guard(() => ipc.updateAsset(id, { ...details(asset), ...changes }));
    await get().refresh();
  },
  remove: async (id) => {
    if (!(await arrangementSaved())) return;
    await guard(async () => {
      await ipc.stop();
      await ipc.deleteAsset(id);
    });
    set({ selectedId: null });
    await get().refresh();
  },
  restore: async (id) => {
    const session = projectSession();
    if (!session || !(await arrangementSaved())) return;
    await guard(async () => {
      const { skipped } = await ipc.restoreAsset(id, session);
      if (skipped > 0) {
        const places = skipped === 1 ? "1 place" : `${skipped} places`;
        useStore.setState({ notice: `Restored. ${places} in the music had since been taken.` });
      }
    });
    await get().refresh();
    if (get().library.assets.some((a) => a.id === id)) set({ selectedId: id });
  },
  replaceSound: async (write) => {
    const session = projectSession();
    // It changes clip lengths, so what is waiting to be written goes first.
    if (!session || !(await arrangementSaved())) return null;
    let update: SoundUpdate | null = null;
    await enqueueWrite("song", async (current) => {
      update = await write(current);
    });
    if (!update || session !== projectSession()) return null;
    await get().refresh();
    await useMusic.getState().load();
    return update;
  },
  addBuiltin: async (id) => {
    const session = projectSession();
    if (!session) {
      useStore.setState({ notice: "Open a project to use this sound." });
      return null;
    }
    let added: Asset | null = null;
    await enqueueWrite(`builtin:${id}`, async (current) => {
      added = await ipc.addBuiltin(id, current);
    });
    if (!added || session !== projectSession()) return null;
    await get().refresh();
    return added;
  },
  relink: async (id) => {
    await guard(() => ipc.relinkAsset(id));
    await get().refresh();
  },
}));

/**
 * Deleting and restoring change the stored arrangement, so what is waiting to
 * be written goes first; a later retry would otherwise undo them.
 */
async function arrangementSaved() {
  if (await waitForWrite("song")) return true;
  const message = "The arrangement has unsaved changes. Save the project, then try again.";
  useStore.setState({ error: { code: "io.failed", message, detail: null, retryable: true } });
  return false;
}

export const selectedAsset = (s: LibraryStore) => s.library.assets.find((a) => a.id === s.selectedId);
