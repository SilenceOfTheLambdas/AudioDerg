import { Download, FolderOpen, Plus, Redo2, Save, Settings, Undo2 } from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { useEditor } from "../features/editor/store.ts";
import { useLibrary } from "../features/library/store.ts";
import { songFrames } from "../features/music/edit.ts";
import { useMusic } from "../features/music/store.ts";
import { useStore } from "../lib/store.ts";
import { exportFocused, focusedAsset } from "./shortcuts.ts";

export function Toolbar() {
  const { app, openDialog, save, show, workspace } = useStore();
  const project = app?.project;
  const { assetId, past, future, undo, redo } = useEditor();
  useLibrary((s) => s.selectedId);
  const editing = workspace === "Audio Editor" && assetId !== null;
  const music = useMusic();
  const composing = workspace === "Music Studio";
  const canUndo = composing ? music.past.length > 0 : editing && (past[assetId]?.length ?? 0) > 0;
  const canRedo = composing ? music.future.length > 0 : editing && (future[assetId]?.length ?? 0) > 0;
  const mixable = composing && music.song !== null && songFrames(music.song) > 0;
  const exportable = mixable ? "song" : focusedAsset();
  return (
    <header className="flex h-10 shrink-0 items-center gap-1 border-b border-border bg-panel px-2">
      <span className="max-w-72 truncate px-1 font-semibold" title={project?.path}>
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
        title="Save project (Ctrl+S)"
        disabled={!project}
        onClick={() => void save()}
      >
        <Save size={15} />
      </Button>
      <Button
        variant="ghost"
        aria-label="Undo"
        title="Undo (Ctrl+Z)"
        disabled={!canUndo}
        onClick={() => void (composing ? music.undo() : undo())}
      >
        <Undo2 size={15} />
      </Button>
      <Button
        variant="ghost"
        aria-label="Redo"
        title="Redo (Ctrl+Shift+Z)"
        disabled={!canRedo}
        onClick={() => void (composing ? music.redo() : redo())}
      >
        <Redo2 size={15} />
      </Button>
      <div className="flex-1" />
      <Button
        disabled={!exportable}
        title={exportable ? "Export (Ctrl+E)" : "Nothing selected to export"}
        onClick={exportFocused}
      >
        <Download size={14} /> Export
      </Button>
      <Button variant="ghost" aria-label="Open settings" title="Settings" onClick={() => show("Settings")}>
        <Settings size={15} />
      </Button>
    </header>
  );
}
