import { create } from "zustand";
import type { PlayTarget } from "../generated/PlayTarget.ts";
import type { TransportState } from "../generated/TransportState.ts";
import { ipc, type PlayRange } from "./ipc.ts";
import { guard } from "./store.ts";

export function targetKey(target: PlayTarget) {
  if (target.kind === "asset") return `asset:${target.id}`;
  if (target.kind === "preset") return `preset:${target.id}`;
  if (target.kind === "variation" || target.kind === "draft") {
    return `${target.kind}:${target.generation}:${target.index}`;
  }
  if (target.kind === "song" || target.kind === "scene") return target.kind;
  // One note played as it is placed: not a pattern anyone is looping.
  if (target.pattern.id === "audition") return "audition";
  return `pattern:${target.pattern.id}`;
}

type Transport = {
  state: TransportState;
  /** What the engine was last told to play, so playheads show on the right thing. */
  loaded: string | null;
  connect: () => Promise<boolean>;
  play: (target: PlayTarget, range?: PlayRange) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<void>;
  toggleLoop: () => Promise<void>;
};

export const useTransport = create<Transport>((set, get) => ({
  state: { status: "stopped", positionSecs: 0, durationSecs: 0, looping: false, error: null },
  loaded: null,
  connect: () => guard(() => ipc.watchTransport((state) => set({ state }))),
  play: async (target, range) => {
    if (await guard(() => ipc.play(target, range))) set({ loaded: targetKey(target) });
  },
  pause: async () => void (await guard(ipc.pause)),
  resume: async () => void (await guard(ipc.resume)),
  stop: async () => void (await guard(ipc.stop)),
  toggleLoop: async () => void (await guard(() => ipc.setLoop(!get().state.looping))),
}));
