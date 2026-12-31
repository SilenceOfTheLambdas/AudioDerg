import { Download, PanelLeft, Redo2, Undo2 } from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { Logo } from "../design-system/Logo.tsx";
import { useEditor } from "../features/editor/store.ts";
import { useSoundSelection, useSynthSelection } from "../features/export/variations.ts";
import { hasPanel, togglePanel, usePanelShown } from "../features/library/panel.ts";
import { useLibrary } from "../features/library/store.ts";
import { RevokeAgent } from "../features/mcp/Access.tsx";
import { songFrames } from "../features/music/edit.ts";
import { useMusic } from "../features/music/store.ts";
import { useSfx } from "../features/sfx/store.ts";
import { useFamily } from "../features/synth/family.ts";
import { useSynth } from "../features/synth/store.ts";
import { useStore } from "../lib/store.ts";
import { Navigation } from "./Navigation.tsx";
import { ProjectMenu } from "./ProjectMenu.tsx";
import { exportFocused, focusedAsset } from "./shortcuts.ts";

export function Toolbar() {
  const { app, workspace } = useStore();
  const library = usePanelShown();
  const project = app?.project;
  const { assetId, past, future, undo, redo } = useEditor();
  const { markedIds } = useLibrary();
  const editing = workspace === "Audio" && assetId !== null;
  const music = useMusic();
  const composing = workspace === "Music";
  const sfx = useSfx();
  const synth = useSynth();
  const family = useFamily();
  // Whose history the two buttons walk through.
  const designing = workspace === "Sounds" && sfx.designing;
  const studio = composing
    ? music
    : workspace === "Ambience"
      ? synth
      : designing
        ? family
        : workspace === "Sounds" && sfx.mode === "graph"
          ? sfx
          : null;
  const canUndo = studio ? studio.past.length > 0 : editing && (past[assetId]?.length ?? 0) > 0;
  const canRedo = studio ? studio.future.length > 0 : editing && (future[assetId]?.length ?? 0) > 0;
  const mixable = composing && music.song !== null && songFrames(music.song) > 0;
  const soundSelection = useSoundSelection();
  const synthSelection = useSynthSelection();
  const batch = designing ? synthSelection : workspace === "Sounds" ? soundSelection : null;
  const exportable = batch
    ? project && batch.marked.length > 0 && !batch.saving
    : mixable || (workspace === "Library" && markedIds.length > 0) || focusedAsset();
  return (
    <header className="@container shrink-0 px-4">
      <div className="grid h-14 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <div className="flex min-w-0 items-center">
          <Logo size={32} />
          <RevokeAgent />
          <ProjectMenu />
          {hasPanel(workspace) && (
            <Button
              variant="ghost"
              aria-label="Library panel"
              aria-pressed={library}
              title="Show or hide the library (Ctrl+B)"
              onClick={togglePanel}
            >
              <PanelLeft size={15} />
            </Button>
          )}
        </div>
        <Navigation />
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={() => void (studio ? studio.undo() : undo())}
          >
            <Undo2 size={15} />
          </Button>
          <Button
            variant="ghost"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!canRedo}
            onClick={() => void (studio ? studio.redo() : redo())}
          >
            <Redo2 size={15} />
          </Button>
          <Button
            variant="primary"
            className="ml-2 px-4"
            disabled={!exportable}
            title={
              exportable
                ? batch
                  ? "Save selected sounds and open export settings (Ctrl+E)"
                  : "Export (Ctrl+E)"
                : "Nothing selected to export"
            }
            onClick={exportFocused}
          >
            <Download size={14} /> Export
          </Button>
        </div>
      </div>
    </header>
  );
}
