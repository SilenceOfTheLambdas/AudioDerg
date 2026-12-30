import {
  AudioWaveform,
  House,
  Library,
  type LucideIcon,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Share,
  Sparkles,
} from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { useLibrary } from "../features/library/store.ts";
import { useStore, WORKSPACES, type Workspace } from "../lib/store.ts";

const ICONS: Record<Workspace, LucideIcon> = {
  Overview: House,
  "Sound FX Studio": Sparkles,
  "Music Studio": Music,
  "Audio Editor": AudioWaveform,
  "Asset Library": Library,
  Exports: Share,
  Settings,
};

export function Sidebar() {
  const { app, workspace, show, changeSettings } = useStore();
  const collapsed = app?.settings.sidebarCollapsed ?? false;
  const { library, filters, filter } = useLibrary();
  return (
    <nav
      aria-label="Workspaces"
      className={`flex shrink-0 flex-col gap-0.5 border-r border-border bg-panel p-1.5 ${collapsed ? "w-12" : "w-50"}`}
    >
      {WORKSPACES.map((name, index) => {
        const Icon = ICONS[name];
        const current = name === workspace;
        const accent = name === "Music Studio" ? "text-accent-music" : "text-accent-sfx";
        return (
          <button
            key={name}
            type="button"
            aria-current={current ? "page" : undefined}
            aria-label={name}
            title={`${name} (Ctrl+${index + 1})`}
            onClick={() => show(name)}
            className={`flex h-8 items-center gap-2 rounded-md px-2 text-left ${current ? "bg-elevated" : "text-text-muted hover:bg-elevated hover:text-text"}`}
          >
            <Icon size={16} className={`shrink-0 ${current ? accent : ""}`} />
            {!collapsed && <span className="truncate">{name}</span>}
          </button>
        );
      })}
      {!collapsed && library.collections.length > 0 && (
        <div className="mt-2 min-h-0 overflow-auto border-t border-border pt-2">
          <h2 className="px-2 pb-1 text-text-muted">Collections</h2>
          {library.collections.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                filter({ collection: c.id });
                show("Asset Library");
              }}
              className={`block h-7 w-full truncate rounded-md px-2 text-left hover:bg-elevated ${filters.collection === c.id ? "bg-elevated" : "text-text-muted"}`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
      <div className="flex-1" />
      <Button
        variant="ghost"
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        onClick={() => void changeSettings({ sidebarCollapsed: !collapsed })}
      >
        {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
      </Button>
    </nav>
  );
}
