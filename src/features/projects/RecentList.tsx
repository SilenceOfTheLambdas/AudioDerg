import { X } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { ipc } from "../../lib/ipc.ts";
import { useStore } from "../../lib/store.ts";

export function RecentList({ onOpen }: { onOpen: (path: string) => void }) {
  const { app, run, openDialog } = useStore();
  if (!app?.recents.length) return null;
  return (
    <section aria-label="Recent projects">
      <h3 className="mb-1 text-text-muted">Recent projects</h3>
      <ul className="max-h-60 overflow-auto rounded-md border border-border">
        {app.recents.map((recent) => (
          <li
            key={recent.path}
            className="flex items-center gap-2 border-b border-border px-2 py-1 last:border-b-0"
          >
            <button
              type="button"
              disabled={recent.missing}
              onClick={() => onOpen(recent.path)}
              className="min-w-0 flex-1 rounded-md py-0.5 text-left enabled:hover:text-accent-sfx disabled:opacity-60"
            >
              <span className="block truncate font-medium">{recent.name}</span>
              <span className="block truncate text-text-muted">{recent.path}</span>
            </button>
            {recent.missing && (
              <>
                <span className="text-warning">Not found</span>
                {/* Locating a moved project is just opening it from its new place. */}
                <Button onClick={() => openDialog("open")}>Locate…</Button>
              </>
            )}
            <Button
              variant="ghost"
              aria-label={`Remove ${recent.name} from recent projects`}
              title="Remove from this list. The project is not deleted."
              onClick={() => void run(() => ipc.forgetRecent(recent.path))}
            >
              <X size={14} />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
