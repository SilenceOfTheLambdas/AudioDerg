import { type FormEvent, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Dialog } from "../../design-system/Dialog.tsx";
import { Field } from "../../design-system/Field.tsx";
import { ipc } from "../../lib/ipc.ts";
import { flushWrites, useStore } from "../../lib/store.ts";
import { FolderField } from "./FolderField.tsx";
import { RecentList } from "./RecentList.tsx";

function ErrorText() {
  const error = useStore((s) => s.error);
  return error ? (
    <p role="alert" className="text-danger" title={error.detail ?? undefined}>
      {error.message}
    </p>
  ) : null;
}

export function NewProjectDialog() {
  const { app, switchProject, openDialog, show } = useStore();
  const [name, setName] = useState("");
  const [parent, setParent] = useState(app?.settings.projectFolder ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const ok = await switchProject(() => ipc.createProject(parent, name));
    setBusy(false);
    if (ok) {
      openDialog(null);
      show("Home");
    }
  };
  return (
    <Dialog title="New project" onClose={() => openDialog(null)}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <FolderField label="Create in" value={parent} onChange={setParent} />
        <ErrorText />
        <div className="flex justify-end gap-2">
          <Button onClick={() => openDialog(null)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim() || !parent.trim()}>
            Create project
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function OpenProjectDialog() {
  const { switchProject, openDialog, show } = useStore();
  const [path, setPath] = useState("");
  const open = async (target: string) => {
    if (await switchProject(() => ipc.openProject(target))) {
      openDialog(null);
      show("Home");
    }
  };
  return (
    <Dialog title="Open project" onClose={() => openDialog(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void open(path);
        }}
        className="space-y-3"
      >
        <FolderField label="Project folder (.adproj)" value={path} onChange={setPath} />
        <RecentList onOpen={(p) => void open(p)} />
        <ErrorText />
        <div className="flex justify-end gap-2">
          <Button onClick={() => openDialog(null)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!path.trim()}>
            Open
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Copy the whole project under another name, and carry on in the copy. */
export function SaveAsDialog() {
  const { app, switchProject, openDialog } = useStore();
  const project = app?.project;
  const [name, setName] = useState(project ? `${project.name} copy` : "");
  // Beside the project being copied, unless told otherwise.
  const [parent, setParent] = useState(project?.path.replace(/[/\\][^/\\]*$/, "") ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const session = app?.projectSession;
    if (!session) return;
    setBusy(true);
    // A change that could not be written must not be left behind.
    const ok =
      (await flushWrites(true)) && (await switchProject(() => ipc.saveProjectAs(parent, name, session)));
    setBusy(false);
    if (ok) {
      openDialog(null);
      useStore.setState({ notice: `Now working in “${name.trim()}”` });
    }
  };
  return (
    <Dialog title="Save project as" onClose={() => openDialog(null)}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <p className="text-text-muted">
          Copies the project and carries on in the copy. “{project?.name}” stays as it is now.
        </p>
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <FolderField label="Save in" value={parent} onChange={setParent} />
        <ErrorText />
        <div className="flex justify-end gap-2">
          <Button onClick={() => openDialog(null)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim() || !parent.trim()}>
            Save as
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
