import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import type { Asset } from "../../generated/Asset.ts";
import type { AssetKind } from "../../generated/AssetKind.ts";
import type { AssetUsage } from "../../generated/AssetUsage.ts";
import { seconds } from "../../lib/format.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { useExport } from "../export/store.ts";
import { useSfx } from "../sfx/store.ts";
import { openInEditor } from "./Library.tsx";
import { useLibrary } from "./store.ts";
import { Versions } from "./Versions.tsx";

/** A text field that saves when left or on Enter. */
function Saved({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="block text-text-muted">
      {label}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && onSave(draft)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="control mt-0.5 w-full"
      />
    </label>
  );
}

function describe({ clips, tracks, patterns }: AssetUsage) {
  const uses = [
    clips > 0 && `${clips === 1 ? "a clip" : `${clips} clips`} on ${tracks.join(", ")}`,
    patterns.length > 0 && `a pad in ${patterns.map((name) => `pattern ${name}`).join(", ")}`,
  ].filter(Boolean);
  if (uses.length === 0) return "Not used in the music. It can be restored from Deleted sounds.";
  return `Also removes ${uses.join(" and ")}. Restoring it from Deleted sounds puts them back.`;
}

export function AssetDetails({ asset }: { asset: Asset }) {
  const { library, update, remove, relink } = useLibrary();
  const workspace = useStore((s) => s.workspace);
  /** Where the sound is used, once deletion has been asked for. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const askToDelete = () => void guard(async () => setConfirming(describe(await ipc.assetUsage(asset.id))));
  const save = (changes: Parameters<typeof update>[1]) => void update(asset.id, changes);
  const facts = [
    ["Duration", seconds(asset.frames)],
    [
      "File",
      `${asset.format.toUpperCase()}, ${asset.sampleRate} Hz, ${asset.channels === 2 ? "stereo" : "mono"}`,
    ],
    ["Origin", asset.originalFilename ? `Imported from ${asset.originalFilename}` : asset.origin],
    ...(asset.request ? [["Seed", `${asset.request.seed}, variation ${(asset.variation ?? 0) + 1}`]] : []),
    ["Created", asset.createdAt.slice(0, 10)],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {asset.missing && (
          <Button variant="primary" onClick={() => void relink(asset.id)}>
            Relink file
          </Button>
        )}
        {workspace !== "Audio" && (
          <Button disabled={asset.missing} onClick={() => openInEditor(asset.id)}>
            Edit
          </Button>
        )}
        <Button disabled={asset.missing} onClick={() => useExport.getState().open([asset.id])}>
          Export
        </Button>
        {asset.request && (
          <>
            <Button disabled={asset.missing} onClick={() => void useSfx.getState().openAsset(asset)}>
              Open in Sounds
            </Button>
            {!asset.request.graph && !asset.request.layers && (
              <Button onClick={() => void useSfx.getState().varyAgain(asset)}>Vary again</Button>
            )}
          </>
        )}
      </div>
      <Saved label="Name" value={asset.name} onSave={(name) => save({ name })} />
      <label className="block text-text-muted">
        Type
        <select
          value={asset.kind}
          onChange={(e) => save({ kind: e.target.value as AssetKind })}
          className="control mt-0.5 w-full"
        >
          <option value="sfx">Sound effect</option>
          <option value="music">Music</option>
          <option value="other">Other</option>
        </select>
      </label>
      <Saved label="Category" value={asset.category} onSave={(category) => save({ category })} />
      <Saved
        label="Tags, separated by commas"
        value={asset.tags.join(", ")}
        onSave={(tags) => save({ tags: tags.split(",") })}
      />
      {library.collections.length > 0 && (
        <fieldset>
          <legend className="text-text-muted">Collections</legend>
          {library.collections.map((c) => (
            <label key={c.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={asset.collections.includes(c.id)}
                onChange={(e) =>
                  save({
                    collections: e.target.checked
                      ? [...asset.collections, c.id]
                      : asset.collections.filter((id) => id !== c.id),
                  })
                }
              />
              {c.name}
            </label>
          ))}
        </fieldset>
      )}
      <Versions asset={asset} />
      <dl className="space-y-1 break-words">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt className="text-text-muted">{term}</dt>
            <dd className="select-text">{value}</dd>
          </div>
        ))}
      </dl>
      <Saved label="Licence" value={asset.licence} onSave={(licence) => save({ licence })} />
      <Saved label="Attribution" value={asset.attribution} onSave={(attribution) => save({ attribution })} />
      <Saved label="Licence link" value={asset.licenceUrl} onSave={(licenceUrl) => save({ licenceUrl })} />
      <Saved label="Usage note" value={asset.termsNote} onSave={(termsNote) => save({ termsNote })} />
      <Button
        onClick={() => {
          if (confirming === null) return askToDelete();
          void remove(asset.id);
        }}
        onBlur={() => setConfirming(null)}
      >
        {confirming === null ? "Delete" : "Confirm delete"}
      </Button>
      {confirming !== null && (
        <p role="status" className="text-warning">
          {confirming}
        </p>
      )}
    </div>
  );
}
