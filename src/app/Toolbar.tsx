import { Download, FolderOpen, Plus, Redo2, Save, Settings, Undo2 } from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { useEditor } from "../features/editor/store.ts";
import { useExport } from "../features/export/store.ts";
import { useLibrary } from "../features/library/store.ts";
import { useStore } from "../lib/store.ts";
import { focusedAsset } from "./shortcuts.ts";

export function Toolbar() {
  const { app, openDialog, save, show, workspace } = useStore();
  const project = app?.project;
  const { assetId, past, future, undo, redo } = useEditor();
  useLibrary((s) => s.selectedId);
  const editing = workspace === "Audio Editor" && assetId !== null;
  const canUndo = editing && (past[assetId]?.length ?? 0) > 0;
  const canRedo = editing && (future[assetId]?.length ?? 0) > 0;
  const exportable = focusedAsset();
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
        onClick={() => void undo()}
      >
        <Undo2 size={15} />
      </Button>
      <Button
        variant="ghost"
        aria-label="Redo"
        title="Redo (Ctrl+Shift+Z)"
        disabled={!canRedo}
        onClick={() => void redo()}
      >
        <Redo2 size={15} />
      </Button>
      <div className="flex-1" />
      <Button
        disabled={!exportable}
        title={exportable ? "Export (Ctrl+E)" : "Select a sound in the library to export it"}
        onClick={() => exportable && useExport.getState().open([exportable])}
      >
        <Download size={14} /> Export
      </Button>
      <Button variant="ghost" aria-label="Open settings" title="Settings" onClick={() => show("Settings")}>
        <Settings size={15} />
      </Button>
    </header>
  );
}
