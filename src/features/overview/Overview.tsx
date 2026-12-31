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
        <p className="text-center text-text-muted">
          Make sound effects, backgrounds and music for your game. Create a project or open one to start.
        </p>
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
  const sounds = (go: () => void) => () => {
    show("Sounds");
    go();
  };
  const starts: [string, string, () => void][] = [
    [
      "Quick variations",
      "Pick a preset and get several takes on it.",
      sounds(() => void useSfx.getState().setMode("quick")),
    ],
    [
      "Edit graph",
      "Build a sound effect from modules and curves.",
      sounds(() => void useSfx.getState().setMode("graph")),
    ],
    [
      "Design a riser or drone",
      "Shape a riser, sweep or drone and breed new ones.",
      sounds(() => useSfx.setState({ designing: true })),
    ],
    ["Make a soundscape", "A long background from a mood and a key.", () => show("Ambience")],
    [
      "Make a loop",
      "Have drums, bass, chords and melody written for you.",
      () => {
        useMusic.getState().set({ composing: true });
        show("Music");
      },
    ],
    ["Import audio", "Bring in your own recordings.", () => void pickAndImport()],
  ];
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
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
        {starts.map(([name, what, go]) => (
          <li key={name}>
            <button
              type="button"
              aria-label={name}
              aria-description={what}
              onClick={go}
              className="h-full w-full rounded-2xl bg-panel px-4 py-3 text-left hover:bg-elevated"
            >
              <span className="block font-semibold">{name}</span>
              <span className="block text-text-muted">{what}</span>
            </button>
          </li>
        ))}
      </ul>
      {recent.length > 0 && (
        <section>
          <div className="flex items-center justify-between">
            <h2 className="mb-2 text-sm font-semibold">Recent sounds</h2>
            <Button variant="ghost" onClick={() => show("Library")}>
              All sounds
            </Button>
          </div>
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
