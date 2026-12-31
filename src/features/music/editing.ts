// Which clip's sound is being worked on elsewhere, so there is a way back.
import { create } from "zustand";
import { useStore } from "../../lib/store.ts";

export type Editing = {
  clipId: string;
  trackId: string;
  /** What was opened: a graph, a recording or a pattern. */
  kind: "sound" | "audio" | "pattern";
  /** The library sound or pattern the clip plays. */
  sourceId: string;
  /** Clips a save could not lengthen without covering the next one. */
  short: string[];
};

export const useEditing = create<{ editing: Editing | null }>(() => ({ editing: null }));

useStore.subscribe((state, before) => {
  if (state.app?.projectSession !== before.app?.projectSession) useEditing.setState({ editing: null });
});
