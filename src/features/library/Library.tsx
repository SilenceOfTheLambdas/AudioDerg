import { Play, Star, Upload } from "lucide-react";
import { useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { inputClass } from "../../design-system/Field.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import type { Asset } from "../../generated/Asset.ts";
import { seconds } from "../../lib/format.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { playAsset, useEditor } from "../editor/store.ts";
import { matches, useLibrary } from "./store.ts";

const selectClass = "h-7 rounded-md border border-control-border bg-bg px-2";

export function openInEditor(id: string) {
  useEditor.getState().open(id);
  useStore.getState().show("Audio Editor");
}

export function AssetRow({ asset }: { asset: Asset }) {
  const { selectedId, select, update } = useLibrary();
  const selected = selectedId === asset.id;
  return (
    <li
      className={`flex items-center gap-2 rounded-md border px-2 py-1 ${selected ? "border-accent-sfx bg-elevated" : "border-border"}`}
    >
      <Button
        variant="ghost"
        aria-label={`${asset.favourite ? "Remove from" : "Add to"} favourites: ${asset.name}`}
        aria-pressed={asset.favourite}
        onClick={() => void update(asset.id, { favourite: !asset.favourite })}
      >
        <Star size={14} className={asset.favourite ? "fill-warning text-warning" : "text-text-muted"} />
      </Button>
      <Button
        variant="ghost"
        aria-label={`Play ${asset.name}`}
        disabled={asset.missing}
        onClick={() => {
          select(asset.id);
          void playAsset(asset);
        }}
      >
        <Play size={14} />
      </Button>
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => select(asset.id)}
        onDoubleClick={() => openInEditor(asset.id)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="w-48 min-w-24 truncate" title={asset.name}>
          {asset.name}
        </span>
        {asset.missing ? (
          <span className="h-8 flex-1 text-warning">File missing</span>
        ) : (
          <span className="h-8 min-w-16 flex-1">
            <Waveform
              target={{ kind: "asset", id: asset.id }}
              revision={JSON.stringify(asset.edits)}
              label=""
              className="pointer-events-none h-8 w-full"
            />
          </span>
        )}
        <span className="w-18 text-right font-mono text-text-muted">{seconds(asset.frames)}</span>
        <span className="w-14 text-text-muted">{asset.channels === 2 ? "Stereo" : "Mono"}</span>
        <span className="w-20 truncate text-text-muted">{asset.origin}</span>
        <span className="hidden w-32 truncate text-text-muted xl:inline">{asset.tags.join(", ")}</span>
      </button>
    </li>
  );
}

function ImportSummary() {
  const report = useLibrary((s) => s.lastImport);
  if (!report?.rejected.length) return null;
  return (
    <div role="alert" className="rounded-md border border-warning px-3 py-2">
      <p className="text-warning">
        Imported {report.imported.length}; {report.rejected.length} could not be imported:
      </p>
      <ul>
        {report.rejected.map((r) => (
          <li key={r.file}>
            {r.file}: {r.reason}
          </li>
        ))}
      </ul>
      <Button onClick={() => useLibrary.setState({ lastImport: null })}>Dismiss</Button>
    </div>
  );
}

export function Library() {
  const project = useStore((s) => s.app?.project);
  const { library, filters, filter, refresh, pickAndImport, importPaths } = useLibrary();
  const [collectionName, setCollectionName] = useState("");
  const [path, setPath] = useState("");
  if (!project) return <p className="p-6 text-text-muted">Open a project to use its library.</p>;
  const shown = library.assets.filter((a) => matches(a, filters));
  const categories = [...new Set(library.assets.map((a) => a.category).filter(Boolean))].sort();
  const collection = library.collections.find((c) => c.id === filters.collection);
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          title="Ctrl+I. Files can also be dropped on the window."
          onClick={() => void pickAndImport()}
        >
          <Upload size={14} /> Import
        </Button>
        <input
          aria-label="Search by name or tag"
          placeholder="Search name or tag"
          value={filters.search}
          onChange={(e) => filter({ search: e.target.value })}
          className={`h-7 w-56! ${inputClass}`}
        />
        <select
          aria-label="Type filter"
          className={selectClass}
          value={filters.kind}
          onChange={(e) => filter({ kind: e.target.value })}
        >
          <option value="">All types</option>
          <option value="sfx">Sound effects</option>
          <option value="music">Music</option>
          <option value="other">Other</option>
        </select>
        <select
          aria-label="Origin filter"
          className={selectClass}
          value={filters.origin}
          onChange={(e) => filter({ origin: e.target.value })}
        >
          <option value="">Any origin</option>
          <option value="procedural">Procedural</option>
          <option value="import">Imported</option>
        </select>
        <select
          aria-label="Category filter"
          className={selectClass}
          value={filters.category}
          onChange={(e) => filter({ category: e.target.value })}
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <Button aria-pressed={filters.favourite} onClick={() => filter({ favourite: !filters.favourite })}>
          <Star size={14} className={filters.favourite ? "fill-warning text-warning" : ""} /> Favourites
        </Button>
        <select
          aria-label="Collection filter"
          className={selectClass}
          value={filters.collection}
          onChange={(e) => filter({ collection: e.target.value })}
        >
          <option value="">All collections</option>
          {library.collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void guard(() => ipc.createCollection(collectionName)).then(async (ok) => {
              if (ok) setCollectionName("");
              await refresh();
            });
          }}
        >
          <input
            aria-label="New collection name"
            placeholder="New collection"
            value={collectionName}
            onChange={(e) => setCollectionName(e.target.value)}
            className={`h-7 w-40! ${inputClass}`}
          />
          <Button type="submit" disabled={!collectionName.trim()}>
            Add
          </Button>
        </form>
        {collection && (
          <Button
            onClick={() => {
              filter({ collection: "" });
              void guard(() => ipc.deleteCollection(collection.id)).then(refresh);
            }}
          >
            Delete collection “{collection.name}” (keeps its sounds)
          </Button>
        )}
        <div className="flex-1" />
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void importPaths([path]).then(() => setPath(""));
          }}
        >
          <input
            aria-label="File path to import"
            placeholder="Or paste a file path"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            className={`h-7 w-64! ${inputClass}`}
          />
          <Button type="submit" disabled={!path.trim()}>
            Import path
          </Button>
        </form>
      </div>
      <ImportSummary />
      {library.orphans > 0 && (
        <div className="flex items-center gap-3 rounded-md border border-warning px-3 py-2">
          <span>{library.orphans} audio file(s) in the project are not listed.</span>
          <Button onClick={() => void guard(ipc.recoverOrphans).then(refresh)}>Recover</Button>
        </div>
      )}
      {shown.length === 0 ? (
        <p className="text-text-muted">
          {library.assets.length === 0
            ? "Nothing here yet. Save a generated sound or import a file."
            : "Nothing matches these filters."}
        </p>
      ) : (
        <ul aria-label="Assets" className="space-y-1">
          {shown.map((asset) => (
            <AssetRow key={asset.id} asset={asset} />
          ))}
        </ul>
      )}
    </div>
  );
}
