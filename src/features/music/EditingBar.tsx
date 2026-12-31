import { ArrowLeft } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { useLibrary } from "../library/store.ts";
import { soundState, useSfx } from "../sfx/store.ts";
import type { Editing } from "./editing.ts";
import { backToTimeline, moveFollowing } from "./openClip.ts";
import { useMusic } from "./store.ts";

/** Says which clip's sound is open, and leads back to it. */
export function EditingBar({ editing }: { editing: Editing }) {
  const track = useMusic((m) => m.song?.tracks.find((t) => t.id === editing.trackId)?.name);
  const pattern = useMusic((m) => m.song?.patterns.find((p) => p.id === editing.sourceId)?.name);
  const asset = useLibrary((s) => s.library.assets.find((a) => a.id === editing.sourceId)?.name);
  const unsaved = useSfx((s) => editing.kind === "sound" && soundState(s) === "changed");
  const name = editing.kind === "pattern" ? `pattern ${pattern}` : `“${asset}”`;
  return (
    <section
      aria-label="Editing a clip"
      className="mx-4 mb-1.5 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-elevated py-1 pr-1 pl-3"
    >
      <span className="font-semibold">
        Editing {name}
        {track && ` from track ${track}`}
      </span>
      <span className="text-text-muted">
        {unsaved
          ? "Save to update the clip."
          : editing.short.length > 0 && "The next clip is in the way of the longer sound."}
      </span>
      <div className="flex-1" />
      {editing.short.length > 0 && (
        <Button
          title="Later clips on the track move along. Undo in Music puts them back."
          onClick={() => void moveFollowing()}
        >
          Move what follows
        </Button>
      )}
      <Button variant="primary" onClick={backToTimeline}>
        <ArrowLeft size={14} /> Back to timeline
      </Button>
    </section>
  );
}
