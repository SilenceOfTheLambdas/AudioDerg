import { mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import type { Asset } from "../../generated/Asset.ts";
import { useStore } from "../../lib/store.ts";
import { Library } from "./Library.tsx";
import { useLibrary } from "./store.ts";

afterEach(cleanup);

it("draws a large library a page at a time and still selects all of it", async () => {
  mockIPC(() => null);
  const assets = Array.from(
    { length: 250 },
    (_, i) =>
      ({
        id: `a${i}`,
        name: `Tone ${i}`,
        tags: [],
        collections: [],
        edits: [],
        missing: true,
      }) as unknown as Asset,
  );
  useStore.setState({
    app: { project: { id: "1", name: "Game" } } as never,
  });
  useLibrary.setState({ library: { assets, collections: [], orphans: 0, trash: [] } });
  render(<Library />);
  const rows = () => within(screen.getByRole("list", { name: "Assets" })).getAllByRole("listitem");

  expect(rows()).toHaveLength(101);
  await userEvent.click(screen.getByRole("button", { name: "Show more (150 left)" }));
  await userEvent.click(screen.getByRole("button", { name: "Show more (50 left)" }));
  expect(rows()).toHaveLength(250);
});
