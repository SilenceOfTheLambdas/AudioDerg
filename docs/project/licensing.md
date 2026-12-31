# Open-source and licensing strategy

Status: proposed. This is engineering guidance, not legal advice.

## Application licence

**MIT** (approved 2026-12-30), in [`LICENSE`](../../LICENSE). It is short and familiar; unlike Apache-2.0 it has no explicit patent grant. Contributions are accepted under the same terms, to be stated in `CONTRIBUTING.md`; no contributor agreement.

## Dependencies

Allow MIT, Apache-2.0, BSD, ISC, Zlib, Unicode. Review MPL-2.0 (Symphonia: file-level copyleft; fine to link, and modifications to its files must be published) and OFL-1.1 (fonts, keep licence text). Reject GPL/AGPL without an explicit decision. `cargo deny` and an npm audit enforce this; the About screen and [`THIRD-PARTY-NOTICES`](../../THIRD-PARTY-NOTICES) (installed with the app) list them. Both are generated: run `npm run notices` after changing a dependency; CI fails if they are out of date.

System libraries (WebKitGTK and GTK, LGPL) are dynamically linked from the distribution. A Flatpak or AppImage that bundles them needs a separate review.

MP3 is decode-only for import. Audio analysis uses RustFFT 6.4.1. The local MCP connection uses getrandom 0.4.4 and tempfile 3.27.0. All three offer MIT or Apache-2.0.

## Three separate things

1. **Application code:** MIT.
2. **Models and services:** their licences and terms. Never bundled. Shown where the user configures them.
3. **Generated and imported audio:** rights depend on the source. Each asset records origin, model, terms URL and date.

| Origin     | What the app says                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------- |
| Procedural | The project claims no rights in output from factory presets (proposed statement, plus CC0 presets). |
| Imported   | Unknown until the user sets it.                                                                     |

## Bundled content

Only original or CC0 presets and fixtures; test audio is synthesised by the test suite. A manifest records author and licence for anything bundled.

## Naming

The product is AudioDerg. No trademark search has been done on the name; do one before a public release.
