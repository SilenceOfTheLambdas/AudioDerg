# UI/UX specification

Status: proposed. Wireframes are structural; visual validation happens on the built app.

## Tokens

| Token            | Value     | Use                               |
| ---------------- | --------- | --------------------------------- |
| `bg`             | `#101318` | window                            |
| `panel`          | `#191E26` | sidebars, inspector               |
| `elevated`       | `#242B35` | menus, clips, inputs              |
| `border`         | `#343E4C` | decorative dividers               |
| `text`           | `#E8EDF4` | primary                           |
| `text-muted`     | `#9AA6B8` | secondary (added)                 |
| `control-border` | `#66758C` | input and slider outlines (added) |
| `accent-sfx`     | `#2DD4BF` | Sound FX                          |
| `accent-music`   | `#A78BFA` | Music                             |
| `warning`        | `#FBBF24` | warnings                          |
| `danger`         | `#F87171` | errors, clipping (added)          |

`border` is too faint to be the only outline of an interactive control (below 3:1), hence `control-border`. All contrast values get an automated check in Milestone 1.

Type: Inter 13 px base, 11 px minimum; JetBrains Mono for numbers. Spacing: 4 px grid. Radius: 6 px controls, 8 px panels. Controls 28 px high.

## Shell

```text
┌──────────────────────────────────────────────────────────────────────┐
│ ▣ My Game ▾   ↶ ↷                              Jobs(1)  Export  ⚙    │ 40
├───────────┬──────────────────────────────────────────┬───────────────┤
│ Overview  │                                          │ INSPECTOR     │
│ Sound FX  │                                          │ (selection)   │
│ Music     │             workspace                    │               │
│ Editor    │                                          │               │
│ Library   │                                          │               │
│ Exports   │                                          │               │
│ Settings  │                                          │               │
│ ───────── │                                          │               │
│ Collections                                          │               │
├───────────┴──────────────────────────────────────────┴───────────────┤
│ ▶ ■ ⟳   00:00:01.250   ───●─────────────   Out ▂▃▅  Vol ──●  Device │ 48
└──────────────────────────────────────────────────────────────────────┘
  200 (collapses to 48)                                   280 (collapsible)
```

At 1280 × 720 the sidebar collapses to icons, leaving 952 px of workspace with the inspector open and 1232 px with it hidden.

## Overview

Project name and location, recent assets (playable), "New sound", "New loop", "Import". Empty project: those three actions only.

## Sound FX Studio

```text
┌ [Procedural | AI]   Category ▾   Preset ▾ ────────────────┐
│ Duration ──●── 0.80s   Pitch ──●── +0   Intensity ──●── 60│
│ Texture  ──●── 40      Random ──●── 25  Variations [8]    │
│ Seed 48213907 🔒🎲                     ▸ Advanced  [Generate]
├───────────────────────────────────────────────────────────┤
│  main waveform of selected variation                      │
├───────────────────────────────────────────────────────────┤
│ 1 ▂▅▇▃▁ 0.80s ★ │ 2 ▃▇▅▂▁ │ 3 ▁▆▇▄▂ │ 4 …   A/B  [Save] │
└───────────────────────────────────────────────────────────┘
```

Advanced opens a layer editor in place below the basic controls. AI mode replaces the controls with a prompt field and provider-declared options, and names the service that will receive the prompt.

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
- **Settings:** Audio (device, buffer size, test tone), Projects, Providers (key entry, status, what is sent), Appearance (UI scale), Shortcuts, About and licences.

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
- Every slider has an editable number, arrow-key steps (Shift = ×10) and double-click reset.
- The timeline and waveform are keyboard operable: arrows move the playhead or clip, and canvas content has a parallel accessible description.
- Job progress is a percentage only when the source reports one; otherwise an indeterminate bar with elapsed time.
- Errors say what happened and offer the next action. No modal dialogs for recoverable errors.
