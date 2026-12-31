// The right-click menu. Whatever is clicked says what can be done to it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { focusFirst, MenuItem, menuKeys } from "./Menu.tsx";

export type MenuEntry =
  { label: string; keys?: string; disabled?: boolean; detail?: string; run: () => unknown } | "separator";

type Open = {
  x: number;
  y: number;
  /** What the menu is for, read out by a screen reader. */
  label: string;
  entries: MenuEntry[];
  /** Where the keyboard goes back to. */
  from: HTMLElement | null;
};

const useMenu = create<{ open: Open | null }>(() => ({ open: null }));

type At = {
  clientX: number;
  clientY: number;
  preventDefault: () => void;
  stopPropagation: () => void;
};

/** Show a menu where `event`, a `contextmenu` event, happened. */
export function openMenu(event: At, label: string, entries: MenuEntry[]) {
  event.preventDefault();
  event.stopPropagation();
  const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  useMenu.setState({ open: { x: event.clientX, y: event.clientY, label, entries, from } });
}

export const closeMenu = () => useMenu.setState({ open: null });

/** Text being typed keeps the system's own menu, for cut, copy and paste. */
const TEXT = 'textarea, [contenteditable="true"], input:not([type="range"]):not([type="checkbox"])';

function onContextMenu(event: MouseEvent) {
  if (event.target instanceof Element && event.target.matches(TEXT)) return;
  // Elsewhere the web view would offer to reload the app.
  event.preventDefault();
}

/** Shift+F10 and the Menu key open the menu of whatever has focus. */
function onKeyDown(event: KeyboardEvent) {
  if (!(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) return;
  const focus = document.activeElement;
  if (!(focus instanceof HTMLElement) || focus.matches(TEXT)) return;
  event.preventDefault();
  const box = focus.getBoundingClientRect();
  focus.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: box.left + Math.min(24, box.width / 2),
      clientY: box.top + box.height / 2,
    }),
  );
}

function Shown({ open }: { open: Open }) {
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: open.x, top: open.y });

  // Kept inside the window: flipped to the other side of the pointer if need be.
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    if (!box) return;
    const inside = (point: number, size: number, room: number) =>
      point + size <= room - 4 ? point : Math.max(4, Math.min(point - size, room - size - 4));
    setAt({
      left: inside(open.x, box.width, window.innerWidth),
      top: inside(open.y, box.height, window.innerHeight),
    });
    focusFirst(menu.current);
  }, [open]);

  useEffect(() => {
    const outside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) closeMenu();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("wheel", outside, true);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("wheel", outside, true);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, []);

  const close = () => {
    closeMenu();
    open.from?.focus();
  };

  return (
    <div
      ref={menu}
      role="menu"
      aria-label={open.label}
      tabIndex={-1}
      onKeyDown={(e) => menuKeys(e, menu.current, close)}
      className="fixed z-50 max-h-[calc(100vh-8px)] w-60 overflow-y-auto rounded-2xl bg-elevated p-1.5 shadow-xl shadow-black/60"
      style={at}
    >
      {open.entries.map((entry, i) =>
        entry === "separator" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list does not change while open
          <hr key={i} className="my-1 border-border" />
        ) : (
          <MenuItem
            key={entry.label}
            label={entry.label}
            keys={entry.keys}
            detail={entry.detail}
            disabled={entry.disabled}
            onClick={() => {
              // Focus goes back first, so that the action may move it on.
              close();
              void entry.run();
            }}
          />
        ),
      )}
    </div>
  );
}

/** Put once, at the top of the app. */
export function ContextMenu() {
  const open = useMenu((m) => m.open);
  useEffect(() => {
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      closeMenu();
    };
  }, []);
  return open ? <Shown key={`${open.x}:${open.y}:${open.label}`} open={open} /> : null;
}
