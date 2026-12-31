// Connecting a client. Done once: the entry holds nothing that changes.
import { useEffect, useState } from "react";
import { Button } from "../../design-system/Button.tsx";
import type { McpClientState } from "../../generated/McpClientState.ts";
import type { McpSetup } from "../../generated/McpSetup.ts";
import { ipc } from "../../lib/ipc.ts";
import { guard } from "../../lib/store.ts";

const STATES: Record<McpClientState, string> = {
  missing: "Not found on this computer",
  absent: "Not set up",
  added: "Set up",
  different: "Has an older or different entry",
};

function Copy({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      aria-label={`Copy ${label}`}
      onClick={() =>
        void guard(async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        })
      }
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function ByHand({ command, args }: McpSetup) {
  const json = JSON.stringify({ mcpServers: { audioderg: { command, args } } }, null, 2);
  const fields = [
    ["Command", command],
    ["Arguments", args.join(" ")],
  ] as const;
  return (
    <details>
      <summary className="cursor-pointer">Set up by hand (Delta and other clients)</summary>
      <div className="mt-2 space-y-2">
        <p className="text-text-muted">
          Add a local (stdio) server named audioderg. It needs no password or environment variables.
        </p>
        {fields.map(([name, value]) => (
          <div key={name} className="flex items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2">
              <span className="w-20 shrink-0 text-text-muted">{name}</span>
              <input
                readOnly
                value={value}
                onFocus={(e) => e.target.select()}
                className="control min-w-0 flex-1 select-text font-mono text-xs"
              />
            </label>
            <Copy label={name.toLowerCase()} text={value} />
          </div>
        ))}
        <p className="text-text-muted">For clients that take JSON:</p>
        <textarea
          readOnly
          aria-label="MCP configuration"
          rows={9}
          value={json}
          onFocus={(e) => e.target.select()}
          className="control block h-44! w-full select-text py-2 font-mono text-xs"
        />
        <Copy label="configuration" text={json} />
      </div>
    </details>
  );
}

export function ClientSetup() {
  const [setup, setSetup] = useState<McpSetup | null>(null);
  /** The client being changed. */
  const [busy, setBusy] = useState("");
  useEffect(() => {
    void guard(async () => setSetup(await ipc.mcpSetup()));
  }, []);
  const change = (id: string, command: (id: string) => Promise<McpSetup>) => {
    setBusy(id);
    void guard(async () => setSetup(await command(id))).then(() => setBusy(""));
  };
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Connect a client</h3>
      <p className="text-text-muted">Set up once. It keeps working between sessions and projects.</p>
      {!setup ? (
        <p role="status" className="text-text-muted">
          Looking for clients…
        </p>
      ) : (
        <>
          <ul aria-label="MCP clients" className="space-y-1">
            {setup.clients.map((client) => (
              <li key={client.id} className="flex items-center gap-2">
                <span className="w-28">{client.name}</span>
                <span className="min-w-0 flex-1 text-text-muted">
                  {busy === client.id ? "Working…" : STATES[client.state]}
                </span>
                {(client.state === "absent" || client.state === "different") && (
                  <Button
                    disabled={busy !== ""}
                    aria-label={`${client.state === "absent" ? "Add to" : "Update"} ${client.name}`}
                    onClick={() => change(client.id, ipc.mcpRegister)}
                  >
                    {client.state === "absent" ? "Add" : "Update"}
                  </Button>
                )}
                {(client.state === "added" || client.state === "different") && (
                  <Button
                    disabled={busy !== ""}
                    aria-label={`Remove from ${client.name}`}
                    onClick={() => change(client.id, ipc.mcpUnregister)}
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <ByHand {...setup} />
        </>
      )}
    </div>
  );
}
