import { type FormEvent, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Dialog } from "../../design-system/Dialog.tsx";
import { Field } from "../../design-system/Field.tsx";
import type { ExportRecord } from "../../generated/ExportRecord.ts";
import type { ExportSettings } from "../../generated/ExportSettings.ts";
import { seconds } from "../../lib/format.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { useLibrary } from "../library/store.ts";
import { FolderField } from "../projects/FolderField.tsx";
import { EXPORT_PRESETS, isMusic, useExport } from "./store.ts";

const selectClass = "h-7 rounded-md border border-control-border bg-bg px-2";

function Choice<T extends string | number>(props: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-text-muted">
      {props.label}
      <select
        className={`text-text ${selectClass}`}
        value={props.value}
        onChange={(e) => {
          const picked = props.options.find(([v]) => String(v) === e.target.value);
          if (picked) props.onChange(picked[0]);
        }}
      >
        {props.options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

const same = (settings: ExportSettings, preset: Partial<ExportSettings>) =>
  Object.entries(preset).every(([key, value]) => settings[key as keyof ExportSettings] === value);

export function ExportDialog() {
  const { ids, settings, change, close } = useExport();
  const assets = useLibrary((s) => s.library.assets);
  const [results, setResults] = useState<ExportRecord[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const error = useStore((s) => s.error);
  const [wrap, setWrap] = useState(true);
  if (!ids) return null;
  const mix = isMusic(ids[0]) ? ids[0] : null;
  const chosen = assets.filter((a) => ids.includes(a.id));
  const looped = chosen.filter((a) => a.loopStart !== null);
  const ogg = settings.format === "ogg";
  const rates = ogg ? [22_050, 44_100, 48_000] : [22_050, 44_100, 48_000, 96_000];
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (settings.replace && !confirmed) return setConfirmed(true);
    setBusy(true);
    await guard(async () =>
      setResults(mix ? [await ipc.exportSong(settings, mix, wrap)] : await ipc.exportAssets(ids, settings)),
    );
    setBusy(false);
    setConfirmed(false);
  };
  return (
    <Dialog
      title={
        mix
          ? `Export ${mix === "song" ? "mixdown" : mix === "region" ? "loop region" : "pattern loop"}`
          : chosen.length === 1
            ? `Export ${chosen[0]?.name}`
            : `Export ${chosen.length} sounds`
      }
      onClose={close}
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {Object.entries(EXPORT_PRESETS).map(([name, preset]) => (
            <Button
              key={name}
              aria-pressed={same(settings, preset)}
              className={same(settings, preset) ? "border-accent-sfx" : ""}
              onClick={() => change(preset)}
            >
              {name}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          <Choice
            label="Format"
            value={settings.format}
            options={[
              ["wav", "WAV"],
              ["ogg", "OGG Vorbis"],
              ["flac", "FLAC"],
            ]}
            onChange={(format) =>
              change({
                format,
                ...(format === "ogg" && settings.sampleRate > 48_000 && { sampleRate: 48_000 }),
                ...(format === "flac" && settings.depth === "float32" && { depth: "pcm24" }),
              })
            }
          />
          <Choice
            label="Sample rate"
            value={settings.sampleRate}
            options={rates.map((r) => [r, `${r} Hz`])}
            onChange={(sampleRate) => change({ sampleRate })}
          />
          {!ogg && (
            <Choice
              label="Depth"
              value={settings.depth}
              options={[
                ["pcm16", "16-bit"],
                ["pcm24", "24-bit"],
                ...(settings.format === "wav" ? [["float32", "32-bit float"] as ["float32", string]] : []),
              ]}
              onChange={(depth) => change({ depth })}
            />
          )}
          {ogg && (
            <label className="flex flex-col gap-1 text-text-muted">
              Quality {settings.quality}
              <input
                type="range"
                min={0}
                max={10}
                value={settings.quality}
                onChange={(e) => change({ quality: Number(e.target.value) })}
                className="h-7 accent-accent-sfx"
              />
            </label>
          )}
          <Choice
            label="Channels"
            value={settings.channels}
            options={[
              [1, "Mono"],
              [2, "Stereo"],
            ]}
            onChange={(channels) => change({ channels })}
          />
        </div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.normalizeDb !== null}
            onChange={(e) => change({ normalizeDb: e.target.checked ? -1 : null })}
          />
          Normalise peak to −1 dBFS
        </label>
        <FolderField
          label="Folder (empty: the project's exports folder)"
          value={settings.folder}
          onChange={(folder) => change({ folder })}
        />
        <Field
          label="File name: {project}, {asset}, {variation}"
          value={settings.nameTemplate}
          onChange={(e) => change({ nameTemplate: e.target.value })}
        />
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.replace}
            onChange={(e) => change({ replace: e.target.checked })}
          />
          Replace existing files (otherwise a number is added)
        </label>
        {looped.length > 0 && settings.format !== "flac" && (
          <p className="text-text-muted">
            {ogg
              ? `OGG files carry no loop points. In Godot's import settings, turn on Loop and set the offset: ${looped.map((a) => `${a.name} ${seconds(a.loopStart ?? 0)}`).join(", ")}.`
              : "Loop points are written into the WAV file; Godot reads them."}
          </p>
        )}
        {mix === "region" && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} />
            Wrap sounds that ring past the end round to the start
          </label>
        )}
        {mix && mix !== "song" && ogg && (
          <p className="text-text-muted">
            OGG files carry no loop points. In Godot's import settings, turn on Loop.
          </p>
        )}
        {error && (
          <p role="alert" className="text-danger" title={error.detail ?? undefined}>
            {error.message}
          </p>
        )}
        {results && (
          <ul aria-label="Results" className="max-h-32 overflow-auto">
            {results.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <span className={`min-w-0 flex-1 break-all select-text ${r.error ? "text-danger" : ""}`}>
                  {r.error ? `${r.assetName}: ${r.error}` : r.path}
                </span>
                {!r.error && (
                  <Button onClick={() => void guard(() => ipc.revealExport(r.id))}>Show in folder</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={close}>{results ? "Close" : "Cancel"}</Button>
          <Button type="submit" variant="primary" disabled={busy || (!mix && chosen.length === 0)}>
            {busy ? "Exporting…" : confirmed ? "Confirm replace" : "Export"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
