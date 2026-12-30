import { Button } from "../../design-system/Button.tsx";
import { Field } from "../../design-system/Field.tsx";
import { ipc, toAppError } from "../../lib/ipc.ts";
import { useStore } from "../../lib/store.ts";

type Props = { label: string; value: string; onChange: (value: string) => void };

/** A path that can be typed or chosen with the system dialog. */
export function FolderField({ label, value, onChange }: Props) {
  const browse = async () => {
    try {
      const picked = await ipc.pickFolder();
      if (picked) onChange(picked);
    } catch (error) {
      useStore.setState({ error: toAppError(error) });
    }
  };
  return (
    <div className="flex items-end gap-2">
      <Field label={label} value={value} onChange={(e) => onChange(e.target.value)} className="flex-1" />
      <Button onClick={() => void browse()}>Browse…</Button>
    </div>
  );
}
