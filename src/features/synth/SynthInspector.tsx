import { Range } from "../../design-system/Range.tsx";
import { DesignerControls } from "./Designer.tsx";
import { useFamily } from "./family.ts";
import { ROLE_NAMES } from "./SynthStudio.tsx";
import { useSynth } from "./store.ts";

const CORNERS = ["Dark and still", "Bright and still", "Dark and moving", "Bright and moving"];

/** The picked layer: the sounds on its pad and how it behaves. */
export function SynthInspector() {
  const { scene, role, presets, layer } = useSynth();
  const designing = useFamily((s) => s.designing);
  if (designing) return <DesignerControls />;
  const picked = scene?.layers.find((l) => l.role === role);
  if (!picked) return <p className="px-4 pt-1 pb-4 text-text-muted">Nothing selected.</p>;
  const amounts = [
    ["How busy", "density", "How many notes it plays"],
    ["Joins at", "joins", "The height of the journey where it comes in; 0 is always there"],
  ] as const;
  return (
    <div className="space-y-3 overflow-auto px-4 pt-1 pb-4">
      <h3 className="font-semibold">{ROLE_NAMES[picked.role]}</h3>
      {amounts.map(([text, field, hint]) => (
        <label key={field} className="block text-text-muted" title={hint}>
          <span className="flex justify-between">
            {text} <span>{Math.round(picked[field] * 100)}%</span>
          </span>
          <Range
            aria-label={text}
            min={0}
            max={100}
            value={Math.round(picked[field] * 100)}
            onChange={(e) =>
              void layer(picked.role, { [field]: Number(e.target.value) / 100 }, `${field}-${picked.role}`)
            }
            className="w-full"
          />
        </label>
      ))}
      <h4 className="pt-1 text-text-muted">Sounds on the pad</h4>
      {CORNERS.map((text, i) => (
        <label key={text} className="block text-text-muted">
          {text}
          <select
            className="control w-full"
            value={picked.corners[i]}
            onChange={(e) => {
              const corners = [...picked.corners] as typeof picked.corners;
              corners[i] = e.target.value;
              void layer(picked.role, { corners });
            }}
          >
            {presets.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
