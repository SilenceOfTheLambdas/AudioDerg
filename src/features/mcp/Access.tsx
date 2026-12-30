import { Unplug } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";
import { Button } from "../../design-system/Button.tsx";
import { ipc, type McpCall } from "../../lib/ipc.ts";
import { guard, useStore } from "../../lib/store.ts";
import { sessionTools, ToolError } from "./tools.ts";

type Grant = { config: object; edit: boolean };
const access = create<{ grant: Grant | null; busy: boolean; last: string }>(() => ({
  grant: null,
  busy: false,
  last: "",
}));
let epoch = 0;

async function revoke() {
  ++epoch;
  access.setState({ grant: null, busy: false, last: "" });
  await guard(ipc.revokeMcp);
}

useStore.subscribe((s, previous) => {
  const old = previous.app?.project;
  const next = s.app?.project;
  if (old?.id !== next?.id || old?.path !== next?.path) {
    // The native session has already revoked on close/adopt.
    ++epoch;
    access.setState({ grant: null, busy: false, last: "" });
  }
});

async function enable(projectId: string, edit: boolean) {
  const started = ++epoch;
  const active = () => epoch === started;
  const execute = sessionTools(projectId, edit, active);
  const receive = async (call: McpCall) => {
    if (!active()) return;
    access.setState({ last: call.name });
    let result: object;
    try {
      const data = await execute(call);
      result = { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    } catch (e) {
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
    if (active()) await guard(() => ipc.mcpReply(call.id, result));
  };
  access.setState({ busy: true });
  await guard(async () => {
    const config = await ipc.grantMcp(projectId, edit, receive);
    if (active()) access.setState({ grant: { config, edit } });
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
  const { grant, busy, last } = access();
  const [edit, setEdit] = useState(false);
  const [reveal, setReveal] = useState(false);
  if (!project) return <p className="text-text-muted">Open a project to grant a local agent access.</p>;
  return (
    <>
      <p className="text-text-muted">
        Share “{project.name}”, library names, the Sound FX graph and audio measurements with a trusted MCP
        client. Its agent may send this information to its provider. Audio files and paths stay local.
      </p>
      {grant ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{grant.edit ? "Editing enabled" : "Inspection only"}</strong>
            <Button onClick={() => void revoke()}>Revoke access</Button>
          </div>
          <p>
            Paste this temporary stdio configuration into your client. It contains a private token. Closing or
            switching projects ends access.
          </p>
          <Button aria-expanded={reveal} onClick={() => setReveal(!reveal)}>
            {reveal ? "Hide configuration" : "Show configuration"}
          </Button>
          {reveal && (
            <textarea
              readOnly
              aria-label="MCP configuration"
              className="control block h-56! w-full select-text py-2 font-mono text-xs"
              rows={10}
              value={JSON.stringify(grant.config, null, 2)}
              onFocus={(e) => e.target.select()}
            />
          )}
          <p role="status" className="text-text-muted">
            {last ? `Last request · ${last}` : "Waiting for the first request"}
          </p>
        </>
      ) : (
        <>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} /> Allow
            creating and editing sounds, controlling playback and saving new variations
          </label>
          <Button
            disabled={busy}
            onClick={() => {
              setReveal(false);
              void enable(project.id, edit);
              setEdit(false);
            }}
          >
            Enable MCP
          </Button>
        </>
      )}
    </>
  );
}
