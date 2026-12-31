# Usability plan

**Approved 2026-12-31. Stages 1 to 3 are built; 4 is not started.** Written against `bc77205`. It answers six requests: say what each section is for; clear Save, Save As and Open for projects; double-click a clip to adjust its sound; a better layout around saving and opening sounds; a library panel with built-in and own sounds; drag from the library onto the timeline.

## What the review found

| Area | Today | Why it confuses |
| --- | --- | --- |
| Tabs | Eight: Overview, Sound, Synth, Music, Editor, Library, Exports, Settings | Sound and Synth both make sounds (Synth also holds risers, sweeps and drones). "Editor" and Sound's graph both sound like editing. No screen says what it is for. |
| Projects | Three small unlabelled icons: +, folder, disk | Work is saved automatically, so "Save" only takes a checkpoint, and there is no Save As. Nothing shows whether work is saved. |
| Sound view | A preset menu where a name would be expected; a "Save" button | It never says which sound you are editing. **Every Save adds another library sound**, and clips keep playing the old one. |
| Timeline | Clips can be moved and trimmed | No way from a clip back to how it was made. |
| Library | A full tab; sounds are added to tracks from an "Add clip…" menu | You cannot see the library and the timeline together. |
| Bundled sounds | There are none as files. There are 25 factory presets, chosen from menus | They are invisible in the library. |

## Proposed layout

```text
┌ [Project ▾] My Game · Saved     Home  Sounds  Ambience  Music  Audio     ⚙  ↶ ↷ [Export] ┐
│╭ Library ───────╮                                                        ╭ Inspector ──╮│
││ Search…        │  Music — arrange sounds and patterns into a track      │             ││
││ ▾ My sounds    │  ┌───────────────────────────────────────────────┐     │             ││
││   Charge     ▶ │  │ Riser  [Charge ▁▃▅▇]                          │     │             ││
││   Shot       ▶ │  │ Shot               [Shot ▇▅▂]                 │     │             ││
││ ▾ Built-in     │  └───────────────────────────────────────────────┘     │             ││
││   Laser      ▶ │       ↑ drag from the library onto a track             │             ││
│╰────────────────╯                  ( ▶ ■ ⟳ 00:00 )                     ╰─────────────╯│
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

## Stages

Each stage is usable on its own and ends with tests and screenshots at 1280 × 720 and 1920 × 1080.

### 1. Projects and clear sections (size: medium)

- A named **Project** menu: New (Ctrl+N), Open (Ctrl+O), Open recent, Save (Ctrl+S), Save As (Ctrl+Shift+S), Show folder, Export history, Close. Open and Save As offer the system folder picker.
- **Saved / Saving… / Not saved** beside the project name.
- Automatic saving stays. **Save As** copies the whole project under a new name and carries on in the copy; the original keeps everything up to that moment.
- Tabs renamed and regrouped by what you want to do:

| Tab | For | Comes from |
| --- | --- | --- |
| Home | Start something, reopen recent work | Overview |
| Sounds | Make one-off effects: presets, graph, risers, sweeps, drones, variations | Sound, plus Synth's sound design |
| Ambience | Make long layered backgrounds | Synth's soundscape |
| Music | Arrange sounds and patterns into a track | Music |
| Audio | Trim, fade and clean up a recording or finished sound | Editor |

- Library becomes the side panel (stage 3), export history is reached from the Project menu (the export dialog only opens with a sound selected, so it was the wrong home), Settings stays an icon.
- One line under each tab saying what it is for, and empty screens that say the first thing to do.

### 2. Opening and saving sounds (size: medium)

- The Sounds view gets a header: the sound's name and its state (**New, not in library** / **Saved** / **Changed**).
- **New ▾** (blank, preset, riser/sweep/drone), **Open…** (from the library), **Save**, **Save as new**.
- **Save** updates the sound you opened, and every clip using it plays the new version. The previous version is kept so it can be restored; source files are never overwritten.
- Leaving an unsaved sound keeps it as a draft, as now.

Built as described, with these details: **Save as new** takes the next free name; Audio-view edits stay on the sound apart from a trim, whose positions mean nothing in new audio; a clip that cannot grow stops at the next one and says so; a sound that samples itself can only be saved as new. Earlier versions are restored from the sound's library details.

### 3. Library panel and drag to the timeline (size: large)

- A collapsible panel on the left of Sounds, Music and Audio, with search, play, favourites and tags.
- Two marked groups: **My sounds** (generated and imported) and **Built-in** (the factory presets, heard on demand). Using a built-in sound copies it into the project.
- Drag a sound onto a track, with a preview of where it lands and the usual snapping. Drop below the last track to make a new one. An occupied spot says so.
- "Add clip…" stays for the keyboard.
- Collections, bulk selection and export stay available from the panel's expanded view, the full library, which no longer has a tab.
- At 1280 × 720 the library and inspector cannot both be open and leave a useful timeline, so opening one folds the other.

### 4. Double-click to adjust (size: small, needs stage 2)

Double-click, or Enter, on a clip opens what made it:

| Clip | Opens |
| --- | --- |
| A sound made in Sounds | Its graph |
| A pattern | The pattern editor |
| An imported file or a kept soundscape | The Audio view (they have no graph) |

A bar at the top says **Editing “Shot” from track Shot** with **Back to timeline**. Save updates the clip in place (stage 2). If the new sound is longer and would overlap its neighbour, AudioDerg says so and offers to move what follows.

## Decisions (2026-12-31)

1. **Saving an existing sound** updates it everywhere it is used and keeps the old version.
2. **Bundled sounds** are the factory presets, shown as **Built-in**.
3. **The new tabs** are as proposed above.

## Not included

Third-party licence notices and an About screen (still needed before sharing the RPM), effects on tracks, and editing how a curve pushes a control through MCP.
