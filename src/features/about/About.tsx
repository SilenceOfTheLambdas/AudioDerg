import { useEffect, useState } from "react";
import licence from "../../../LICENSE?raw";
import { version } from "../../../package.json";
import { Button } from "../../design-system/Button.tsx";
import { Dialog } from "../../design-system/Dialog.tsx";
import { Logo } from "../../design-system/Logo.tsx";
import { useStore } from "../../lib/store.ts";

type Notices = typeof import("./notices.json");
type Component = Notices["components"][number];

const TEXT =
  "max-h-48 overflow-auto rounded-lg bg-canvas p-3 text-xs whitespace-pre-wrap text-text-muted select-text";

/** One piece of software, with its licence text once opened. */
function Row({ component, texts }: { component: Component; texts: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer rounded-md py-0.5 hover:bg-elevated">
          {component.name} <span className="text-text-muted">{component.version}</span>
          <span className="float-right pr-1 text-text-muted">{component.licence}</span>
        </summary>
        {open && (
          <div className="space-y-1 py-1">
            <p className="break-all text-text-muted select-text">Source: {component.url}</p>
            {component.texts.map((i) => (
              <pre key={i} className={TEXT}>
                {texts[i]}
              </pre>
            ))}
          </div>
        )}
      </details>
    </li>
  );
}

/** Everything AudioDerg is built from. Read only when asked for: it is large. */
function ThirdParty() {
  const [notices, setNotices] = useState<Notices | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  useEffect(() => {
    import("./notices.json").then(
      (module) => setNotices(module.default),
      () => setFailed(true),
    );
  }, []);
  if (failed)
    return <p className="text-danger">The list could not be read. It is also in THIRD-PARTY-NOTICES.</p>;
  if (!notices) return <p className="text-text-muted">Reading the list…</p>;
  const wanted = search.trim().toLowerCase();
  const shown = notices.components.filter(
    (c) => !wanted || `${c.name} ${c.licence}`.toLowerCase().includes(wanted),
  );
  return (
    <div className="space-y-2">
      <input
        aria-label="Search third-party software"
        placeholder={`Search ${notices.components.length} by name or licence`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="control w-full bg-elevated"
      />
      {shown.length === 0 ? (
        <p className="text-text-muted">Nothing matches.</p>
      ) : (
        <ul aria-label="Third-party software" className="max-h-64 overflow-y-auto">
          {shown.map((c) => (
            <Row key={`${c.name} ${c.version}`} component={c} texts={notices.texts} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function About() {
  const close = () => useStore.getState().openDialog(null);
  const [listing, setListing] = useState(false);
  return (
    <Dialog title="About AudioDerg" onClose={close}>
      <div className="space-y-3">
        <div className="flex items-center gap-4">
          <Logo size={64} />
          <div>
            <p>
              <span className="text-base font-semibold">AudioDerg</span>{" "}
              <span className="text-text-muted">version {version}</span>
            </p>
            <p>Make sound effects and music for games, on your own computer.</p>
            <p className="text-text-muted">
              Its sounds come from synthesis, not from AI. Free and open source.
            </p>
          </div>
        </div>
        <details>
          <summary className="cursor-pointer">Licence (MIT)</summary>
          <pre className={`mt-1 ${TEXT}`}>{licence}</pre>
        </details>
        <details onToggle={(e) => e.currentTarget.open && setListing(true)}>
          <summary className="cursor-pointer">Third-party software</summary>
          <div className="mt-1">{listing && <ThirdParty />}</div>
        </details>
        <div className="flex justify-end">
          <Button variant="primary" onClick={close}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
