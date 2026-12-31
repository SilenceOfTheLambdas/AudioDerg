// What the Project menu and the right-click menu share.
import type { KeyboardEvent } from "react";

export function MenuItem(props: {
  label: string;
  keys?: string;
  disabled?: boolean;
  /** Shown on hover. */
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-label={props.label}
      title={props.detail}
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex w-full items-center justify-between gap-6 rounded-lg px-3 py-1.5 text-left hover:enabled:bg-panel focus:bg-panel disabled:opacity-40"
    >
      <span className="truncate">{props.label}</span>
      {props.keys && (
        <span aria-hidden className="text-text-muted">
          {props.keys}
        </span>
      )}
    </button>
  );
}

/** The items that can be moved to, in order. */
const items = (menu: Element | null) => [
  ...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled') ?? []),
];

export const focusFirst = (menu: Element | null) => items(menu)[0]?.focus();

/** Arrows, Home and End move; Escape and Tab close. */
export function menuKeys(event: KeyboardEvent, menu: Element | null, close: () => void) {
  // The menu keeps its own keys; app shortcuts stay out of it.
  if (!event.ctrlKey) event.nativeEvent.stopPropagation();
  if (event.key === "Escape" || event.key === "Tab") {
    event.preventDefault();
    return close();
  }
  const all = items(menu);
  const at = all.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  all[(to + all.length) % all.length]?.focus();
}
