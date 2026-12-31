import { Maximize2, PanelLeftClose, Play, Star } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { type MenuEntry, openMenu } from "../../design-system/ContextMenu.tsx";
import type { Asset } from "../../generated/Asset.ts";
import { RATE, seconds } from "../../lib/format.ts";
import { useStore } from "../../lib/store.ts";
import { useTransport } from "../../lib/transport.ts";
import { playAsset } from "../editor/store.ts";
import { useMusic } from "../music/store.ts";
import { CATEGORIES } from "../sfx/categories.ts";
import { useSfx } from "../sfx/store.ts";
import { type Carried, carry, place, useCarry } from "./dragging.ts";
import { assetMenu, builtinMenu, openBuiltinInSounds, openInEditor } from "./menus.ts";
import { togglePanel } from "./panel.ts";
import { useLibrary } from "./store.ts";

/** Rows drawn at a time, so that a large library does not stall the window. */
const PAGE = 100;

/** Double-click or Enter: use the sound in whatever section is open. */
async function use(item: Carried) {
  const { workspace } = useStore.getState();
  const { library, addBuiltin } = useLibrary.getState();
  const asset = item.kind === "asset" ? library.assets.find((a) => a.id === item.id) : undefined;
  if (workspace === "Music") {
    const { song, trackId } = useMusic.getState();
    const track = song?.tracks.find((t) => t.id === trackId) ?? song?.tracks[0];
    return place(item, { trackId: track?.id ?? null });
  }
  if (workspace === "Sounds") {
    if (item.kind === "builtin") return openBuiltinInSounds(item.id);
    if (asset?.request) return useSfx.getState().openAsset(asset);
  }
  const chosen = asset ?? (await addBuiltin(item.id));
  if (chosen) openInEditor(chosen.id);
}

function Row(props: {
  item: Carried;
  detail?: string;
  selected?: boolean;
  missing?: boolean;
  onPlay: () => void;
  onSelect?: () => void;
  menu: () => MenuEntry[];
  children?: React.ReactNode;
}) {
  const { item } = props;
  /** A drag ends in a click on the row it started on, which is not one. */
  const dragged = useRef(false);
  return (
    <li
      onContextMenu={(e) => {
        props.onSelect?.();
        openMenu(e, item.name, props.menu());
      }}
      className={`flex items-center gap-0.5 rounded-lg pr-1 ${props.selected ? "bg-elevated" : "hover:bg-elevated/60"}`}
    >
      <Button
        variant="ghost"
        aria-label={`Play ${item.name}`}
        className="h-7! min-w-7! px-1!"
        disabled={props.missing}
        onClick={props.onPlay}
      >
        <Play size={12} />
      </Button>
      <button
        type="button"
        aria-pressed={props.selected}
        disabled={props.missing}
        title={`${item.name}. Drag onto a track, or double-click to use it.`}
        className="flex min-w-0 flex-1 cursor-grab touch-none items-center gap-2 py-1 text-left disabled:opacity-40"
        onPointerDown={(e) => {
          dragged.current = false;
          carry(e, item, () => {
            dragged.current = true;
          });
        }}
        onClick={() => {
          if (!dragged.current) props.onSelect?.();
        }}
        onDoubleClick={() => void use(item)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          e.stopPropagation();
          void use(item);
        }}
      >
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        {props.detail && <span className="text-text-muted">{props.detail}</span>}
      </button>
      {props.children}
    </li>
  );
}

function Mine({ assets }: { assets: Asset[] }) {
  const { selectedId, select, update } = useLibrary();
  const [limit, setLimit] = useState(PAGE);
  return (
    <ul aria-label="My sounds">
      {assets.slice(0, limit).map((asset) => (
        <Row
          key={asset.id}
          item={{ kind: "asset", id: asset.id, name: asset.name, frames: asset.frames }}
          detail={seconds(asset.frames)}
          selected={selectedId === asset.id}
          missing={asset.missing}
          menu={() => assetMenu(asset)}
          onSelect={() => select(asset.id)}
          onPlay={() => {
            select(asset.id);
            void playAsset(asset);
          }}
        >
          <Button
            variant="ghost"
            aria-label={`${asset.favourite ? "Remove from" : "Add to"} favourites: ${asset.name}`}
            aria-pressed={asset.favourite}
            className="h-7! min-w-7! px-1!"
            onClick={() => void update(asset.id, { favourite: !asset.favourite })}
          >
            <Star size={12} className={asset.favourite ? "fill-warning text-warning" : "text-text-muted"} />
          </Button>
        </Row>
      ))}
      {assets.length > limit && (
        <li className="flex justify-center">
          <Button variant="ghost" onClick={() => setLimit(limit + PAGE)}>
            Show more ({assets.length - limit} left)
          </Button>
        </li>
      )}
    </ul>
  );
}

/** The library beside the work: the project's sounds and the built-in ones. */
export function LibraryPanel() {
  const project = useStore((s) => s.app?.project);
  const assets = useLibrary((s) => s.library.assets);
  const presets = useSfx((s) => s.presets);
  const [search, setSearch] = useState("");
  const [favourites, setFavourites] = useState(false);
  const wanted = search.trim().toLowerCase();
  const has = (...texts: string[]) => !wanted || texts.some((t) => t.toLowerCase().includes(wanted));
  const mine = assets.filter((a) => (!favourites || a.favourite) && has(a.name, ...a.tags));
  const builtIn = favourites ? [] : presets.filter((p) => has(p.name, CATEGORIES[p.category] ?? p.category));
  return (
    <aside
      aria-label="Library panel"
      className="ml-2 flex w-60 shrink-0 flex-col gap-2 rounded-2xl bg-panel p-2"
    >
      <div className="flex items-center gap-1">
        <h2 className="flex-1 pl-2 font-semibold">Library</h2>
        <Button
          variant="ghost"
          aria-label="Open the full library"
          title="Full library: import, tags, collections and export"
          className="h-7! min-w-7! px-1!"
          onClick={() => useStore.getState().show("Library")}
        >
          <Maximize2 size={13} />
        </Button>
        <Button
          variant="ghost"
          aria-label="Hide library"
          title="Hide library (Ctrl+B)"
          className="h-7! min-w-7! px-1!"
          onClick={togglePanel}
        >
          <PanelLeftClose size={14} />
        </Button>
      </div>
      <div className="flex gap-1">
        <input
          aria-label="Search sounds"
          placeholder="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="control min-w-0 flex-1 bg-elevated"
        />
        <Button
          aria-label="Favourites only"
          aria-pressed={favourites}
          className="px-2!"
          onClick={() => setFavourites(!favourites)}
        >
          <Star size={13} className={favourites ? "fill-warning text-warning" : ""} />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <details open>
          <summary className="cursor-pointer py-1 pl-1 text-text-muted">My sounds ({mine.length})</summary>
          {mine.length === 0 ? (
            <p className="px-2 pb-2 text-text-muted">
              {!project
                ? "Open a project to see its sounds."
                : assets.length === 0
                  ? "Nothing yet. Sounds you save or import appear here."
                  : "Nothing matches."}
            </p>
          ) : (
            <Mine assets={mine} />
          )}
        </details>
        {!favourites && (
          <details open>
            <summary className="cursor-pointer py-1 pl-1 text-text-muted">
              Built-in ({builtIn.length})
            </summary>
            {[...new Set(builtIn.map((p) => p.category))].map((category) => (
              <ul key={category} aria-label={`Built-in ${CATEGORIES[category] ?? category}`}>
                <li aria-hidden className="pt-1 pl-2 text-xs text-text-muted">
                  {CATEGORIES[category] ?? category}
                </li>
                {builtIn
                  .filter((p) => p.category === category)
                  .map((p) => (
                    <Row
                      key={p.id}
                      item={{
                        kind: "builtin",
                        id: p.id,
                        name: p.name,
                        frames: Math.round(p.durationSecs * RATE),
                      }}
                      menu={() =>
                        builtinMenu({
                          kind: "builtin",
                          id: p.id,
                          name: p.name,
                          frames: Math.round(p.durationSecs * RATE),
                        })
                      }
                      onPlay={() => void useTransport.getState().play({ kind: "preset", id: p.id })}
                    />
                  ))}
              </ul>
            ))}
          </details>
        )}
      </div>
    </aside>
  );
}

/** The sound being carried, following the pointer. */
export function Carrying() {
  const { carried, x, y, landing } = useCarry();
  if (!carried) return null;
  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed z-50 rounded-lg bg-elevated px-3 py-1 shadow-xl shadow-black/60 ${landing && !landing.free ? "text-warning" : ""}`}
      style={{ left: x + 12, top: y + 12 }}
    >
      {carried.name}
      {landing && !landing.free && " · occupied"}
    </div>
  );
}
