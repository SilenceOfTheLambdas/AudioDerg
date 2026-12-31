import { Download, FolderOpen, Plus, Redo2, Save, Undo2 } from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { Logo } from "../design-system/Logo.tsx";
import { useEditor } from "../features/editor/store.ts";
import { useSoundSelection, useSynthSelection } from "../features/export/variations.ts";
import { useLibrary } from "../features/library/store.ts";
import { RevokeAgent } from "../features/mcp/Access.tsx";
import { songFrames } from "../features/music/edit.ts";
import { useMusic } from "../features/music/store.ts";
import { useSfx } from "../features/sfx/store.ts";
import { useFamily } from "../features/synth/family.ts";
import { useSynth } from "../features/synth/store.ts";
import { useStore } from "../lib/store.ts";
import { Navigation } from "./Navigation.tsx";
import { exportFocused, focusedAsset } from "./shortcuts.ts";

export function Toolbar() {
  const { app, openDialog, save, workspace } = useStore();
  const project = app?.project;
  const { assetId, past, future, undo, redo } = useEditor();
  const { markedIds } = useLibrary();
  const editing = workspace === "Audio Editor" && assetId !== null;
  const music = useMusic();
  const composing = workspace === "Music Studio";
  const sfx = useSfx();
  const synth = useSynth();
  const family = useFamily();
  // Whose history the two buttons walk through.
  const studio = composing
    ? music
    : workspace === "Synth Studio"
      ? family.designing
        ? family
        : synth
      : workspace === "Sound FX Studio" && sfx.mode === "graph"
        ? sfx
        : null;
  const canUndo = studio ? studio.past.length > 0 : editing && (past[assetId]?.length ?? 0) > 0;
  const canRedo = studio ? studio.future.length > 0 : editing && (future[assetId]?.length ?? 0) > 0;
  const mixable = composing && music.song !== null && songFrames(music.song) > 0;
  const soundSelection = useSoundSelection();
  const synthSelection = useSynthSelection();
  const batch =
    workspace === "Sound FX Studio"
      ? soundSelection
      : workspace === "Synth Studio" && family.designing
        ? synthSelection
        : null;
  const exportable = batch
    ? project && batch.marked.length > 0 && !batch.saving
    : mixable || (workspace === "Asset Library" && markedIds.length > 0) || focusedAsset();
  return (
    <header className="@container shrink-0 px-4">
      <div className="grid h-14 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <div className="flex min-w-0 items-center">
          <Logo size={32} />
          <RevokeAgent />
          <span className="mr-1 ml-3 truncate text-sm font-semibold" title={project?.path}>
            {project?.name ?? "No project"}
          </span>
          <Button
            variant="ghost"
            aria-label="New project"
            title="New project (Ctrl+N)"
            onClick={() => openDialog("new")}
          >
            <Plus size={15} />
          </Button>
          <Button
            variant="ghost"
            aria-label="Open project"
            title="Open project (Ctrl+O)"
            onClick={() => openDialog("open")}
          >
            <FolderOpen size={15} />
          </Button>
          <Button
            variant="ghost"
            aria-label="Save project"
            title="Save project (Ctrl+S). Music, soundscapes and designs in progress are kept with it."
            disabled={!project}
            onClick={() => void save()}
          >
            <Save size={15} />
          </Button>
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
