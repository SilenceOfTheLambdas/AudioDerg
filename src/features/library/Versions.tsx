import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import type { Asset } from "../../generated/Asset.ts";
import type { AssetVersion } from "../../generated/AssetVersion.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard } from "../../lib/store.ts";
import { useSfx } from "../sfx/store.ts";

/** What a sound was before it was saved over. */
export function Versions({ asset }: { asset: Asset }) {
  const [versions, setVersions] = useState<AssetVersion[]>([]);
  useEffect(() => {
    let stale = false;
    setVersions([]);
    if (asset.revision > 1) {
      void guard(async () => {
        const found = await ipc.assetVersions(asset.id);
        if (!stale) setVersions(found);
      });
    }
    return () => {
      stale = true;
    };
  }, [asset.id, asset.revision]);
  if (versions.length === 0) return null;
  return (
    <section aria-label="Earlier versions">
      <h3 className="text-text-muted">Earlier versions</h3>
      <ul className="mt-0.5 space-y-1">
        {versions.map(({ revision, replacedAt }) => {
          const when = new Date(replacedAt).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          });
          return (
            <li key={revision} className="flex items-center justify-between gap-2">
              <span>
                {revision}. until {when}
              </span>
              <Button
                aria-label={`Restore version ${revision}`}
                onClick={() => void useSfx.getState().restoreVersion(asset.id, revision)}
              >
                Restore
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
