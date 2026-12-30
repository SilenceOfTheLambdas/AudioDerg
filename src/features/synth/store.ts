import { create } from "zustand";
import type { Mood } from "../../generated/Mood.ts";
import type { PlayTarget } from "../../generated/PlayTarget.ts";
import type { Role } from "../../generated/Role.ts";
import type { Scene } from "../../generated/Scene.ts";
import type { SceneLayer } from "../../generated/SceneLayer.ts";
import type { SongInfo } from "../../generated/SongInfo.ts";
import type { SynthPreset } from "../../generated/SynthPreset.ts";
import { ipc } from "../../lib/ipc.ts";
import { enqueueWrite, guard, useStore, waitForWrite } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { useLibrary } from "../library/store.ts";
import { useMusic } from "../music/store.ts";
import { newSeed } from "../sfx/store.ts";

const HISTORY = 100;
/** Edits with the same tag this close together are one step of undo. */
const MERGE_MS = 800;

/** What the next new soundscape is made from. */
export type Recipe = { mood: Mood; key: number; secs: number; looped: boolean; seed: number };

type Synth = {
  scene: Scene | null;
  past: Scene[];
  future: Scene[];
  presets: SynthPreset[];
  recipe: Recipe;
  /** The layer the pad and the inspector work on. */
  role: Role;
  /** The last scene rendered, its measurements and how many renders there have been. */
  shown: Scene | null;
  info: SongInfo | null;
  renders: number;
  rendering: boolean;
  load: () => Promise<void>;
  reset: () => void;
  set: (changes: Partial<Pick<Synth, "role">> & { recipe?: Partial<Recipe> }) => void;
  create: () => Promise<void>;
  edit: (change: (scene: Scene) => Scene, tag?: string) => Promise<void>;
  layer: (role: Role, changes: Partial<SceneLayer>, tag?: string) => Promise<void>;
  newChords: () => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  play: () => Promise<void>;
  /** Add it to the arrangement as tracks, and go there. */
  toMusic: () => Promise<void>;
  keep: (name: string) => Promise<boolean>;
};

const clean = {
  scene: null,
  past: [],
  future: [],
  shown: null,
  info: null,
  renders: 0,
  rendering: false,
  role: "chords" as Role,
};

export function sceneTarget(scene: Scene): PlayTarget {
  return { kind: "scene", scene };
}

/** The render in flight. */
let rendering: Promise<void> | null = null;
let lastTag = "";
let lastAt = 0;
/** Goes up when the project changes, so that late answers are dropped. */
let era = 0;

export const useSynth = create<Synth>((set, get) => {
  const start = (scene: Scene, keep = false) =>
    useTransport.getState().play(sceneTarget(scene), { repeat: scene.looped, keep });

  /**
   * Render the newest scene, and again if it has changed meanwhile, so that
   * dragging never piles up work. What is playing carries on with the change.
   */
  function refresh() {
    rendering ??= (async () => {
      const from = era;
      set({ rendering: true });
      let scene = get().scene;
      while (scene && from === era) {
        const made = scene;
        let info: SongInfo | null = null;
        const ok = await guard(async () => {
          info = await ipc.sceneInfo(made);
        });
        if (!ok || from !== era) break;
        set({ info, shown: made, renders: get().renders + 1 });
        const { state, loaded } = useTransport.getState();
        if (loaded === "scene" && state.status === "playing") await start(made, true);
        // Resuming would play what it was before the change.
        else if (loaded === "scene" && state.status === "paused") await useTransport.getState().stop();
        scene = get().scene === made ? null : get().scene;
      }
      if (from === era) set({ rendering: false });
      rendering = null;
    })();
    return rendering;
  }

  /** Show `next` at once, store it if there is a project, then render it. */
  async function commit(next: Scene) {
    set({ scene: next });
    if (useStore.getState().app?.project) {
      const from = era;
      void enqueueWrite(
        "scene",
        async (session) => {
          // A newer one is on its way.
          if (get().scene !== next || from !== era) return;
          await ipc.saveScene(next, session);
        },
        true,
      );
    }
    await refresh();
  }

  return {
    ...clean,
    presets: [],
    recipe: { mood: "calm", key: 2, secs: 60, looped: true, seed: newSeed() },
    load: async () => {
      const from = era;
      if (!(await waitForWrite("scene")) || from !== era) return;
      await guard(async () => {
        const project = useStore.getState().app?.project;
        const [presets, stored] = await Promise.all([ipc.instruments(), project ? ipc.scene() : null]);
        if (from !== era) return;
        set({ presets });
        if (stored && !get().scene) {
          const { mood, key, looped } = stored;
          set({ scene: stored, recipe: { ...get().recipe, mood, key, looped } });
        }
      });
      if (from === era && get().scene !== get().shown) await refresh();
    },
    reset: () => {
      era += 1;
      lastTag = "";
      rendering = null;
      set(clean);
    },
    set: ({ recipe, ...changes }) => set({ ...changes, recipe: { ...get().recipe, ...recipe } }),
    create: async () => {
      const from = era;
      let next: Scene | null = null;
      const { recipe } = get();
      await guard(async () => {
        next = await ipc.newScene(recipe);
      });
      if (!next || from !== era || useStore.getState().switching) return;
      // The next press gives something else.
      set({ recipe: { ...get().recipe, seed: newSeed() } });
      const { scene, past } = get();
      lastTag = "";
      set({ past: scene ? [...past, scene].slice(-HISTORY) : past, future: [] });
      await commit(next);
    },
    edit: async (change, tag = "") => {
      const { scene, past } = get();
      if (!scene) return;
      const next = change(scene);
      if (next === scene) return;
      const now = Date.now();
      const merge = tag !== "" && tag === lastTag && now - lastAt < MERGE_MS;
      lastTag = tag;
      lastAt = now;
      set({ past: merge ? past : [...past, scene].slice(-HISTORY), future: [] });
      await commit(next);
    },
    layer: (role, changes, tag) =>
      get().edit(
        (scene) => ({
          ...scene,
          layers: scene.layers.map((l) => (l.role === role ? { ...l, ...changes } : l)),
        }),
        tag,
      ),
    newChords: async () => {
      const scene = get().scene;
      if (!scene) return;
      await guard(async () => {
        const chords = await ipc.newChords(scene.mood, newSeed());
        if (get().scene === scene && !useStore.getState().switching)
          await get().edit((s) => ({ ...s, chords }));
      });
    },
    undo: async () => {
      const { scene, past, future } = get();
      const previous = past.at(-1);
      if (!scene || !previous) return;
      lastTag = "";
      set({ past: past.slice(0, -1), future: [scene, ...future] });
      await commit(previous);
    },
    redo: async () => {
      const { scene, past, future } = get();
      const [next, ...rest] = future;
      if (!scene || !next) return;
      lastTag = "";
      set({ past: [...past, scene], future: rest });
      await commit(next);
    },
    play: async () => {
      const scene = get().scene;
      if (scene) await start(scene);
    },
    toMusic: async () => {
      const scene = get().scene;
      if (!scene || !useStore.getState().app?.project) return;
      await useTransport.getState().stop();
      await useMusic.getState().load();
      const song = useMusic.getState().song;
      if (!song) return;
      await guard(async () => {
        const next = await ipc.sceneToSong(song, scene);
        if (get().scene !== scene || useMusic.getState().song !== song || useStore.getState().switching)
          return;
        await useMusic.getState().edit(() => next);
        useMusic.getState().set({ view: "arrange", cursor: next.loopRegion?.[0] ?? 0 });
        useStore.getState().show("Music Studio");
        // As `add_scene` does it: notes are spread out to a near double tempo.
        const ratio = next.tempo / scene.tempo;
        const played = Math.round(next.tempo / (ratio >= 2.83 ? 4 : ratio >= 1.42 ? 2 : 1));
        if (Math.abs(played - scene.tempo) > 1) {
          useStore.setState({
            notice: `Added at the arrangement's tempo: it plays at ${played} BPM, not ${scene.tempo}`,
          });
        }
      });
    },
    keep: async (name) => {
      const scene = get().scene;
      if (!scene || !useStore.getState().app?.project) return false;
      return guard(async () => {
        const asset = await ipc.keepScene(scene, name);
        await useLibrary.getState().refresh();
        useStore.setState({ notice: `Saved “${asset.name}” to the library` });
      });
    },
  };
});
