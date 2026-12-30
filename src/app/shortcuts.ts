import { useEffect } from "react";
import { useStore, WORKSPACES } from "../lib/store.ts";

/** Only Ctrl combinations for now, so typing in a field is never intercepted. */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat) return;
      // A modal dialog owns the keyboard.
      if (document.querySelector("dialog[open]")) return;
      const { show, openDialog, save } = useStore.getState();
      const workspace = WORKSPACES[Number(event.key) - 1];
      if (workspace) show(workspace);
      else if (event.key === "n") openDialog("new");
      else if (event.key === "o") openDialog("open");
      else if (event.key === "s") void save();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
