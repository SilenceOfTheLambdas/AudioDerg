import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { useStore } from "../lib/store.ts";

export function Inspector() {
  const { app, changeSettings } = useStore();
  const collapsed = app?.settings.inspectorCollapsed ?? false;
  const project = app?.project;
  const toggle = (
    <Button
      variant="ghost"
      aria-label={collapsed ? "Show inspector" : "Hide inspector"}
      onClick={() => void changeSettings({ inspectorCollapsed: !collapsed })}
    >
      {collapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
    </Button>
  );
  if (collapsed) {
    return <aside className="shrink-0 border-l border-border bg-panel p-1.5">{toggle}</aside>;
  }
  return (
    <aside aria-label="Inspector" className="flex w-70 shrink-0 flex-col border-l border-border bg-panel">
      <div className="flex items-center justify-between border-b border-border py-1.5 pr-1.5 pl-3">
        <h2 className="font-semibold">Inspector</h2>
        {toggle}
      </div>
      {project ? (
        <dl className="space-y-2 overflow-auto p-3 break-words">
          <dt className="text-text-muted">Project</dt>
          <dd className="select-text">{project.name}</dd>
          <dt className="text-text-muted">Folder</dt>
          <dd className="select-text">{project.path}</dd>
          <dt className="text-text-muted">Created</dt>
          <dd className="font-mono">{project.createdAt.slice(0, 10)}</dd>
        </dl>
      ) : (
        <p className="p-3 text-text-muted">Nothing selected.</p>
      )}
    </aside>
  );
}
