import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { inputClass } from "../../design-system/Field.tsx";
import { ipc } from "../../lib/ipc.ts";
import { useStore } from "../../lib/store.ts";
import { RecentList } from "../projects/RecentList.tsx";

export function Overview() {
  const { app, run, openDialog, show } = useStore();
  const project = app?.project;
  const saved = project?.description ?? "";
  const [description, setDescription] = useState(saved);
  useEffect(() => setDescription(saved), [saved]);

  if (!project) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-6">
        <p className="text-text-muted">Create a project or open one to start.</p>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => openDialog("new")}>
            New project
          </Button>
          <Button onClick={() => openDialog("open")}>Open project</Button>
        </div>
        <RecentList onOpen={(path) => void run(() => ipc.openProject(path))} />
      </div>
    );
  }
  return (
    <div className="flex max-w-2xl flex-col gap-4 p-6">
      <div>
        <label htmlFor="description" className="mb-1 block text-text-muted">
          Description
        </label>
        <textarea
          id="description"
          rows={4}
          maxLength={10000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== saved) void run(() => ipc.setDescription(description));
          }}
          className={`py-1.5 ${inputClass}`}
        />
      </div>
      <div className="flex gap-2">
        <Button onClick={() => show("Sound FX Studio")}>New sound</Button>
        <Button onClick={() => show("Music Studio")}>New loop</Button>
        <Button disabled title="Importing arrives in Milestone 3">
          Import audio
        </Button>
        <div className="flex-1" />
        <Button onClick={() => void run(ipc.closeProject)}>Close project</Button>
      </div>
    </div>
  );
}
