# UI/UX specification

Status: the **Signal** look was approved and built on 2026-12-30. The graph editor followed the same day. The Music screen changes again with the synth generator and beat systems ([roadmap](../roadmap/roadmap.md#redesign)). Wireframes are structural.

## Look

Neutral graphite, no outlines, one typeface. Colour is reserved for sound: waveforms, notes, curves, dials and what is switched on. The main action on a screen is a white pill.

On Linux the native GTK title bar continues the graphite window background above the toolbar. It centres the application name and groups minimise, maximise/restore and close on the right. GTK supplies the window icons, padding and hover states so KDE decorations render correctly. Other platforms keep their system title bars.

## Tokens

| Token               | Value                                             | Use                                       |
| ------------------- | ------------------------------------------------- | ----------------------------------------- |
| `canvas`            | `#0B0C0E`                                         | what sound is drawn on                    |
| `bg`                | `#101113`                                         | window                                    |
| `panel`             | `#1A1B1F`                                         | inspector, cards, tab strips              |
| `elevated`          | `#26282D`                                         | buttons, fields, transport, selected rows |
| `border`            | `#2B2D32`                                         | decorative dividers                       |
| `control-border`    | `#6F737C`                                         | checkbox outlines                         |
| `text`              | `#F1F1EF`                                         | primary; fill of the main button          |
| `text-muted`        | `#A3A6AD`                                         | secondary                                 |
| `accent-sfx`        | `#5FD4FF`                                         | accent everywhere but Music               |
| `accent-music`      | `#B6A2FF`                                         | accent in Ambience and Music     |
| `voice-1`–`voice-5` | `#5FD4FF` `#FF8A5C` `#FFD84D` `#B6A2FF` `#7BE495` | parts, lanes, tracks and dials            |
| `warning`           | `#FFD84D`                                         | warnings, mute and solo                   |
| `danger`            | `#FF8478`                                         | errors, clipping                          |

Components use `accent`; the app shell points it at the right studio. Contrast is checked in `contrast.test.ts`: text at 4.5:1 on every surface, checkbox outlines at 3:1. Fields and buttons are filled shapes with a label or value rather than outlines.

Type: Instrument Sans 13 px medium, tabular figures. Spacing: 4 px grid. Controls 32 px high; buttons are pills, fields 10 px radius, panels 16 px.

Shared controls live in `src/design-system/` (`Button`, `Segmented`, `Range`, `Field`, `Dialog`, `Waveform`); `Knob` and `Slider` are two faces of the same control in `src/features/sfx/Slider.tsx`.

## Logo

A dragon head whose frill is made of level bars. `src-tauri/icons/logo.svg` is the master; `logo-small.svg` has three thicker bars and is used at 48 px and below. The PNG, ICO and ICNS files beside them are rendered from these two.

## Shell

```text
┌──────────────────────────────────────────────────────────────────────┐
│ ◆ My Game ▾ Saved   (Home Sounds Ambience Music Audio ⚙)    ↶ ↷ [Export] │ 56
│ What the open section is for, in one line                            │
│                                                      ╭─────────────╮ │
│                                                      │ Inspector   │ │
│                     workspace                        │ (selection) │ │
│                                                      ╰─────────────╯ │
│                        ( ▶  ■  ⟳  00:00:01.250 )           🔊 ──●── │ 72
└──────────────────────────────────────────────────────────────────────┘
                                                        288 (collapsible)
```

The tabs drop their labels when the window or the interface scale leaves no room. Collections are chosen from the library's filter bar.

The project name opens the **Project** menu (new, open, recent, save, save as, show folder, all sounds, export history, close). Arrow keys move through it and Escape closes it. Beside the name: **Saved**, **Saving…** or **Not saved**. Library and Exports have no tab; they are reached from the menu.

**Library panel** (Sounds, Music, Audio): a 240 px column on the left with search, a favourites filter, **My sounds** and **Built-in** (grouped by category). A row plays with its button, selects on click and is used on double-click or Enter. It is dragged to the timeline with the pointer: a dashed outline shows where it lands and at which bar, or says the spot is occupied; a **New track** row appears below the last one; Escape cancels. Below 1440 px (times the interface scale) opening the panel folds the inspector, and opening the inspector hides the panel.

## Home

Project name and location, recent sounds (playable), and a card for each way of starting: quick variations, graph, riser or drone, soundscape, loop, import.

## Sounds

Three views. **Design** breeds risers, sweeps and drones (below). **Graph** builds a sound; **Quick** turns a preset's dials and makes variations. "Open in graph" takes the variation in front from Quick to Graph.

```text
│ name · New, not in library / Changed / Saved    New ▾ Open ▾ Save  Save as new
┌ (Graph|Quick|Design)  [Auto-play]      1 2 3 4 [Variations] [Save] ┐
│ ● Oscillator Noise Sample ● Filter Drive … ● Echo … ● Curve LFO      │
│  ┌Oscillator┐   ┌Filter┐   ┌Level┐                                   │
│  │ ∿∿  880Hz├───┤ ▁▃▅  ├───┤ ▇▅▂ ├──┐ ┌Output┐                       │
│  └─●Pitch───┘   └●─────┘   └●────┘  └─┤ ▇▅▃  │              − + ⛶   │
│    ┆ ┌Curve┐     ┆ ┌LFO┐    ┆ ┌Curve┐ └──────┘                       │
│ (Trim and fades) (Pitch · Oscillator) (Volume · Level)  Add a curve… │
│ ▇▇▆▆▅▅▄▄▃▃▂▂▁▁  waveform with the chosen curve drawn over it         │
└──────────────────────────────────────────────────────────────────────┘
```

- Sound runs left to right on solid wires. Curves and LFOs sit below what they move, on dotted wires.
- Each module draws what it does over how loud it is through the sound. When zoomed out, names grow and small print goes.
- A new module is heard at once: effects go after the selected module, or before the output; curves and LFOs move the selected module. Removing a module joins its neighbours.
- Drag from a module's outlet to another module, or to one of its ports. The same can be done with "Connect to…" in the inspector, which also sets depths.
- The graph is rendered again after each change. If the sound is looping it carries on with the change in it; otherwise "Auto-play" plays it again.
- Choosing a variation puts its graph on the canvas, so changing it starts from there. Undo goes back.
- Checkboxes beside variations in Quick, Graph and Design mark the export set. The count, Select all or Clear, and Save & export sit beside the results. A checked sound can be auditioned or compared without changing the set. Once all checked sounds are saved, the action reads Export selected.
- The library uses separate checkboxes for export and keeps the inspector on the focused row. Missing files cannot be checked. The batch dialog previews filenames and flags replacements. The `{index}` token counts from 01 in export order. Conflicting names receive suffixes unless replacement is enabled, in which case duplicate destinations block the export.
- Wheel zooms, Shift+wheel or dragging the background pans, arrows move the selected module, Delete removes it.

The graph has a header naming the sound and saying whether the library has it. **Save** renders what is on the canvas and, for an opened sound, saves it over that sound: clips follow, the old audio is kept as an earlier version and can be restored from the sound's library details. Undo across **New** or **Open** returns to the previous sound, and Save then belongs to that one again.

### Design

Design shows the waveform, peak level and playback controls above two parent slots and four selectable variations. The inspector edits duration, pitch, filter travel, noise, spread, reverb and seed. Select a parent to recall it or use Set A/B to replace it. Mutation controls how far children can stray. The breed seed advances after each batch. Ctrl+Enter breeds, and undo restores the previous batch and seed.

## Ambience

```text
┌ Mood  Key  Length  Seed  [New soundscape] ───────────────────────────┐
│ ┌ sound pad ┐  (On) Drone    ──────●───                              │
│ │        ●  │  (On) Chords   ──────●───                              │
│ │           │  (On) Arp      ──────●───  ⚂                           │
│ └───────────┘  D major · 16 bars · 0:58   Tempo  Reverb  ☑ Loops     │
│ [Dmaj7] [Gmaj9] [Bm] [A7]  step ▾  kind ▾  [New chords]  length ▾    │
│ journey: a line over the waveform, with the heights layers join at    │
│ [▶ Play]                    [Send to Music]  name  [Save to library] │
└──────────────────────────────────────────────────────────────────────┘
Inspector: the picked layer's busyness, joining height and four corner sounds
```

- The pad blends the four corner sounds of the picked layer: right is brighter, up is more movement. Drag, or move the dot with the arrow keys.
- The journey is one line over the whole piece: higher opens the filter, brings layers in and adds reverb. Click to add a point, double-click or Delete to remove it, arrows to move it.
- Every change is rendered again and, if playing, swapped in at the same position. Undo and redo cover all of it.
- Send to Music adds one track of editable patterns per layer after what is already there. Save to library keeps the piece exactly as it sounds, with loop points, ready to export.

## Music Studio

```text
┌ 120 BPM  C minor  4/4 │ [Generate loop] [Import] │ Snap: Bar ┐
├──────────────┬───────────────────────────────────────────────┤
│              │ 1     2     3     4     5     6   ▏loop▕      │
│ ● Drums  M S │ [▇▇▇▇▇▇▇▇▇][▇▇▇▇▇▇▇▇▇]                        │
│   vol ─● pan │                                               │
│ ● Bass   M S │ [▅▅▅▅▅▅▅▅▅]     [▅▅▅▅▅]                       │
│ ● Harmony    │        [▃▃▃▃▃▃▃▃▃▃▃▃▃]                        │
│ ● Melody     │                 [▂▆▂▆▂▆]                      │
│ + Track      │                                               │
├──────────────┴───────────────────────────────────────────────┤
│ Master ──●──  ▂▃▅▇ −3.1 dB                                   │
└──────────────────────────────────────────────────────────────┘
```

The timeline takes all spare height. Generation options open as a popover. Clip and track properties live in the inspector.

**Editing a clip:** double-click or Enter on a clip opens the graph of a sound made here, the pattern editor for a pattern, and the Audio view for anything else. A bar replaces the section's description: **Editing “Shot” from track Shot** and **Back to timeline**, which returns with the clip focused. Save updates the clip. If the longer sound would cover the next clip, the bar offers **Move what follows** (undone with Ctrl+Z in Music).

## Audio

```text
┌ asset name │ Trim Split Gain Fade Reverse Normalise Loop │ zoom ┐
│ ruler                                                          │
│ waveform L   ◢ fade      ▓▓ selection ▓▓            fade ◣     │
│ waveform R        ⟨loop start                  loop end⟩       │
│ overview strip                                                 │
└────────────────────────────────────────────────────────────────┘
Inspector: edit list (reorder not supported; toggle/remove), file info
```

## Asset Library, Exports, Settings

- **Library:** filter bar (search, type, category, tags, ★) above a virtualised list with mini waveforms; inspector shows metadata, licence, recipe.
- **Exports:** presets on the left; history table with status, path, "Show in folder", "Export again".
- **Settings:** Audio (device, buffer size, test tone), Projects, Appearance (UI scale), Shortcuts.
- **About:** from the Project menu. Version, what the app is, its licence, and every piece of third-party software with its licence text.

## Interaction

| Action                        | Shortcut                 |
| ----------------------------- | ------------------------ |
| Play/pause · stop             | Space · Shift+Space      |
| Undo · redo                   | Ctrl+Z · Ctrl+Shift+Z    |
| Save · export · import        | Ctrl+S · Ctrl+E · Ctrl+I |
| Save project as               | Ctrl+Shift+S             |
| Show or hide the library      | Ctrl+B                   |
| Menu for the selected item    | Right-click · Shift+F10  |
| Generate                      | Ctrl+Enter               |
| Loop toggle                   | L                        |
| Split at playhead · duplicate | S · Ctrl+D               |
| Zoom                          | Ctrl+wheel, `+`/`-`      |
| Audition variation            | 1–9                      |
| Toggle current variation for export | K |
| Workspaces                    | Ctrl+1…6                 |

- **Right-click** opens a menu for the thing under the pointer: a clip, a track, empty time, a library sound, a module, a wire or the graph canvas. It never offers anything that cannot be done some other way or undone, except that deleting a sound asks first. Text fields keep the system's own menu; elsewhere the web view's menu is turned off.
- Single-key shortcuts are ignored while a text field has focus; Space on a focused button activates that button.
- Every slider and dial has an editable number, arrow-key steps (Shift = ×10) and double-click reset. Dials turn by dragging up or down; Shift makes the drag finer.
- The timeline and waveform are keyboard operable: arrows move the playhead or clip, and canvas content has a parallel accessible description.
- Job progress is a percentage only when the source reports one; otherwise an indeterminate bar with elapsed time.
- Errors say what happened and offer the next action. No modal dialogs for recoverable errors.
