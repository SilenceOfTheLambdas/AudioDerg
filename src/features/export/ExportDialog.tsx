import { type FormEvent, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Dialog } from "../../design-system/Dialog.tsx";
import { Field } from "../../design-system/Field.tsx";
import { Range } from "../../design-system/Range.tsx";
import type { ExportRecord } from "../../generated/ExportRecord.ts";
import type { ExportSettings } from "../../generated/ExportSettings.ts";
import { seconds } from "../../lib/format.ts";
import { ipc, toAppError } from "../../lib/ipc.ts";
import { flushWrites, guard, projectSession, useStore } from "../../lib/store.ts";
import { useLibrary } from "../library/store.ts";
import { FolderField } from "../projects/FolderField.tsx";
import { EXPORT_PRESETS, isMusic, useExport } from "./store.ts";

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
        className="control"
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

type Preview = {
  ids: string[];
  settings: ExportSettings;
  names?: [string, boolean][];
  error?: string;
};

/** Let the native exporter resolve tags, sanitise names and check the destination. */
function usePreview(ids: string[] | null, settings: ExportSettings) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const session = useStore((s) => s.app?.projectSession);
  useEffect(() => {
    if (!session || !ids || ids.length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const names = await ipc.previewExports(ids, settings, session);
        if (active) setPreview({ ids, settings, names });
      } catch (cause) {
        if (active) setPreview({ ids, settings, error: toAppError(cause).message });
      }
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [ids, settings, session]);
  return preview?.ids === ids && preview.settings === settings ? preview : null;
}

export function ExportDialog() {
  const { ids, settings, change: update, close } = useExport();
  const assets = useLibrary((s) => s.library.assets);
  const [results, setResults] = useState<ExportRecord[] | null>(null);
  const change = (changes: Partial<ExportSettings>) => {
    setResults(null);
    update(changes);
  };
  const [busy, setBusy] = useState(false);
  const preview = usePreview(ids, settings);
  const [approval, setApproval] = useState<ExportSettings | null>(null);
  const confirmed = approval === settings;
  const error = useStore((s) => s.error);
  const [wrap, setWrap] = useState(true);
  if (!ids) return null;
  const mix = isMusic(ids[0]) ? ids[0] : null;
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const chosen = ids.flatMap((id) => byId.get(id) ?? []);
  const batch = ids.length > 1;
  const unavailable = !mix && (chosen.length !== ids.length || chosen.some((a) => a.missing));
  const blocked = busy || unavailable || ids.length === 0 || (batch && !preview?.names);
  const looped = chosen.filter((a) => a.loopStart !== null);
  const ogg = settings.format === "ogg";
  const rates = ogg ? [22_050, 44_100, 48_000] : [22_050, 44_100, 48_000, 96_000];
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    if (settings.replace && !confirmed) return setApproval(settings);
    useStore.setState({ error: null });
    setBusy(true);
    const session = projectSession();
    if (session && (await flushWrites())) {
      await guard(async () =>
        setResults(
          mix
            ? [await ipc.exportSong(settings, mix, wrap, session)]
            : await ipc.exportAssets(ids, settings, session),
        ),
      );
    }
    setBusy(false);
    setApproval(null);
  };
  const retry = async (record: ExportRecord) => {
    const session = projectSession();
    if (!session || busy) return;
    setBusy(true);
    useStore.setState({ error: null });
    if (await flushWrites()) {
      await guard(async () => {
        // Use the original resolved index and never replace a successful sibling.
        const [retried] = await ipc.exportAssets(
          [record.assetId],
          { ...record.settings, replace: false },
          session,
        );
        if (retried) setResults((current) => current?.map((r) => (r.id === record.id ? retried : r)) ?? null);
      });
    }
    setBusy(false);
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
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <div className="flex flex-wrap gap-2">
            {Object.entries(EXPORT_PRESETS).map(([name, preset]) => (
              <Button key={name} aria-pressed={same(settings, preset)} onClick={() => change(preset)}>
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
                <Range
                  min={0}
                  max={10}
                  value={settings.quality}
                  onChange={(e) => change({ quality: Number(e.target.value) })}
                  className="h-8"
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
            label={
              mix
                ? "File name: {project}, {asset}, {variation}"
                : "File name: {project}, {asset}, {variation}, {index}"
            }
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
        </fieldset>
        {batch && !results && (
          <div className="space-y-1 rounded-xl bg-bg/50 p-2">
            <div className="flex items-center justify-between text-text-muted">
              <span>Selected sounds</span>
              <span>Use {"{index}"} for 01, 02, …</span>
            </div>
            <ol aria-label="Selected sounds" className="max-h-24 overflow-auto">
              {chosen.map((asset, i) => {
                const file = preview?.names?.[i];
                return (
                  <li key={asset.id} className="flex items-baseline gap-3 py-0.5">
                    <span className="w-1/3 truncate" title={asset.name}>
                      {asset.name}
                    </span>
                    <span className="min-w-0 flex-1 break-all text-right text-text-muted">
                      {file?.[0] ?? "…"}
                      {file?.[1] && <span className="text-warning"> · Replace</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
        {unavailable && (
          <p role="alert" className="text-danger">
            A selected sound is missing. Check the library before exporting.
          </p>
        )}
        {preview?.error && (
          <p role="alert" className="text-danger">
            {preview.error}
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
                {r.error && batch && (
                  <Button disabled={busy} onClick={() => void retry(r)}>
                    Retry
                  </Button>
                )}
                {!r.error && (
                  <Button onClick={() => void guard(() => ipc.revealExport(r.id))}>Show in folder</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={close}>{results ? "Close" : "Cancel"}</Button>
          <Button type="submit" variant="primary" disabled={blocked}>
            {busy ? "Exporting…" : confirmed ? "Confirm replace" : "Export"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
