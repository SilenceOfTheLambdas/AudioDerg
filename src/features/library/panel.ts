// Whether the library panel is open. In a narrow window it and the inspector
// cannot both be, or there is no room to work.
import { useSyncExternalStore } from "react";
import type { AppSettings } from "../../generated/AppSettings.ts";
import { useStore, type Workspace } from "../../lib/store.ts";

/** Narrower than this, at the interface's normal size, is narrow. */
const ROOMY = 1440;

/** The sections with a library panel. */
export const hasPanel = (workspace: Workspace) =>
  workspace === "Sounds" || workspace === "Music" || workspace === "Audio";

const narrow = (settings: AppSettings) => window.innerWidth < ROOMY * settings.uiScale;

const shown = (settings: AppSettings) =>
  !settings.libraryCollapsed && !(narrow(settings) && !settings.inspectorCollapsed);

const resized = (changed: () => void) => {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
};

export function usePanelShown() {
  const settings = useStore((s) => s.app?.settings);
  return useSyncExternalStore(resized, () => (settings ? shown(settings) : false));
}

export function togglePanel() {
  const { app, changeSettings } = useStore.getState();
  if (!app) return;
  const open = !shown(app.settings);
  void changeSettings({
    libraryCollapsed: !open,
    ...(open && narrow(app.settings) && { inspectorCollapsed: true }),
  });
}
