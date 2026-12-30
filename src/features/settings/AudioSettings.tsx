import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import type { AudioDevice } from "../../generated/AudioDevice.ts";
import { ipc, toAppError } from "../../lib/ipc.ts";
import { useStore } from "../../lib/store.ts";

const selectClass = "h-7 min-w-0 rounded-md border border-control-border bg-bg px-2";

export function AudioSettings() {
  const { app, changeSettings } = useStore();
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const report = (error: unknown) => useStore.setState({ error: toAppError(error) });
  // biome-ignore lint/correctness/useExhaustiveDependencies: list once per visit
  useEffect(() => {
    ipc.audioDevices().then(setDevices, report);
  }, []);
  if (!app) return null;
  const { audioDevice, bufferSize } = app.settings;
  const missing = audioDevice !== "" && !devices.some((d) => d.id === audioDevice);
  return (
    <>
      <label className="flex items-center gap-3">
        Output device
        <select
          value={audioDevice}
          onChange={(e) => void changeSettings({ audioDevice: e.target.value })}
          className={`flex-1 ${selectClass}`}
        >
          <option value="">System default</option>
          {missing && <option value={audioDevice}>Saved device (not connected)</option>}
          {devices.map((device) => (
            <option key={device.id} value={device.id}>
              {device.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-3">
        Buffer size
        <select
          value={bufferSize}
          onChange={(e) => void changeSettings({ bufferSize: Number(e.target.value) })}
          className={selectClass}
        >
          {[256, 512, 1024, 2048].map((frames) => (
            <option key={frames} value={frames}>
              {frames} frames
            </option>
          ))}
        </select>
      </label>
      <Button onClick={() => void ipc.testTone().catch(report)}>Play test tone</Button>
    </>
  );
}
