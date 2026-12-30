import { X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "../design-system/Button.tsx";
import { Overview } from "../features/overview/Overview.tsx";
import { NewProjectDialog, OpenProjectDialog } from "../features/projects/ProjectDialogs.tsx";
import { Settings } from "../features/settings/Settings.tsx";
import { SoundStudio } from "../features/sfx/SoundStudio.tsx";
import { useSfx } from "../features/sfx/store.ts";
import { ipc } from "../lib/ipc.ts";
import { useStore, type Workspace } from "../lib/store.ts";
import { Inspector } from "./Inspector.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { useShortcuts } from "./shortcuts.ts";
import { Toolbar } from "./Toolbar.tsx";
import { Transport } from "./Transport.tsx";

const PLANNED: Partial<Record<Workspace, string>> = {
  "Music Studio": "Loops and multitrack arrangement arrive in Milestone 5.",
  "Audio Editor": "Waveform editing arrives in Milestone 3.",
  "Asset Library": "Importing and organising audio arrives in Milestone 3.",
  Exports: "Exporting arrives in Milestone 3.",
};

function WorkspaceView({ workspace }: { workspace: Workspace }) {
  if (workspace === "Overview") return <Overview />;
  if (workspace === "Settings") return <Settings />;
  if (workspace === "Sound FX Studio") return <SoundStudio />;
  return (
    <div className="flex h-full items-center justify-center p-6 text-center text-text-muted">
      {PLANNED[workspace]}
    </div>
  );
}

function Banner() {
  const { error, notice, dismiss, dialog } = useStore();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(dismiss, 2500);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);
  // An open dialog shows its own errors.
  if (dialog || (!error && !notice)) return null;
  return (
    <div
      role={error ? "alert" : "status"}
      className={`absolute top-11 left-1/2 z-10 flex w-[32rem] -translate-x-1/2 items-center gap-3 rounded-lg border border-control-border bg-elevated px-3 py-1.5 ${error ? "text-danger" : "text-text"}`}
    >
      <span className="min-w-0 flex-1 truncate" title={error?.detail ?? undefined}>
        {error?.message ?? notice}
      </span>
      <Button variant="ghost" aria-label="Dismiss" onClick={dismiss}>
        <X size={14} />
      </Button>
    </div>
  );
}

export function App() {
  const { app, workspace, dialog, run } = useStore();
  useShortcuts();

  useEffect(() => {
    void run(ipc.appState);
  }, [run]);

  useEffect(() => {
    void useSfx.getState().connect();
  }, []);

  const scale = app?.settings.uiScale;
  useEffect(() => {
    if (scale) document.documentElement.style.fontSize = `${16 * scale}px`;
  }, [scale]);

  if (!app) {
    return (
      <div className="flex h-screen flex-col">
        <Banner />
        <p className="m-auto text-text-muted">Starting AudioDerg…</p>
      </div>
    );
  }
  return (
    <div className="flex h-screen flex-col">
      <Toolbar />
      <Banner />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main aria-label={workspace} className="min-w-0 flex-1 overflow-auto">
          <WorkspaceView workspace={workspace} />
        </main>
        <Inspector />
      </div>
      <Transport />
      {dialog === "new" && <NewProjectDialog />}
      {dialog === "open" && <OpenProjectDialog />}
    </div>
  );
}
