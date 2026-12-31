import type { AssetUsage } from "../../generated/AssetUsage.ts";

/** What deleting a sound takes with it. */
export function describeUse({ clips, tracks, patterns }: AssetUsage) {
  const uses = [
    clips > 0 && `${clips === 1 ? "a clip" : `${clips} clips`} on ${tracks.join(", ")}`,
    patterns.length > 0 && `a pad in ${patterns.map((name) => `pattern ${name}`).join(", ")}`,
  ].filter(Boolean);
  if (uses.length === 0) return "Not used in the music. It can be restored from Deleted sounds.";
  return `Also removes ${uses.join(" and ")}. Restoring it from Deleted sounds puts them back.`;
}
