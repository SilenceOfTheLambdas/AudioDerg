import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, test, vi } from "vitest";
import type { GenerateRequest } from "../../generated/GenerateRequest.ts";
import { type Sound, useSfx } from "./store.ts";

test("each finished render is shown while newer changes wait", async () => {
  const asked: number[] = [];
  const finish: (() => void)[] = [];
  mockIPC((command, args) => {
    if (command !== "generate") return null;
    const { request } = args as { request: GenerateRequest };
    asked.push(request.pitch);
    const id = asked.length;
    return new Promise((resolve) => finish.push(() => resolve({ id, request, variations: [] })));
  });
  const sound: Sound = {
    presetId: "",
    durationSecs: 1,
    pitch: 0,
    randomness: 0,
    seed: 1,
    graph: { nodes: [], wires: [] },
  } as unknown as Sound;
  useSfx.setState({ sound, mode: "graph", autoPlay: false });
  const change = (pitch: number) => useSfx.getState().edit((s) => ({ ...s, pitch }));

  change(1);
  change(2);
  change(3);
  await vi.waitFor(() => expect(finish.length).toBe(1));
  finish[0]?.();
  await vi.waitFor(() => expect(finish.length).toBe(2));
  expect(useSfx.getState().generation?.id).toBe(1);
  finish[1]?.();
  await vi.waitFor(() => expect(useSfx.getState().generation?.id).toBe(2));
  expect(asked).toEqual([1, 3]);
});
