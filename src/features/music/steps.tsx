// How a note and its instrument are drawn, wherever that is.
import type { CSSProperties } from "react";
import type { Note } from "../../generated/Note.ts";

/** The colour of a part, the same everywhere it is drawn. */
export const voice = (index: number) => `var(--color-voice-${(index % 5) + 1})`;

/** A note's strength, and whether it rolls or is left to chance. */
export function Hit({ note, color, fill }: { note: Note; color: string; fill: CSSProperties }) {
  const roll = note.roll ?? 1;
  return (
    <span
      className="absolute inset-x-0 bottom-0 rounded-[5px]"
      style={{
        ...fill,
        background:
          roll > 1
            ? `repeating-linear-gradient(90deg, ${color} 0 calc(${100 / roll}% - 2px), transparent calc(${100 / roll}% - 2px) ${100 / roll}%)`
            : color,
      }}
    >
      {note.chance !== undefined && (
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 text-center text-[9px] font-semibold text-bg"
        >
          {Math.round(note.chance * 100)}
        </span>
      )}
    </span>
  );
}

export const settings = (note: Note) =>
  `velocity ${Math.round(note.velocity * 100)}%, chance ${Math.round((note.chance ?? 1) * 100)}%, ${note.roll ?? 1} ${note.roll ? "hits" : "hit"}`;
