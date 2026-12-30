import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type { AppState } from "../generated/AppState.ts";
import { useStore } from "../lib/store.ts";
import { App } from "./App.tsx";

const initial = useStore.getState();
let state: AppState;
let calls: [string, unknown][];

beforeEach(() => {
  useStore.setState(initial, true);
  calls = [];
  state = {
    version: "0.1.0",
    project: null,
    recents: [{ name: "Old", path: "/gone/Old.adproj", missing: true }],
    settings: {
      uiScale: 1,
      sidebarCollapsed: false,
      inspectorCollapsed: false,
      reopenLastProject: true,
      projectFolder: "/home/dev/AudioDerg",
    },
  };
  mockIPC((command, args) => {
    calls.push([command, args]);
    if (command === "create_project") {
      const { name } = args as { name: string };
      if (name === "Taken") {
        throw { code: "project.exists", message: "Taken already exists.", detail: null, retryable: false };
      }
      state = {
        ...state,
        project: {
          id: "1",
          name,
          path: `/home/dev/AudioDerg/${name}.adproj`,
          description: "",
          createdAt: "2026-12-30T00:00:00Z",
        },
      };
    }
    if (command === "save_project") return null;
    return state;
  });
});

async function start() {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("navigation", { name: "Workspaces" });
  return user;
}

describe("shell", () => {
  it("creates a project and shows it", async () => {
    const user = await start();
    await user.click(screen.getAllByRole("button", { name: "New project" })[0] as HTMLElement);
    const dialog = screen.getByRole("dialog", { name: "New project" });
    await user.type(within(dialog).getByLabelText("Name"), "My Game");
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(calls).toContainEqual(["create_project", { parent: "/home/dev/AudioDerg", name: "My Game" }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Save project" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("complementary", { name: "Inspector" }).textContent).toContain("My Game.adproj");
  });

  it("keeps the dialog open and explains a failure", async () => {
    const user = await start();
    await user.keyboard("{Control>}n{/Control}");
    const dialog = screen.getByRole("dialog", { name: "New project" });
    await user.type(within(dialog).getByLabelText("Name"), "Taken");
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(screen.getByRole("alert").textContent).toBe("Taken already exists.");
    expect(dialog.contains(screen.getByRole("alert"))).toBe(true);
  });

  it("flags a missing recent project instead of offering to open it", async () => {
    await start();
    expect(screen.getByRole("button", { name: /Old.*gone/ })).toHaveProperty("disabled", true);
    expect(screen.getByText("Not found")).toBeDefined();
  });

  it("switches workspace by keyboard and only saves when a project is open", async () => {
    const user = await start();
    await user.keyboard("{Control>}3{/Control}");
    expect(screen.getByRole("main", { name: "Music Studio" })).toBeDefined();
    await user.keyboard("{Control>}s{/Control}");
    expect(calls.map(([c]) => c)).not.toContain("save_project");
  });

  it("disables what is not built yet", async () => {
    await start();
    for (const name of ["Play", "Stop", "Undo", "Redo", /Export$/]) {
      expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    }
  });
});
