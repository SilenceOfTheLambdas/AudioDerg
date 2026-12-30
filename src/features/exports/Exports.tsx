import { useEffect } from "react";
import { Button } from "../../design-system/Button.tsx";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { isMusic, useExport } from "../export/store.ts";
import { useLibrary } from "../library/store.ts";

export function Exports() {
  const project = useStore((s) => s.app?.project);
  const { history, loadHistory, open, ids } = useExport();
  const assets = useLibrary((s) => s.library.assets);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload when the dialog closes
  useEffect(() => {
    if (project) void loadHistory();
  }, [project?.id, ids === null]);
  if (!project) return <p className="p-6 text-text-muted">Open a project to see its exports.</p>;
  return (
    <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
      <div>
        <Button
          disabled={assets.length === 0}
          onClick={() => open(assets.filter((a) => !a.missing).map((a) => a.id))}
        >
          Export every sound
        </Button>
      </div>
      {history.length === 0 ? (
        <p className="text-text-muted">Nothing exported yet.</p>
      ) : (
        <table className="w-full text-left">
          <thead className="text-text-muted">
            <tr>
              <th className="font-normal">Sound</th>
              <th className="font-normal">Format</th>
              <th className="font-normal">File</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {history.map((record) => (
              <tr key={record.id} className="border-t border-border align-top">
                <td className="py-2 pr-3">{record.assetName}</td>
                <td className="py-2 pr-3 whitespace-nowrap text-text-muted">
                  {record.settings.format.toUpperCase()} {record.settings.sampleRate / 1000} kHz{" "}
                  {record.settings.channels === 2 ? "stereo" : "mono"}
                </td>
                <td className={`py-2 pr-3 break-all select-text ${record.error ? "text-danger" : ""}`}>
                  {record.error ? `Failed: ${record.error}` : record.path}
                </td>
                <td className="py-1.5 whitespace-nowrap">
                  {!record.error && (
                    <Button onClick={() => void guard(() => ipc.revealExport(record.id))}>
                      Show in folder
                    </Button>
                  )}{" "}
                  <Button
                    disabled={
                      !isMusic(record.assetId) && !assets.some((a) => a.id === record.assetId && !a.missing)
                    }
                    onClick={() => open([record.assetId], record.settings)}
                  >
                    Export again
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
