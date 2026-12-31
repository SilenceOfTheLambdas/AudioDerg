import { ChevronDown } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "../design-system/Button.tsx";
import { ipc } from "../lib/ipc.ts";
import { guard, useStore } from "../lib/store.ts";

const STATES = {
  saved: ["Saved", "text-text-muted", "Changes are saved as you make them."],
  saving: ["Saving…", "text-text-muted", "Writing your changes."],
  failed: ["Not saved", "text-danger", "A change could not be written. Save the project to try again."],
} as const;

/** How many recent projects the menu lists. */
const RECENT = 4;

function Item(props: {
  label: string;
  keys?: string;
  disabled?: boolean;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-label={props.label}
      title={props.detail}
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex w-full items-center justify-between gap-6 rounded-lg px-3 py-1.5 text-left hover:enabled:bg-panel focus:bg-panel disabled:opacity-40"
    >
      <span className="truncate">{props.label}</span>
      {props.keys && (
        <span aria-hidden className="text-text-muted">
          {props.keys}
        </span>
      )}
    </button>
  );
}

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
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]:enabled')?.focus();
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
  const onKey = (event: KeyboardEvent) => {
    // The menu keeps its own keys; app shortcuts stay out of it.
    if (!event.ctrlKey) event.nativeEvent.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      return close();
    }
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items[(to + items.length) % items.length]?.focus();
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
          onKeyDown={onKey}
          className="absolute top-full left-0 z-30 mt-1 w-72 rounded-2xl bg-elevated p-1.5 shadow-xl shadow-black/60"
        >
          <Item label="New project" keys="Ctrl+N" onClick={run(() => openDialog("new"))} />
          <Item label="Open project" keys="Ctrl+O" onClick={run(() => openDialog("open"))} />
          {recents.length > 0 && (
            <fieldset aria-label="Open recent">
              <div aria-hidden className="px-3 pt-2 pb-0.5 text-text-muted">
                Open recent
              </div>
              {recents.map((recent) => (
                <Item
                  key={recent.path}
                  label={recent.name}
                  detail={recent.path}
                  onClick={run(() => switchProject(() => ipc.openProject(recent.path)))}
                />
              ))}
            </fieldset>
          )}
          <hr className="my-1 border-border" />
          <Item label="Save project" keys="Ctrl+S" disabled={!project} onClick={run(save)} />
          <Item
            label="Save project as"
            keys="Ctrl+Shift+S"
            disabled={!project}
            onClick={run(() => openDialog("saveAs"))}
          />
          <Item
            label="Show project folder"
            disabled={!project}
            onClick={run(() => guard(ipc.revealProject))}
          />
          <Item label="All sounds" disabled={!project} onClick={run(() => show("Library"))} />
          <Item label="Export history" disabled={!project} onClick={run(() => show("Exports"))} />
          <hr className="my-1 border-border" />
          <Item
            label="Close project"
            disabled={!project}
            onClick={run(async () => {
              if (await switchProject(ipc.closeProject)) show("Home");
            })}
          />
        </div>
      )}
    </div>
  );
}
