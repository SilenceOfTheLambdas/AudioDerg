import { useEffect } from "react";
import { useEditor } from "../features/editor/store.ts";
import { useExport } from "../features/export/store.ts";
import { useSoundSelection, useSynthSelection } from "../features/export/variations.ts";
import { hasPanel, togglePanel } from "../features/library/panel.ts";
import { useLibrary } from "../features/library/store.ts";
import { songFrames } from "../features/music/edit.ts";
import { useMusic } from "../features/music/store.ts";
import { editingGraph, useSfx } from "../features/sfx/store.ts";
import { useFamily } from "../features/synth/family.ts";
import { useSynth } from "../features/synth/store.ts";
import { useStore, WORKSPACES } from "../lib/store.ts";
import { useTransport } from "../lib/transport.ts";
import { current, togglePlay } from "./playback.ts";

const TEXT_FIELD = 'input:not([type="range"]):not([type="checkbox"]), textarea, select';
/** Space already means something on these. */
const PRESSABLE = 'button, input[type="checkbox"]';

/** The asset the current workspace is showing, if any. */
export function focusedAsset() {
  const { workspace } = useStore.getState();
  if (workspace === "Audio") return useEditor.getState().assetId;
  return workspace === "Library" || workspace === "Home" ? useLibrary.getState().selectedId : null;
}

/** Export what is in front: the mixdown in the Music Studio, else a sound. */
export function exportFocused() {
  const { workspace } = useStore.getState();
  if (workspace === "Sounds") {
    const selection = useSfx.getState().designing ? useSynthSelection : useSoundSelection;
    return void selection.getState().exportSelected();
  }
  const { markedIds } = useLibrary.getState();
  if (workspace === "Library" && markedIds.length) return useExport.getState().open(markedIds);
  const { song, saved } = useMusic.getState();
  if (useStore.getState().workspace === "Music") {
    if (!song || songFrames(song) === 0) return;
    void saved().then((ok) => {
      if (!ok) return;
      const { settings, open } = useExport.getState();
      open(["song"], { ...settings, channels: 2 });
    });
    return;
  }
  const id = focusedAsset();
  if (id) useExport.getState().open([id]);
}

function withCtrl(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const { show, openDialog, save, workspace } = useStore.getState();
  const typing = event.target instanceof Element && event.target.matches(TEXT_FIELD);
  if (key === "z" && workspace === "Audio" && !typing) {
    const editor = useEditor.getState();
    void (event.shiftKey ? editor.redo() : editor.undo());
    return true;
  }
  if (key === "z" && editingGraph() && !typing) {
    const sfx = useSfx.getState();
    if (event.shiftKey) sfx.redo();
    else sfx.undo();
    return true;
  }
  if (workspace === "Music" && !typing) {
    const music = useMusic.getState();
    if (key === "z") {
      void (event.shiftKey ? music.redo() : music.undo());
      return true;
    }
    if (key === "d" && music.view === "arrange") {
      void music.duplicate();
      return true;
    }
  }
  const designing = workspace === "Sounds" && useSfx.getState().designing;
  if ((designing || workspace === "Ambience") && key === "z" && !typing) {
    const synth = designing ? useFamily.getState() : useSynth.getState();
    void (event.shiftKey ? synth.redo() : synth.undo());
    return true;
  }
  if (key === "s" && event.shiftKey) {
    if (useStore.getState().app?.project) openDialog("saveAs");
    return true;
  }
  if (event.shiftKey) return false;
  if (key === "b" && hasPanel(useStore.getState().workspace)) {
    togglePanel();
    return true;
  }
  const target = WORKSPACES[Number(key) - 1];
  if (target) show(target);
  else if (key === "n") openDialog("new");
  else if (key === "o") openDialog("open");
  else if (key === "s") {
    // Tempo, edit amounts and the project description commit on blur.
    if (typing && event.target instanceof HTMLElement) event.target.blur();
    void save();
  } else if (key === "i") void useLibrary.getState().pickAndImport();
  else if (key === "e") exportFocused();
  else if (key === "enter" && designing) useFamily.getState().breed();
  else if (key === "enter" && workspace === "Sounds") void useSfx.getState().generate();
  else if (key === "enter" && workspace === "Ambience") void useSynth.getState().create();
  else return false;
  return true;
}

/** Keys without Ctrl, never taken from a field being typed in. */
function single(event: KeyboardEvent): boolean {
  const focus = event.target instanceof Element ? event.target : null;
  if (focus?.matches(TEXT_FIELD)) return false;
  const { workspace } = useStore.getState();
  const key = event.key.toLowerCase();
  const variations = workspace === "Sounds" && !useSfx.getState().designing;
  const { stop, toggleLoop } = useTransport.getState();
  if (key === " ") {
    if (focus?.matches(PRESSABLE)) return false;
    // Stop works wherever something is playing, even with nothing here to play.
    const stopped = useTransport.getState().state.status === "stopped";
    if (event.shiftKey ? stopped : !current()) return false;
    void (event.shiftKey ? stop() : togglePlay());
  } else if (event.shiftKey) {
    return false;
  } else if (key === "l") {
    void toggleLoop();
  } else if ((key === "delete" || key === "backspace") && editingGraph()) {
    useSfx.getState().removePicked();
  } else if (/^[1-9]$/.test(key) && variations) {
    void useSfx.getState().select(Number(key) - 1);
  } else if (key === "k" && variations) {
    const { generation, selected } = useSfx.getState();
    if (!generation || generation.variations.length < 2) return false;
    useSoundSelection.getState().toggle(selected);
  } else if (key === "a" && variations) {
    void useSfx.getState().swap();
  } else if (key === "s" && workspace === "Music" && useMusic.getState().view === "arrange") {
    void useMusic.getState().split();
  } else if (key === "s" && workspace === "Audio") {
    void useEditor.getState().split();
  } else {
    return false;
  }
  return true;
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (useStore.getState().switching || event.altKey || event.metaKey || event.repeat) return;
      // A modal dialog owns the keyboard.
      if (document.querySelector("dialog[open]")) return;
      const handled = event.ctrlKey ? withCtrl(event) : single(event);
      if (handled) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
