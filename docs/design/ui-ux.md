# UI/UX specification

Status: the **Signal** look was approved and built on 2026-12-30. The Sound and Music screens change again with the graph editor, synth generator and beat systems ([roadmap](../roadmap/roadmap.md#redesign)). Wireframes are structural.

## Look

Neutral graphite, no outlines, one typeface. Colour is reserved for sound: waveforms, notes, curves, dials and what is switched on. The main action on a screen is a white pill.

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
| `accent-music`      | `#B6A2FF`                                         | accent in the Music Studio                |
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
│ ◆ My Game  + ▢ ⭳   (Overview Sound Music Editor Library Exports ⚙)  ↶ ↷ [Export] │ 56
│                                                      ╭─────────────╮ │
│                                                      │ Inspector   │ │
│                     workspace                        │ (selection) │ │
│                                                      ╰─────────────╯ │
│                        ( ▶  ■  ⟳  00:00:01.250 )           🔊 ──●── │ 72
└──────────────────────────────────────────────────────────────────────┘
                                                        288 (collapsible)
```

The tabs drop their labels when the window or the interface scale leaves no room. Collections are chosen from the library's filter bar.

## Overview

Project name and location, recent assets (playable), "New sound", "New loop", "Import". Empty project: those three actions only.

## Sound FX Studio

```text
┌ Category ▾   Preset ▾ ────────────────────────────────────┐
│ Duration ──●── 0.80s   Pitch ──●── +0   Intensity ──●── 60│
│ Texture  ──●── 40      Random ──●── 25  Variations [8]    │
│ Seed 48213907 🔒🎲                     ▸ Advanced  [Generate]
├───────────────────────────────────────────────────────────┤
│  main waveform of selected variation                      │
├───────────────────────────────────────────────────────────┤
│ 1 ▂▅▇▃▁ 0.80s ★ │ 2 ▃▇▅▂▁ │ 3 ▁▆▇▄▂ │ 4 …   A/B  [Save] │
└───────────────────────────────────────────────────────────┘
```

Advanced opens a layer editor in place below the basic controls.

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

## Audio Editor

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
- **Settings:** Audio (device, buffer size, test tone), Projects, Appearance (UI scale), Shortcuts, About and licences.

## Interaction

| Action                        | Shortcut                 |
| ----------------------------- | ------------------------ |
| Play/pause · stop             | Space · Shift+Space      |
| Undo · redo                   | Ctrl+Z · Ctrl+Shift+Z    |
| Save · export · import        | Ctrl+S · Ctrl+E · Ctrl+I |
| Generate                      | Ctrl+Enter               |
| Loop toggle                   | L                        |
| Split at playhead · duplicate | S · Ctrl+D               |
| Zoom                          | Ctrl+wheel, `+`/`-`      |
| Audition variation            | 1–9                      |
| Workspaces                    | Ctrl+1…7                 |

- Single-key shortcuts are ignored while a text field has focus; Space on a focused button activates that button.
- Every slider and dial has an editable number, arrow-key steps (Shift = ×10) and double-click reset. Dials turn by dragging up or down; Shift makes the drag finer.
- The timeline and waveform are keyboard operable: arrows move the playhead or clip, and canvas content has a parallel accessible description.
- Job progress is a percentage only when the source reports one; otherwise an indeterminate bar with elapsed time.
- Errors say what happened and offer the next action. No modal dialogs for recoverable errors.
