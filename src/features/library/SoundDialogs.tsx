// Renaming and deleting, asked for from a sound's right-click menu.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Dialog } from "../../design-system/Dialog.tsx";
import type { Asset } from "../../generated/Asset.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { useAsking } from "./menus.ts";
import { useLibrary } from "./store.ts";
import { describeUse } from "./usage.ts";

const close = () => useAsking.setState({ asking: null });

function Rename({ asset }: { asset: Asset }) {
  const [name, setName] = useState(asset.name);
  const wanted = name.trim();
  return (
    <Dialog title="Rename sound" onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!wanted) return;
          close();
          if (wanted !== asset.name) void useLibrary.getState().update(asset.id, { name: wanted });
        }}
      >
        <label className="block text-text-muted">
          Name
          <input
            ref={(input) => input?.select()}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="control mt-0.5 w-full bg-elevated text-text"
          />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!wanted}>
            Rename
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Delete({ asset }: { asset: Asset }) {
  /** What deleting it would take with it, once known. */
  const [use, setUse] = useState<string | null>(null);
  const error = useStore((s) => s.error);
  useEffect(() => {
    void guard(async () => setUse(describeUse(await ipc.assetUsage(asset.id))));
  }, [asset.id]);
  return (
    <Dialog title={`Delete ${asset.name}?`} onClose={close}>
      <p>{use ?? error?.message ?? "Looking for where it is used…"}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="primary"
          disabled={use === null}
          onClick={() => {
            close();
            void useLibrary.getState().remove(asset.id);
          }}
        >
          Delete
        </Button>
      </div>
    </Dialog>
  );
}

export function SoundDialogs() {
  const asking = useAsking((s) => s.asking);
  const asset = useLibrary((s) => s.library.assets.find((a) => a.id === asking?.id));
  if (!asking || !asset) return null;
  return asking.about === "name" ? <Rename asset={asset} /> : <Delete asset={asset} />;
}
