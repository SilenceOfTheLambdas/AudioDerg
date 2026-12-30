import { X } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { inputClass } from "../../design-system/Field.tsx";
import type { Asset } from "../../generated/Asset.ts";
import type { EditOp } from "../../generated/EditOp.ts";
import { RATE, seconds } from "../../lib/format.ts";
import { useEditor } from "./store.ts";

/** The one number each operation lets you change afterwards. */
function amount(op: EditOp): { label: string; value: number; with: (v: number) => EditOp } | null {
  if (op.op === "gain") return { label: "dB", value: op.db, with: (db) => ({ ...op, db }) };
  if (op.op === "normalize")
    return { label: "dBFS", value: op.peakDb, with: (peakDb) => ({ ...op, peakDb }) };
  if (op.op === "fadeIn" || op.op === "fadeOut") {
    return {
      label: "ms",
      value: Math.round((op.frames / RATE) * 1000),
      with: (ms) => ({ ...op, frames: Math.max(0, Math.round((ms / 1000) * RATE)) }),
    };
  }
  return null;
}

const NAMES = {
  trim: "Trim",
  gain: "Gain",
  fadeIn: "Fade in",
  fadeOut: "Fade out",
  reverse: "Reverse",
  normalize: "Normalise",
};

export function EditList({ asset }: { asset: Asset }) {
  const setEdits = useEditor((s) => s.setEdits);
  return (
    <section aria-label="Edits" className="space-y-1">
      <h3 className="font-semibold">Edits</h3>
      {asset.edits.length === 0 && <p className="text-text-muted">None. The source file is never changed.</p>}
      <ol className="space-y-1">
        {asset.edits.map((op, index) => {
          const field = amount(op);
          const replace = (next: EditOp) =>
            void setEdits(asset.edits.map((o, i) => (i === index ? next : o)));
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: order is identity here
            <li key={`${index}-${JSON.stringify(op)}`} className="flex items-center gap-2">
              <span className="flex-1">
                {NAMES[op.op]}
                {op.op === "trim" && (
                  <span className="font-mono text-text-muted">
                    {" "}
                    {seconds(op.start)} to {seconds(op.end)}
                  </span>
                )}
              </span>
              {field && (
                <>
                  <input
                    type="number"
                    aria-label={`${NAMES[op.op]} ${field.label}`}
                    defaultValue={field.value}
                    onBlur={(e) =>
                      Number(e.target.value) !== field.value && replace(field.with(Number(e.target.value)))
                    }
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    className={`h-7 w-18! font-mono ${inputClass}`}
                  />
                  <span className="w-8 text-text-muted">{field.label}</span>
                </>
              )}
              <Button
                variant="ghost"
                aria-label={`Remove ${NAMES[op.op]}`}
                onClick={() => void setEdits(asset.edits.filter((_, i) => i !== index))}
              >
                <X size={14} />
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
