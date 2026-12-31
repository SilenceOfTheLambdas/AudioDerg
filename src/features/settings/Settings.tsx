import { type ReactNode, useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { useStore } from "../../lib/store.ts";
import { AgentAccess } from "../mcp/Access.tsx";
import { FolderField } from "../projects/FolderField.tsx";
import { AudioSettings } from "./AudioSettings.tsx";

const SHORTCUTS = [
  ["New project", "Ctrl+N"],
  ["Open project", "Ctrl+O"],
  ["Save project", "Ctrl+S"],
  ["Save project as", "Ctrl+Shift+S"],
  ["Show or hide the library", "Ctrl+B"],
  ["Switch workspace", "Ctrl+1 … Ctrl+8"],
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
  ["Menu for the selected item", "Shift+F10, Menu key"],
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl bg-panel p-5">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      <div className="space-y-3">{children}</div>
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
    <div className="mx-auto flex max-w-2xl flex-col gap-3 px-4 pt-2 pb-6">
      <Section title="Appearance">
        <label className="flex items-center gap-3">
          Interface scale
          <select
            value={Math.round(settings.uiScale * 100)}
            onChange={(e) => void changeSettings({ uiScale: Number(e.target.value) / 100 })}
            className="control"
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
      <Section title="Agent access (MCP)">
        <AgentAccess />
      </Section>
      <Section title="Error log">
        <p className="text-text-muted">
          Failures are noted in this local file. Attach it when reporting odd behaviour.
        </p>
        <p className="mt-1 break-all select-text">{app.errorLog}</p>
      </Section>
      <Section title="Shortcuts">
        <dl className="grid grid-cols-[12rem_1fr] gap-y-1">
          {SHORTCUTS.map(([action, keys]) => (
            <div key={action} className="contents">
              <dt className="text-text-muted">{action}</dt>
              <dd>{keys}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section title="Audio">
        <AudioSettings />
      </Section>
      <Section title="About">
        <p>
          AudioDerg <span>{app.version}</span>, MIT licence.
        </p>
      </Section>
    </div>
  );
}
