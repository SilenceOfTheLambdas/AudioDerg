import { useEffect } from "react";
import { useSfx } from "../features/sfx/store.ts";
import { useStore, WORKSPACES } from "../lib/store.ts";

const TEXT_FIELD = 'input:not([type="range"]):not([type="checkbox"]), textarea, select';
/** Space already means something on these. */
const PRESSABLE = 'button, input[type="checkbox"]';

function withCtrl(key: string): boolean {
  const { show, openDialog, save, workspace } = useStore.getState();
  const target = WORKSPACES[Number(key) - 1];
  if (target) show(target);
  else if (key === "n") openDialog("new");
  else if (key === "o") openDialog("open");
  else if (key === "s") void save();
  else if (key === "Enter" && workspace === "Sound FX Studio") void useSfx.getState().generate();
  else return false;
  return true;
}

/** Keys without Ctrl, never taken from a field being typed in. */
function single(event: KeyboardEvent): boolean {
  const focus = event.target instanceof Element ? event.target : null;
  if (focus?.matches(TEXT_FIELD)) return false;
  const { togglePlay, stop, toggleLoop, select, generation } = useSfx.getState();
  if (event.key === " ") {
    if (focus?.matches(PRESSABLE) || !generation) return false;
    void (event.shiftKey ? stop() : togglePlay());
  } else if (event.shiftKey) {
    return false;
  } else if (event.key === "l") {
    void toggleLoop();
  } else if (/^[1-9]$/.test(event.key) && useStore.getState().workspace === "Sound FX Studio") {
    void select(Number(event.key) - 1);
  } else {
    return false;
  }
  return true;
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.repeat) return;
      // A modal dialog owns the keyboard.
      if (document.querySelector("dialog[open]")) return;
      const handled = event.ctrlKey ? !event.shiftKey && withCtrl(event.key) : single(event);
      if (handled) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
