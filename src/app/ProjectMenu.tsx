import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../design-system/Button.tsx";
import { focusFirst, MenuItem, menuKeys } from "../design-system/Menu.tsx";
import { ipc } from "../lib/ipc.ts";
import { guard, useStore } from "../lib/store.ts";

const STATES = {
  saved: ["Saved", "text-text-muted", "Changes are saved as you make them."],
  saving: ["Saving…", "text-text-muted", "Writing your changes."],
  failed: ["Not saved", "text-danger", "A change could not be written. Save the project to try again."],
} as const;

/** How many recent projects the menu lists. */
const RECENT = 4;

/** The project's name, whether it is saved, and everything done to it. */
export function ProjectMenu() {
  const { app, saveState, openDialog, save, show, switchProject } = useStore();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLDivElement>(null);
  const project = app?.project;
  const recents = (app?.recents ?? []).filter((r) => !r.missing && r.path !== project?.path).slice(0, RECENT);

  useEffect(() => {
    if (!open) return;
    focusFirst(menu.current);
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.querySelector("button")?.focus();
  };
  const run = (action: () => unknown) => () => {
    close();
    void action();
  };
  const [state, colour, why] = STATES[saveState];

  return (
    <div ref={root} className="relative ml-3 flex min-w-0 items-center gap-2">
      <div ref={trigger} className="flex min-w-0">
        <Button
          variant="ghost"
          aria-label="Project menu"
          aria-haspopup="menu"
          aria-expanded={open}
          title={project?.path ?? "Create or open a project"}
          className="min-w-0 px-2!"
          onClick={() => setOpen(!open)}
        >
          <span className="truncate text-sm font-semibold text-text">{project?.name ?? "No project"}</span>
          <ChevronDown size={14} className="shrink-0" />
        </Button>
      </div>
      {project && (
        <span role="status" aria-label="Save state" title={why} className={`whitespace-nowrap ${colour}`}>
          {state}
        </span>
      )}
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="Project"
          onKeyDown={(e) => menuKeys(e, menu.current, close)}
          className="absolute top-full left-0 z-30 mt-1 w-72 rounded-2xl bg-elevated p-1.5 shadow-xl shadow-black/60"
        >
          <MenuItem label="New project" keys="Ctrl+N" onClick={run(() => openDialog("new"))} />
          <MenuItem label="Open project" keys="Ctrl+O" onClick={run(() => openDialog("open"))} />
          {recents.length > 0 && (
            <fieldset aria-label="Open recent">
              <div aria-hidden className="px-3 pt-2 pb-0.5 text-text-muted">
                Open recent
              </div>
              {recents.map((recent) => (
                <MenuItem
                  key={recent.path}
                  label={recent.name}
                  detail={recent.path}
                  onClick={run(() => switchProject(() => ipc.openProject(recent.path)))}
                />
              ))}
            </fieldset>
          )}
          <hr className="my-1 border-border" />
          <MenuItem label="Save project" keys="Ctrl+S" disabled={!project} onClick={run(save)} />
          <MenuItem
            label="Save project as"
            keys="Ctrl+Shift+S"
            disabled={!project}
            onClick={run(() => openDialog("saveAs"))}
          />
          <MenuItem
            label="Show project folder"
            disabled={!project}
            onClick={run(() => guard(ipc.revealProject))}
          />
          <MenuItem label="All sounds" disabled={!project} onClick={run(() => show("Library"))} />
          <MenuItem label="Export history" disabled={!project} onClick={run(() => show("Exports"))} />
          <hr className="my-1 border-border" />
          <MenuItem
            label="Close project"
            disabled={!project}
            onClick={run(async () => {
              if (await switchProject(ipc.closeProject)) show("Home");
            })}
          />
          <hr className="my-1 border-border" />
          <MenuItem label="About AudioDerg" onClick={run(() => openDialog("about"))} />
        </div>
      )}
    </div>
  );
}
