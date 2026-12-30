import { Pause, Play, Repeat, Square } from "lucide-react";
import { Button } from "../design-system/Button.tsx";

const WHY = "Playback arrives in Milestone 2";
const CONTROLS = [
  ["Play", Play],
  ["Pause", Pause],
  ["Stop", Square],
  ["Loop", Repeat],
] as const;

export function Transport() {
  return (
    <footer className="flex h-12 shrink-0 items-center gap-1 border-t border-border bg-panel px-3">
      {CONTROLS.map(([label, Icon]) => (
        <Button key={label} variant="ghost" aria-label={label} title={WHY} disabled>
          <Icon size={15} />
        </Button>
      ))}
      <span className="ml-3 font-mono text-text-muted">00:00:00.000</span>
    </footer>
  );
}
