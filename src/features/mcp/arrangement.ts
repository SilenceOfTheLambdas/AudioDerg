// An agent's arrangement changes are ordinary edits: seen at once, saved, and
// undone with Ctrl+Z like the user's own.
import type { Song } from "../../generated/Song.ts";
import type { SongClip } from "../../generated/SongClip.ts";
import { RATE } from "../../lib/format.ts";
import type { McpCall } from "../../lib/ipc.ts";
import { useLibrary } from "../library/store.ts";
import {
  addTrack,
  changeTrack,
  findClip,
  fits,
  freeStart,
  newId,
  patternFrames,
  placeClip,
  removeClip,
} from "../music/edit.ts";
import { useMusic } from "../music/store.ts";
import { ToolError } from "./error.ts";

let revision = 0;
useMusic.subscribe((s, p) => {
  // Storing a change hands back an equal song; that is not another change.
  if (s.song !== p.song && JSON.stringify(s.song) !== JSON.stringify(p.song)) revision++;
});

const seconds = (frames: number) => Number((frames / RATE).toFixed(3));

async function loaded(): Promise<Song> {
  if (!useMusic.getState().song) await useMusic.getState().load();
  const { song } = useMusic.getState();
  if (!song) throw new ToolError("The arrangement could not be read.");
  return song;
}

function describe(song: Song) {
  const assets = useLibrary.getState().library.assets;
  const name = ({ source }: SongClip) =>
    (source.kind === "asset" ? assets : song.patterns).find((s) => s.id === source.id)?.name;
  return {
    arrangementRevision: revision,
    tempo: song.tempo,
    beatsPerBar: song.beatsPerBar,
    tracks: song.tracks.map((t) => ({
      id: t.id,
      name: t.name,
      gainDb: t.gainDb,
      pan: t.pan,
      mute: t.mute,
      solo: t.solo,
      clips: t.clips.map((c) => ({
        id: c.id,
        [c.source.kind === "asset" ? "assetId" : "patternId"]: c.source.id,
        name: name(c),
        startSecs: seconds(c.start),
        lengthSecs: seconds(c.length),
      })),
    })),
    patterns: song.patterns.map((p) => ({
      id: p.id,
      name: p.name,
      lengthSecs: seconds(patternFrames(p, song)),
    })),
  };
}

/** The library sound or pattern a request names, and how long it is. */
function source(song: Song, { assetId, patternId }: McpCall["args"]) {
  if (!assetId === !patternId) throw new ToolError("Supply either assetId or patternId.");
  if (assetId) {
    const asset = useLibrary.getState().library.assets.find((a) => a.id === assetId);
    if (!asset || asset.missing) throw new ToolError("Choose an available asset from inspect_session.");
    return { source: { kind: "asset" as const, id: asset.id }, length: asset.frames };
  }
  const pattern = song.patterns.find((p) => p.id === patternId);
  if (!pattern) throw new ToolError("Unknown pattern.");
  return { source: { kind: "pattern" as const, id: pattern.id }, length: patternFrames(pattern, song) };
}

function change(song: Song, args: McpCall["args"]): Song {
  const { action, trackId, clipId, startSecs, name, gainDb, pan, mute } = args;
  if (action === "add_track") {
    const next = addTrack(song, name);
    if (next === song) throw new ToolError("There is no room for another track.");
    return next;
  }
  const track = () => {
    const found = song.tracks.find((t) => t.id === trackId);
    if (!found) throw new ToolError("Choose a trackId from inspect_arrangement.");
    return found;
  };
  if (action === "set_track") {
    const changes = Object.fromEntries(
      Object.entries({ name, gainDb, pan, mute }).filter(([, v]) => v !== undefined),
    );
    if (!Object.keys(changes).length) throw new ToolError("Supply at least one change.");
    return changeTrack(song, track().id, changes);
  }
  const found = () => {
    const clip = findClip(song, clipId ?? null);
    if (!clip) throw new ToolError("Choose a clipId from inspect_arrangement.");
    return clip;
  };
  const place = (into: Song["tracks"][number], clip: SongClip) => {
    if (!fits(into, clip)) {
      const others = { ...into, clips: into.clips.filter((c) => c.id !== clip.id) };
      const free = seconds(freeStart(others, clip.start, clip.length));
      throw new ToolError(`That overlaps a clip on ${into.name}. The next free start is ${free} s.`);
    }
    return placeClip(song, into.id, clip);
  };
  if (action === "add_clip") {
    if (startSecs === undefined) throw new ToolError("Supply startSecs.");
    const start = Math.round(startSecs * RATE);
    return place(track(), {
      id: newId(),
      ...source(song, args),
      start,
      sourceIn: 0,
      gainDb: 0,
      fadeIn: 0,
      fadeOut: 0,
    });
  }
  const { clip, track: from } = found();
  if (action === "remove_clip") return removeClip(song, clip.id);
  if (action === "replace_clip") {
    const next = source(song, args);
    const fadeIn = Math.min(clip.fadeIn, next.length);
    const fadeOut = Math.min(clip.fadeOut, next.length - fadeIn);
    return place(from, { ...clip, ...next, sourceIn: 0, fadeIn, fadeOut });
  }
  if (action !== "move_clip" || (startSecs === undefined && !trackId))
    throw new ToolError("Supply startSecs or trackId.");
  const start = startSecs === undefined ? clip.start : Math.round(startSecs * RATE);
  return place(trackId ? track() : from, { ...clip, start });
}

/** The arrangement tools for one grant. */
export function arrangementTools(check: () => void) {
  const made: { before: Song; after: string }[] = [];
  return async ({ name, args }: McpCall): Promise<object> => {
    const song = await loaded();
    check();
    if (name === "inspect_arrangement") return describe(song);
    // Read again: loading may have waited.
    const current = useMusic.getState().song ?? song;
    if (args.revision !== revision)
      throw new ToolError("The arrangement changed. Call inspect_arrangement again.");
    let next: Song;
    if (name === "undo_arrangement") {
      const last = made.at(-1);
      if (!last || last.after !== JSON.stringify(current))
        throw new ToolError("No current arrangement change to undo.");
      next = last.before;
      made.pop();
    } else {
      next = change(current, args);
      made.push({ before: current, after: JSON.stringify(next) });
    }
    await useMusic.getState().edit(() => next);
    if (!(await useMusic.getState().saved())) throw new ToolError("The arrangement could not be saved.");
    check();
    return describe(useMusic.getState().song ?? next);
  };
}
