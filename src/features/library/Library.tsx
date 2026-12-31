import { Download, Play, Star, Upload } from "lucide-react";
import { useCallback, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { openMenu } from "../../design-system/ContextMenu.tsx";
import { Waveform } from "../../design-system/Waveform.tsx";
import type { Asset } from "../../generated/Asset.ts";
import { seconds } from "../../lib/format.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { playAsset } from "../editor/store.ts";
import { useExport } from "../export/store.ts";
import { assetMenu, openInEditor } from "./menus.ts";
import { matches, useLibrary } from "./store.ts";

export function AssetRow({ asset, selectable = false }: { asset: Asset; selectable?: boolean }) {
  const { selectedId, select, update, markedIds, mark } = useLibrary();
  const selected = selectedId === asset.id;
  return (
    <li
      onContextMenu={(e) => {
        select(asset.id);
        openMenu(e, asset.name, assetMenu(asset));
      }}
      className={`flex items-center gap-1 rounded-xl py-1.5 pr-3 pl-1.5 ${selected ? "bg-elevated" : "hover:bg-panel"}`}
    >
      {selectable && (
        <label className="grid size-8 shrink-0 cursor-pointer place-items-center">
          <input
            type="checkbox"
            aria-label={`Select ${asset.name} for export`}
            disabled={asset.missing}
            checked={markedIds.includes(asset.id)}
            onChange={(e) =>
              mark(e.target.checked ? [...markedIds, asset.id] : markedIds.filter((id) => id !== asset.id))
            }
          />
        </label>
      )}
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
              revision={`${asset.revision}:${JSON.stringify(asset.edits)}`}
              label=""
              color={selected ? undefined : "#7d8189"}
              className="pointer-events-none h-8 w-full"
            />
          </span>
        )}
        <span className="w-18 text-right whitespace-nowrap text-text-muted">{seconds(asset.frames)}</span>
        <span className="w-14 text-text-muted">{asset.channels === 2 ? "Stereo" : "Mono"}</span>
        <span className="w-20 truncate text-text-muted">{asset.origin}</span>
        <span className="hidden w-32 truncate text-text-muted xl:inline">{asset.tags.join(", ")}</span>
      </button>
    </li>
  );
}

/** Rows drawn at a time. A whole large library at once stalls the window. */
const PAGE = 100;

/** Draws more rows as the end of the list comes into view. */
function More({ left, show }: { left: number; show: () => void }) {
  const watch = useCallback(
    (element: HTMLLIElement | null) => {
      if (!element || !("IntersectionObserver" in window)) return;
      const observer = new IntersectionObserver(
        (entries) => entries.some((e) => e.isIntersecting) && show(),
        { rootMargin: "400px" },
      );
      observer.observe(element);
      return () => observer.disconnect();
    },
    [show],
  );
  return (
    <li ref={watch} className="flex justify-center py-1">
      <Button variant="ghost" onClick={show}>
        Show more ({left} left)
      </Button>
    </li>
  );
}

function ImportSummary() {
  const report = useLibrary((s) => s.lastImport);
  if (!report?.rejected.length) return null;
  return (
    <div role="alert" className="rounded-xl bg-warning/10 px-4 py-2">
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
  const { library, filters, filter, refresh, pickAndImport, importPaths, markedIds, mark, restore } =
    useLibrary();
  const [collectionName, setCollectionName] = useState("");
  const [path, setPath] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const showMore = useCallback(() => setLimit((n) => n + PAGE), []);
  if (!project) return <p className="p-6 text-text-muted">Open a project to use its library.</p>;
  const shown = library.assets.filter((a) => matches(a, filters));
  const visible = new Set(shown.filter((a) => !a.missing).map((a) => a.id));
  const hidden = markedIds.filter((id) => !visible.has(id)).length;
  const categories = [...new Set(library.assets.map((a) => a.category).filter(Boolean))].sort();
  const collection = library.collections.find((c) => c.id === filters.collection);
  return (
    <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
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
          className="control w-56"
        />
        <select
          aria-label="Type filter"
          className="control"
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
          className="control"
          value={filters.origin}
          onChange={(e) => filter({ origin: e.target.value })}
        >
          <option value="">Any origin</option>
          <option value="procedural">Procedural</option>
          <option value="import">Imported</option>
        </select>
        <select
          aria-label="Category filter"
          className="control"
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
          className="control"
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
            className="control w-40"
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
            className="control w-64"
          />
          <Button type="submit" disabled={!path.trim()}>
            Import path
          </Button>
        </form>
      </div>
      {library.assets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-text-muted" aria-live="polite">
            {markedIds.length} selected{hidden > 0 && ` (${hidden} hidden by filters)`}
          </span>
          <Button variant="ghost" disabled={!visible.size} onClick={() => mark([...visible])}>
            Select shown
          </Button>
          {markedIds.length > 0 && (
            <Button variant="ghost" onClick={() => mark([])}>
              Clear
            </Button>
          )}
          <Button
            className="ml-auto"
            disabled={!markedIds.length}
            onClick={() => useExport.getState().open(markedIds)}
          >
            <Download size={14} /> Export selected
          </Button>
        </div>
      )}
      <ImportSummary />
      {library.trash.length > 0 && (
        <details className="text-text-muted">
          <summary className="cursor-pointer">Deleted sounds ({library.trash.length})</summary>
          <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
            {library.trash.map((sound) => (
              <li key={sound.id} className="flex items-center gap-2">
                <Button aria-label={`Restore ${sound.name}`} onClick={() => void restore(sound.id)}>
                  Restore
                </Button>
                <span className="truncate text-text">{sound.name}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {library.orphans > 0 && (
        <div className="flex items-center gap-3 rounded-xl bg-warning/10 px-4 py-2">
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
        <ul aria-label="Assets" className="space-y-0.5">
          {shown.slice(0, limit).map((asset) => (
            <AssetRow key={asset.id} asset={asset} selectable />
          ))}
          {shown.length > limit && <More left={shown.length - limit} show={showMore} />}
        </ul>
      )}
    </div>
  );
}
