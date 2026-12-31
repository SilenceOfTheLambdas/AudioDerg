import { Unplug } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";
import { Button } from "../../design-system/Button.tsx";
import type { McpOnOpen } from "../../generated/McpOnOpen.ts";
import { ipc, type McpCall } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { type Sound, useSfx } from "../sfx/store.ts";
import { ClientSetup } from "./Setup.tsx";
import { sessionTools, summary, ToolError } from "./tools.ts";

type Grant = { edit: boolean };
type Access = {
  grant: Grant | null;
  busy: boolean;
  /** What the agent has done under this grant, newest first. */
  history: { id: number; text: string }[];
  /** The agent's working copy. */
  made: Sound | null;
};
const none = { grant: null, busy: false, history: [], made: null };
const access = create<Access>(() => none);
/** How much of the history is kept. */
const SHOWN = 8;
let epoch = 0;

async function revoke() {
  ++epoch;
  access.setState(none);
  await guard(ipc.revokeMcp);
}

useStore.subscribe((s, previous) => {
  const old = previous.app?.project;
  const next = s.app?.project;
  if (old?.id !== next?.id || old?.path !== next?.path) {
    // The native session has already revoked on close/adopt.
    ++epoch;
    access.setState(none);
    const onOpen = s.app?.settings.mcpOnOpen;
    if (next && onOpen && onOpen !== "off") void enable(next.id, onOpen === "edit");
  }
});

async function enable(projectId: string, edit: boolean) {
  const started = ++epoch;
  const active = () => epoch === started;
  const execute = sessionTools(projectId, edit, active, (made) => {
    if (active()) access.setState({ made });
  });
  const receive = async (call: McpCall) => {
    if (!active()) return;
    let result: object;
    let text: string;
    try {
      const data = await execute(call);
      text = summary(call, data);
      result = { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    } catch (e) {
      text = `${call.name} was refused`;
      // Native error details can include file paths. Keep these in the desktop.
      result = {
        isError: true,
        content: [
          {
            type: "text",
            text:
              e instanceof ToolError
                ? e.message
                : "AudioDerg could not complete this request. Inspect the session and check the app.",
          },
        ],
      };
    }
    if (!active()) return;
    access.setState(({ history }) => ({ history: [{ id: call.id, text }, ...history].slice(0, SHOWN) }));
    await guard(() => ipc.mcpReply(call.id, result));
  };
  access.setState({ busy: true });
  await guard(async () => {
    await ipc.grantMcp(projectId, edit, receive);
    if (active()) access.setState({ grant: { edit } });
  });
  if (active()) access.setState({ busy: false });
}

export function RevokeAgent() {
  const grant = access((s) => s.grant);
  if (!grant) return null;
  const title = `Revoke MCP access (${grant.edit ? "editing" : "inspection only"})`;
  return (
    <Button aria-label={title} title={title} className="text-warning" onClick={() => void revoke()}>
      <Unplug size={14} /> MCP
    </Button>
  );
}

export function AgentAccess() {
  const project = useStore((s) => s.app?.project);
  const { grant, busy, history, made } = access();
  // Offered while the agent has something the Sound view does not show.
  const unseen = useSfx((s) => made !== null && s.sound !== made);
  const [edit, setEdit] = useState(false);
  const onOpen = useStore((s) => s.app?.settings.mcpOnOpen ?? "off");
  const changeSettings = useStore((s) => s.changeSettings);
  const choice = (
    <label className="flex flex-wrap items-center gap-3">
      When a project opens
      <select
        value={onOpen}
        onChange={(e) => void changeSettings({ mcpOnOpen: e.target.value as McpOnOpen })}
        className="control"
      >
        <option value="off">Leave MCP off</option>
        <option value="inspect">Enable MCP, inspection only</option>
        <option value="edit">Enable MCP with editing</option>
      </select>
    </label>
  );
  if (!project)
    return (
      <>
        <p className="text-text-muted">Open a project to grant a local agent access.</p>
        {choice}
        <ClientSetup />
      </>
    );
  return (
    <>
      <p className="text-text-muted">
        Share “{project.name}”, library names, the graph in Sounds, the arrangement and audio measurements
        with a trusted MCP client. Its agent may send this information to its provider. Audio files and paths
        stay local.
      </p>
      {grant ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{grant.edit ? "Editing enabled" : "Inspection only"}</strong>
            <Button onClick={() => void revoke()}>Revoke access</Button>
          </div>
          <p className="text-text-muted">
            While this is on, any program running under your account can connect. Closing or switching
            projects ends access.
          </p>
          {history.length ? (
            <ul aria-label="Agent activity" className="space-y-1 text-text-muted">
              {history.map((entry) => (
                <li key={entry.id}>{entry.text}</li>
              ))}
            </ul>
          ) : (
            <p role="status" className="text-text-muted">
              Waiting for the first request
            </p>
          )}
          {unseen && made && (
            <Button onClick={() => void useSfx.getState().openSound(made)}>Open the agent’s sound</Button>
          )}
        </>
      ) : (
        <>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} /> Allow
            creating and editing sounds and the arrangement, controlling playback and saving new variations
          </label>
          <Button
            disabled={busy}
            onClick={() => {
              void enable(project.id, edit);
              setEdit(false);
            }}
          >
            Enable MCP
          </Button>
        </>
      )}
      {choice}
      <ClientSetup />
    </>
  );
}
