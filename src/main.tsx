import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { ipc, logError } from "./lib/ipc.ts";
import { guard, projectSession, useStore } from "./lib/store.ts";
import "@fontsource-variable/instrument-sans/wght.css";
import "./design-system/tokens.css";

if (isTauri()) {
  // What nothing else caught.
  window.addEventListener("error", (e) => logError(`script: ${e.error?.stack ?? e.message}`));
  window.addEventListener("unhandledrejection", (e) =>
    logError(`promise: ${e.reason?.stack ?? JSON.stringify(e.reason)}`),
  );
}

// Install once for the life of the main window. The native close button and
// Alt+F4 must wait for the same writes as Close project.
if (isTauri()) {
  void guard(() =>
    getCurrentWindow().onCloseRequested(async (event) => {
      if (useStore.getState().switching) return event.preventDefault();
      if (!projectSession()) return;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (!(await useStore.getState().switchProject(ipc.closeProject))) event.preventDefault();
    }),
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
