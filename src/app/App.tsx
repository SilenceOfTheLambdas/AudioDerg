import { X } from "lucide-react";
import { type CSSProperties, useEffect, useLayoutEffect } from "react";
import { Button } from "../design-system/Button.tsx";
import { ContextMenu } from "../design-system/ContextMenu.tsx";
import { About } from "../features/about/About.tsx";
import { Editor } from "../features/editor/Editor.tsx";
import { useEditor } from "../features/editor/store.ts";
import { ExportDialog } from "../features/export/ExportDialog.tsx";
import { DEFAULTS, useExport } from "../features/export/store.ts";
import { Exports } from "../features/exports/Exports.tsx";
import { Library } from "../features/library/Library.tsx";
import { Carrying, LibraryPanel } from "../features/library/Panel.tsx";
import { hasPanel, usePanelShown } from "../features/library/panel.ts";
import { SoundDialogs } from "../features/library/SoundDialogs.tsx";
import { useLibrary } from "../features/library/store.ts";
import { EditingBar } from "../features/music/EditingBar.tsx";
import { MusicStudio } from "../features/music/MusicStudio.tsx";
import { useInFront } from "../features/music/openClip.ts";
import { useMusic } from "../features/music/store.ts";
import { Overview } from "../features/overview/Overview.tsx";
import { NewProjectDialog, OpenProjectDialog, SaveAsDialog } from "../features/projects/ProjectDialogs.tsx";
import { Settings } from "../features/settings/Settings.tsx";
import { SoundStudio } from "../features/sfx/SoundStudio.tsx";
import { useSfx } from "../features/sfx/store.ts";
import { useFamily } from "../features/synth/family.ts";
import { SynthStudio } from "../features/synth/SynthStudio.tsx";
import { useSynth } from "../features/synth/store.ts";
import { ipc } from "../lib/ipc.ts";
import { guard, projectSession, useStore, type Workspace } from "../lib/store.ts";
import { useTransport } from "../lib/transport.ts";
import { restoreDrafts } from "./drafts.ts";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { Inspector } from "./Inspector.tsx";
import { useShortcuts } from "./shortcuts.ts";
import { Toolbar } from "./Toolbar.tsx";
import { Transport } from "./Transport.tsx";

/** What each section is for, said at the top of it. */
const PURPOSE: Record<Workspace, string> = {
  Home: "Start something new, or pick up where you left off.",
  Sounds: "Make one-off sound effects, then save the ones you want to the library.",
  Ambience: "Make long, layered background soundscapes.",
  Music: "Arrange sounds and patterns on tracks to make a finished piece.",
  Audio: "Trim, fade and clean up a recording or a saved sound.",
  Library: "Every sound in this project: find, play, tag and export them.",
  Settings: "How AudioDerg behaves on this computer.",
  Exports: "The files you have exported from this project.",
};

function WorkspaceView({ workspace }: { workspace: Workspace }) {
  if (workspace === "Home") return <Overview />;
  if (workspace === "Settings") return <Settings />;
  if (workspace === "Sounds") return <SoundStudio />;
  if (workspace === "Ambience") return <SynthStudio />;
  if (workspace === "Audio") return <Editor />;
  if (workspace === "Library") return <Library />;
  if (workspace === "Exports") return <Exports />;
  return <MusicStudio />;
}

function Banner() {
  const { error, notice, dismiss, dialog } = useStore();
  const exporting = useExport((s) => s.ids !== null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(dismiss, 2500);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);
  // An open dialog shows its own errors.
  if (dialog || exporting || (!error && !notice)) return null;
  return (
    <div
      role={error ? "alert" : "status"}
      className={`absolute bottom-20 left-1/2 z-20 flex w-[32rem] -translate-x-1/2 items-center gap-3 rounded-full bg-elevated py-1.5 pr-1.5 pl-5 shadow-xl shadow-black/60 ${error ? "text-danger" : "text-text"}`}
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
  const { app, workspace, dialog, run, switching } = useStore();
  useShortcuts();
  const panel = usePanelShown();
  const editing = useInFront();

  useEffect(() => {
    void run(ipc.appState);
  }, [run]);

  useEffect(() => {
    void useTransport.getState().connect();
    void useSfx.getState().connect();
  }, []);

  const project = app?.projectSession;
  useLayoutEffect(() => {
    useEditor.getState().reset();
    useMusic.getState().reset();
    useSynth.getState().reset();
    useFamily.setState(useFamily.getInitialState());
    useExport.setState({ ids: null, history: [], settings: DEFAULTS });
    void useTransport.getState().stop();
    void useLibrary.getState().reset(Boolean(project));
    if (project) void restoreDrafts(project);
    if (project)
      void guard(() =>
        ipc.watchDrops(project, (report) => {
          if (projectSession() === project) void useLibrary.getState().imported(report);
        }),
      );
  }, [project]);
  const exporting = useExport((s) => s.ids !== null);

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
  const musical = workspace === "Music" || workspace === "Ambience";
  const accent = `var(--color-accent-${musical ? "music" : "sfx"})`;
  return (
    <div inert={switching} className="flex h-screen flex-col" style={{ "--accent": accent } as CSSProperties}>
      <Toolbar />
      <Banner />
      <div className="flex min-h-0 flex-1">
        {panel && hasPanel(workspace) && <LibraryPanel />}
        <main aria-label={workspace} className="flex min-w-0 flex-1 flex-col">
          {editing ? (
            <EditingBar editing={editing} />
          ) : (
            app.project && <p className="shrink-0 px-4 pb-1.5 text-text-muted">{PURPOSE[workspace]}</p>
          )}
          <div className="min-h-0 flex-1 overflow-auto">
            <ErrorBoundary key={workspace}>
              <WorkspaceView workspace={workspace} />
            </ErrorBoundary>
          </div>
        </main>
        <ErrorBoundary key={`inspector:${workspace}`}>
          <Inspector />
        </ErrorBoundary>
      </div>
      <Transport />
      {dialog === "new" && <NewProjectDialog />}
      {dialog === "open" && <OpenProjectDialog />}
      {dialog === "saveAs" && <SaveAsDialog />}
      {dialog === "about" && <About />}
      <SoundDialogs />
      <Carrying />
      <ContextMenu />
      {exporting && <ExportDialog />}
    </div>
  );
}
