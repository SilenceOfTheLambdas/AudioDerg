import {
  AudioWaveform,
  House,
  Library,
  type LucideIcon,
  Music,
  Settings as SettingsIcon,
  Share,
  SlidersHorizontal,
  Waves,
} from "lucide-react";
import { useStore, WORKSPACES, type Workspace } from "../lib/store.ts";

const TABS: Record<Workspace, [LucideIcon, string]> = {
  Overview: [House, "Overview"],
  "Sound FX Studio": [SlidersHorizontal, "Sound"],
  "Synth Studio": [Waves, "Synth"],
  "Music Studio": [Music, "Music"],
  "Audio Editor": [AudioWaveform, "Editor"],
  "Asset Library": [Library, "Library"],
  Exports: [Share, "Exports"],
  Settings: [SettingsIcon, "Settings"],
};

/** Labels give way to icons when the window or the interface scale leaves no room. */
export function Navigation() {
  const { workspace, show } = useStore();
  return (
    <nav aria-label="Workspaces" className="flex gap-0.5 rounded-full bg-panel p-1">
      {WORKSPACES.map((name, index) => {
        const [Icon, text] = TABS[name];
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
            <span className={label}>{text}</span>
          </button>
        );
      })}
    </nav>
  );
}
