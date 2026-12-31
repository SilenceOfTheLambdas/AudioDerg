import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import { Logo } from "../../design-system/Logo.tsx";
import { ipc } from "../../lib/ipc.ts";
import { enqueueWrite, projectSession, useStore } from "../../lib/store.ts";
import { AssetRow } from "../library/Library.tsx";
import { useLibrary } from "../library/store.ts";
import { useMusic } from "../music/store.ts";
import { RecentList } from "../projects/RecentList.tsx";
import { useSfx } from "../sfx/store.ts";
import { useFamily } from "../synth/family.ts";

export function Overview() {
  const { app, switchProject, openDialog, show } = useStore();
  const project = app?.project;
  const saved = project?.description ?? "";
  const [description, setDescription] = useState(saved);
  const recent = useLibrary((s) => s.library.assets).slice(0, 5);
  const pickAndImport = useLibrary((s) => s.pickAndImport);
  useEffect(() => setDescription(saved), [saved]);

  if (!project) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-5 p-6 pt-14">
        <Logo size={104} />
        <h1 className="text-2xl font-semibold">AudioDerg</h1>
        <p className="text-text-muted">Create a project or open one to start.</p>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => openDialog("new")}>
            New project
          </Button>
          <Button onClick={() => openDialog("open")}>Open project</Button>
        </div>
        <RecentList onOpen={(path) => void switchProject(() => ipc.openProject(path))} />
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-4 pb-6">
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
            if (description !== saved) {
              void enqueueWrite(
                "description",
                async (session) => {
                  const updated = await ipc.setDescription(description, session);
                  if (session === projectSession()) useStore.setState({ app: updated });
                },
                true,
              );
            }
          }}
          className="control h-auto! w-full resize-none py-2"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          onClick={() => {
            show("Sound FX Studio");
            void useSfx.getState().setMode("quick");
          }}
        >
          Quick variations
        </Button>
        <Button
          onClick={() => {
            show("Sound FX Studio");
            void useSfx.getState().setMode("graph");
          }}
        >
          Edit graph
        </Button>
        <Button
          onClick={() => {
            useFamily.setState({ designing: true });
            show("Synth Studio");
          }}
        >
          Design a synth sound
        </Button>
        <Button
          onClick={() => {
            useMusic.getState().set({ composing: true });
            show("Music Studio");
          }}
        >
          Make a loop
        </Button>
        <Button onClick={() => void pickAndImport()}>Import audio</Button>
        <div className="flex-1" />
        <Button onClick={() => void switchProject(ipc.closeProject)}>Close project</Button>
      </div>
      {recent.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Recent sounds</h2>
          <ul className="space-y-1">
            {recent.map((asset) => (
              <AssetRow key={asset.id} asset={asset} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
