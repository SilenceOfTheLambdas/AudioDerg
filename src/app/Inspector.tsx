import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { Button } from "../design-system/Button.tsx";
import { EditList } from "../features/editor/EditList.tsx";
import { useEditor } from "../features/editor/store.ts";
import { AssetDetails } from "../features/library/AssetDetails.tsx";
import { useLibrary } from "../features/library/store.ts";
import { ClipDetails, PartDetails } from "../features/music/MusicInspector.tsx";
import { useMusic } from "../features/music/store.ts";
import { GraphInspector } from "../features/sfx/GraphInspector.tsx";
import { useSfx } from "../features/sfx/store.ts";
import { DesignerControls } from "../features/synth/Designer.tsx";
import { SynthInspector } from "../features/synth/SynthInspector.tsx";
import { useStore } from "../lib/store.ts";

function SoundDetails() {
  const { generation, selected, presets } = useSfx();
  const variation = generation?.variations[selected];
  if (!generation || !variation) return null;
  const { request } = generation;
  const rows = [
    ["Preset", presets.find((p) => p.id === request.presetId)?.name ?? request.presetId],
    ["Variation", `${selected + 1} of ${generation.variations.length}`],
    ["Seed", request.seed],
    ["Duration", `${variation.durationSecs.toFixed(2)} s`],
    ["Peak", `${variation.peakDb.toFixed(1)} dBFS`],
    ["Peak guard", variation.limitedDb > 0 ? `−${variation.limitedDb.toFixed(1)} dB` : "Not needed"],
  ];
  return (
    <dl className="space-y-2 overflow-auto px-4 pt-1 pb-4 break-words">
      {rows.map(([term, value]) => (
        <div key={term}>
          <dt className="text-text-muted">{term}</dt>
          <dd className="select-text">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Inspector() {
  const workspace = useStore((s) => s.workspace);
  const designing = useSfx((s) => s.designing) && workspace === "Sounds";
  const hasSound = useSfx((s) => s.generation !== null) && workspace === "Sounds";
  const graph = useSfx((s) => s.mode === "graph") && workspace === "Sounds" && !designing;
  const { app, changeSettings } = useStore();
  const collapsed = app?.settings.inspectorCollapsed ?? false;
  const project = app?.project;
  const editing = useEditor((s) => s.assetId);
  const musicView = useMusic((s) => s.view);
  const picked = useLibrary((s) => s.selectedId);
  const shownId =
    workspace === "Audio" ? editing : workspace === "Library" || workspace === "Home" ? picked : null;
  const asset = useLibrary((s) => s.library.assets.find((a) => a.id === shownId));
  const toggle = (
    <Button
      variant="ghost"
      aria-label={collapsed ? "Show inspector" : "Hide inspector"}
      onClick={() => void changeSettings({ inspectorCollapsed: !collapsed })}
    >
      {collapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
    </Button>
  );
  if (collapsed) {
    return <aside className="mr-2 shrink-0">{toggle}</aside>;
  }
  return (
    <aside
      aria-label="Inspector"
      className="mr-3 flex w-72 shrink-0 flex-col overflow-hidden rounded-2xl bg-panel"
    >
      <div className="flex items-center justify-between pt-2 pr-2 pl-4">
        <h2 className="font-semibold">Inspector</h2>
        {toggle}
      </div>
      {designing ? (
        <DesignerControls />
      ) : graph ? (
        <GraphInspector />
      ) : workspace === "Ambience" ? (
        <SynthInspector />
      ) : workspace === "Music" && project ? (
        musicView === "patterns" ? (
          <PartDetails />
        ) : (
          <ClipDetails />
        )
      ) : asset ? (
        <div key={asset.id} className="space-y-3 overflow-auto px-4 pt-1 pb-4">
          {workspace === "Audio" && <EditList asset={asset} />}
          <AssetDetails asset={asset} />
        </div>
      ) : hasSound ? (
        <SoundDetails />
      ) : project ? (
        <dl className="space-y-2 overflow-auto px-4 pt-1 pb-4 break-words">
          <dt className="text-text-muted">Project</dt>
          <dd className="select-text">{project.name}</dd>
          <dt className="text-text-muted">Folder</dt>
          <dd className="select-text">{project.path}</dd>
          <dt className="text-text-muted">Created</dt>
          <dd>{project.createdAt.slice(0, 10)}</dd>
        </dl>
      ) : (
        <p className="px-4 pt-1 pb-4 text-text-muted">Nothing selected.</p>
      )}
    </aside>
  );
}
