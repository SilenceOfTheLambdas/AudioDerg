import { Download, FolderOpen, Plus, Redo2, Save, Settings, Undo2 } from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { useStore } from "../lib/store.ts";

export function Toolbar() {
  const { app, openDialog, save, show } = useStore();
  const project = app?.project;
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
      <Button variant="ghost" aria-label="Undo" title="Nothing to undo yet" disabled>
        <Undo2 size={15} />
      </Button>
      <Button variant="ghost" aria-label="Redo" title="Nothing to redo yet" disabled>
        <Redo2 size={15} />
      </Button>
      <div className="flex-1" />
      <Button disabled title="Exporting arrives in Milestone 3">
        <Download size={14} /> Export
      </Button>
      <Button variant="ghost" aria-label="Open settings" title="Settings" onClick={() => show("Settings")}>
        <Settings size={15} />
      </Button>
    </header>
  );
}
