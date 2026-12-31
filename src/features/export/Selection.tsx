import { Download } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { useStore } from "../../lib/store.ts";
import type { VariationSelection } from "./variations.ts";

type Props = { useSelection: VariationSelection };

export function Mark({ useSelection, index }: Props & { index: number }) {
  const { marked, toggle, saving } = useSelection();
  return (
    <label
      className="grid size-8 shrink-0 cursor-pointer place-items-center"
      title={`Select variation ${index + 1} for export`}
    >
      <input
        type="checkbox"
        aria-label={`Select variation ${index + 1}`}
        disabled={saving}
        checked={marked.includes(index)}
        onChange={() => toggle(index)}
      />
    </label>
  );
}

export function SelectionActions({ useSelection }: Props) {
  const { marked, saved, items, saving, markAll, exportSelected } = useSelection();
  const project = useStore((s) => s.app?.project);
  const count = marked.length;
  const needsSave = marked.some((i) => !saved[i]);
  if (items.length < 2) return null;
  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
      <span aria-live="polite" className="text-text-muted">
        {count} selected
      </span>
      <Button variant="ghost" disabled={saving} onClick={() => markAll(!count)}>
        {count ? "Clear" : "Select all"}
      </Button>
      <Button
        disabled={!project || !count || saving}
        variant={count ? "primary" : "default"}
        title={
          !project
            ? "Open a project to export sounds"
            : "Keep selected sounds in the library and open export settings (Ctrl+E)"
        }
        onClick={() => void exportSelected()}
      >
        <Download size={14} />{" "}
        {saving ? "Saving…" : needsSave || !count ? "Save & export" : "Export selected"}
      </Button>
    </div>
  );
}
