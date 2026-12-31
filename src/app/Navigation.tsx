import {
  AudioWaveform,
  House,
  type LucideIcon,
  Music,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Waves,
} from "lucide-react";
import { useStore, WORKSPACES, type Workspace } from "../lib/store.ts";

const TABS: Record<Exclude<Workspace, "Library" | "Exports">, LucideIcon> = {
  Home: House,
  Sounds: SlidersHorizontal,
  Ambience: Waves,
  Music,
  Audio: AudioWaveform,
  Settings: SettingsIcon,
};

/** Labels give way to icons when the window or the interface scale leaves no room. */
export function Navigation() {
  const { workspace, show } = useStore();
  return (
    <nav aria-label="Workspaces" className="flex gap-0.5 rounded-full bg-panel p-1">
      {WORKSPACES.map((name, index) => {
        if (name === "Library" || name === "Exports") return null;
        const Icon = TABS[name];
        const label = name === "Settings" ? "sr-only" : "hidden @min-[62rem]:inline";
        return (
          <button
            key={name}
            type="button"
            aria-current={name === workspace ? "page" : undefined}
            aria-label={name}
            title={`${name} (Ctrl+${index + 1})`}
            onClick={() => show(name)}
            className="flex h-8 items-center gap-2 rounded-full px-3 text-text-muted hover:text-text aria-[current]:bg-[#34363c] aria-[current]:text-text"
          >
            <Icon size={15} aria-hidden />
            <span className={label}>{name}</span>
          </button>
        );
      })}
    </nav>
  );
}
