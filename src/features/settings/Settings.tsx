import { type ReactNode, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useStore } from "../../lib/store.ts";
import { FolderField } from "../projects/FolderField.tsx";
import { AudioSettings } from "./AudioSettings.tsx";

const SHORTCUTS = [
  ["New project", "Ctrl+N"],
  ["Open project", "Ctrl+O"],
  ["Save project", "Ctrl+S"],
  ["Switch workspace", "Ctrl+1 … Ctrl+7"],
  ["Generate sounds", "Ctrl+Enter"],
  ["Play or pause", "Space"],
  ["Stop", "Shift+Space"],
  ["Loop", "L"],
  ["Audition variation", "1 … 9"],
  ["Compare with pinned variation", "A"],
  ["Import audio", "Ctrl+I"],
  ["Export selected sound", "Ctrl+E"],
  ["Undo, redo (editor)", "Ctrl+Z, Ctrl+Shift+Z"],
  ["Split at cursor (editor)", "S"],
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-border pb-4">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

export function Settings() {
  const { app, changeSettings } = useStore();
  const saved = app?.settings.projectFolder ?? "";
  const [folder, setFolder] = useState(saved);
  useEffect(() => setFolder(saved), [saved]);
  if (!app) return null;
  const { settings } = app;
  return (
    <div className="flex max-w-2xl flex-col gap-4 p-6">
      <Section title="Appearance">
        <label className="flex items-center gap-3">
          Interface scale
          <select
            value={Math.round(settings.uiScale * 100)}
            onChange={(e) => void changeSettings({ uiScale: Number(e.target.value) / 100 })}
            className="h-7 rounded-md border border-control-border bg-bg px-2"
          >
            {[80, 90, 100, 110, 125, 150].map((percent) => (
              <option key={percent} value={percent}>
                {percent}%
              </option>
            ))}
          </select>
        </label>
      </Section>
      <Section title="Projects">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.reopenLastProject}
            onChange={(e) => void changeSettings({ reopenLastProject: e.target.checked })}
          />
          Reopen the last project at start-up
        </label>
        <FolderField label="Default folder for new projects" value={folder} onChange={setFolder} />
        <Button
          disabled={folder === saved}
          onClick={() => void changeSettings({ projectFolder: folder.trim() })}
        >
          Save folder
        </Button>
      </Section>
      <Section title="Shortcuts">
        <dl className="grid grid-cols-[12rem_1fr] gap-y-1">
          {SHORTCUTS.map(([action, keys]) => (
            <div key={action} className="contents">
              <dt className="text-text-muted">{action}</dt>
              <dd className="font-mono">{keys}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section title="Audio">
        <AudioSettings />
      </Section>
      <Section title="AI providers">
        <p className="text-text-muted">Providers arrive in Milestone 4.</p>
      </Section>
      <Section title="About">
        <p>
          AudioDerg <span className="font-mono">{app.version}</span>, MIT licence.
        </p>
      </Section>
    </div>
  );
}
