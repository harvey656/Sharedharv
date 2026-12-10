# Dungeon Studio Pro

A battlemap designer in the spirit of Dungeon Painter Studio: paint terrain, lay out rooms, walls and
props, light the scene with height-aware shadows, then export to PNG or Universal VTT.
Runs as a desktop app (Electron) or in any modern browser.

## Run

**Installable apps:** every tagged release (`v*`) and every manual run of the *Build desktop apps* workflow (Actions tab → Run workflow) builds a Windows installer and portable `.exe`, a Linux AppImage and `.deb`, and a macOS `.dmg`. Tagged builds are attached to the GitHub Release; manual runs leave them under the run's Artifacts. Locally: `npm run dist:linux` (Linux), `npm run dist:win` (needs Windows, or Wine on Linux), `npm run dist` (current OS). Output goes to `release/`. The builds are unsigned, so Windows SmartScreen and macOS Gatekeeper will warn on first launch.

**Updates:** the desktop app checks GitHub Releases (Help → Check for Updates, and automatically on launch unless turned off). Windows installer and Linux AppImage builds download and install in place; portable, `.deb` and macOS builds open the release page instead (macOS auto-update needs a signed build). To ship an update: bump `version` in `package.json`, push a tag `v<version>`; the workflow uploads the installers plus the `latest*.yml` metadata the updater reads.

**Quickest:** open `Dungeon-Studio.html` in any browser (double-click it). It is a prebuilt, self-contained copy. Do not open `index.html`; that is the source entry and needs a dev server. After changing code, `npm run build:portable` refreshes `Dungeon-Studio.html`.

```bash
npm install
npm start            # build and open in your browser (Windows, macOS, Linux)
npm run dev          # web dev server with hot reload
npm run build        # production build -> dist/index.html (one self-contained file)
npm run app          # build, then launch in Electron
npm run dist         # package installers with electron-builder -> release/
npm run typecheck && npm test
npm run test:e2e     # browser smoke test (Playwright)
```

Needs Node 18 or newer. After `npm run build`, `dist/index.html` is a single self-contained file: double-click it, or open it in a browser from disk, and it runs with no server. (Earlier builds loaded separate script files, which browsers block on `file://`, giving a blank white page.) Projects autosave to the browser's local storage for the page you opened, so use Save to keep a `.dps` file. For the desktop app on Windows, `npm run app` runs it and `npm run dist` builds an installer.

## Features

- Stairs (S): click to place, drag to aim the run; up, down (drawn sunk below the floor with a shaded stairwell) and spiral, in stone or wood. A staircase can create its reversed partner on the adjacent level and jump to it.
- Look: a fantasy theme (slate panels, carved-wood toolbars, gold headings) with a slim labelled tool strip on the left. The side panels slide out with the tab on their edge, View ▸ Side Panels, or Tab, and the choice is remembered.
- Layers: two kinds. Global layers (Lighting, Effects, Placeables, plus World and Grid switches) are pinned above the tree and filled automatically: lights go to Lighting, effects to Effects, objects, doors, stairs and labels to Placeables. The layer tree below holds floors, walls and terrain in layers and groups you make. Groups nest (click a group, then New group, to add one inside it), drag layers and groups to reorder or move them in, and each group has its own opacity and blend mode, visibility and lock; new tree layers always go under the globals. Older maps move their lights, effects and labels into the globals when opened.
- Effects (X): 24 built-in effects (fire, embers, smoke, rain, snow, leaves, fireflies, lightning, runes, blood, drips, ripples, light shafts, lava and more). Place by click, drag out a rectangle or circle area, draw a line or path, or press Fill room with a floor selected. The Properties editor has a live looping preview and grouped sections (Emission, Motion, Look, Light, Animation), several layers per effect, and a dice button for variations. Each setting you change on a placed effect is marked with a dot (click it to go back to the asset's default). The FX tab's Defaults button edits an asset's defaults and updates every placed copy that has not overridden that setting; built-ins can be reset to factory. Map Settings has an Effects density slider with Auto-scale. Each effect has a seed, so exports are identical every time, and glowing effects draw above the lighting. Import any image into the FX tab for your own sprite, and save any tweaked effect as a preset.
- Solo, clipping and masks: the S button on a layer or group row shows only that item (view only, never saved or exported). Clip to below (in the mask bar of the Layers panel) shows a layer only where the layer or group directly below it, in the same group, has content. Layers and groups can have a painted mask: Add (or Add hidden), then paint with the Mask brush (K; Hide or Reveal, Alt flips), Invert, Delete. Masks are saved in the project and apply in every export. On a phone the Mask brush shows a dock over the map (Add mask, Hide, Reveal, Invert, Delete, Done), so painting doesn't need the Layers sheet, and a Solo chip appears while a layer is soloed.
- Objects stay inside their room: an object placed inside a walled room (an independent wall box or closed wall path, or a floor with auto-wall) is clipped at the wall's inner face, so a cabinet against a wall no longer shows through to the other side. Turn it off per object with Keep inside room in Properties. Doors in walls, objects on open ground and map-sized background art are not affected.
- Custom art: the Doors and Stairs tabs take imported images that replace the drawn door/window/stairs (doors still swing, down stairs still get the sunken shading). Folders named FX, Doors or Stairs sort automatically on import.
- Importing packs (Ctrl+I): drop or choose images, folders or `.zip` archives. Pack layouts are detected automatically (or forced with Pack type): Dungeondraft pack folders (objects, walls, paths, portals, lights, scaled from 256 px/square), Foundry VTT modules/worlds (tokens fit one square), ProFantasy folders of exported PNG fills and symbols, plain folders (sorted by folder name) and Dungeon Studio packs. Sprite sheets slice by columns × rows, or by a companion TexturePacker-style `.json`. Proprietary formats (`.dungeondraft_pack`, ProFantasy `.fsc`/`.sym`/`.fcw`) can't be read; the import notes say what to export instead. File → Export Asset Pack saves all your imported art as a `.zip` that re-imports with every setting intact.
- Exporting (Ctrl+E): one dialog with presets for Roll20, Fantasy Grounds Unity, Foundry VTT, Owlbear Rodeo, Tabletop Simulator and Universal VTT. Formats: PNG, WebP and JPEG (quality and a max-file-size cap that lowers quality then resolution), looping GIF and WebM video, tiled print PDF at true table size (whole squares per page, crop marks, page labels), Universal VTT (.dd2vtt), a Foundry VTT scene (.json with walls, doors, windows, lights and grid, plus the image; upload the image to the path shown and use Import Data), and a ZIP bundle. Layer passes export separately: finished map, art only, light map (multiply over the art), effects, labels, grid, or any layer group. Several files, levels or passes are zipped together.
- Animated exports: effects and light flicker loop exactly. Every particle's age advances one full life per loop and fades in and out at the wrap, flicker uses only whole-number harmonics of the loop, and the GIF carries an infinite loop flag with equal-length frames, so the last frame flows straight back into the first. Dungeondraft: its map files cannot be written (they reference its own asset packs), so use the .dd2vtt export; File → Export Dungeondraft Pack turns your imported art into a pack folder for Dungeondraft's pack exporter.
- Lighting: Fast (hard shadows) or Ray traced (soft shadows from sized light sources, Low–Ultra quality, glow and bounce). Lights multiply over the artwork rather than adding white, so lit areas keep their true colours. Light 'Source size' sets shadow softness.
- Levels: multiple floors per map, shown as tabs next to the map title. PgUp/PgDn switches, Shift-click + duplicates the current level, the level below shows faintly underneath, and export picks a level or all levels (one PNG or .dd2vtt per level, since Universal VTT has no multi-level concept).
- Layers and groups: visibility, lock, opacity, blend modes, drag-to-reorder.
- Tools: select/transform, rooms (box, ellipse, polygon), walls (line, chain, curve), doors and windows, terrain brush, stamps, lights, measure, eraser, pan.
- Labels: click to place and type in place (Enter finishes, double-click edits). Font, size, colour, outline, rotation; "above lighting" keeps them readable in the dark; "GM only" labels never export.
- Portals: doors, double doors, windows, archways, portcullis, secret doors and openings. They glue to walls, cut the wall away, and let light through (closed doors block it). Each has art styles (wood, iron-banded, iron, stone doors; glass, barred, shuttered windows). Exported to VTT as portals.
- Selection: move, 8-handle resize, rotate, polygon vertex editing, wall endpoints, marquee, multi-select, nudge.
- Lighting: dynamic point lights with wall and object shadows, sun, ambient colour. Shadow bitmaps are cached while panning and zooming.
- Assets: procedural built-in textures, stamps and light presets; import images (drag and drop, auto-categorised, alpha contour tracing for shadows).
- Undo/redo, copy/paste, duplicate, snap-to-grid (hold Ctrl/Cmd to bypass).
- Projects: `.dps` JSON (v2, assets embedded). Original-app files still load. Autosave with crash recovery.
- Export: PNG at any scale (size-guarded), Universal VTT (`.dd2vtt`) with walls, portals, lights and image.

## Android and mobile

**Updating in place:** run `scripts/android-signing.sh` once (needs `keytool` and `gh auth login`). It creates a signing key and saves the four `ANDROID_*` secrets, so every release APK shares one signature. Without them each CI build gets a different throwaway key and Android reports a conflicting package. Back up the keystore it creates.

The same code runs on phones and tablets. Screens under 600 px wide get a touch layout (bottom tool bar, options strip, bottom-sheet panels); tablets keep the docked panels with larger touch targets. Add `?ui=phone` or `?ui=desktop` to force one.

- **Web app (PWA):** the `Publish web app` workflow deploys `dist` to GitHub Pages; open it in Chrome and choose *Install app*.
- **APK:** the `Build Android app` workflow builds a signed APK on every `v*` tag and attaches it to the release. Locally: `npm run android:sync`, then open `android/` in Android Studio (or `npm run android:apk`).
- **Signing:** set the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without them the APK is signed with a debug key and cannot update one signed with your release key.
- **Gestures:** one finger uses the active tool, two fingers pan and zoom, three-finger tap or swipe undoes, four-finger tap redoes, long-press on empty map opens a menu, and a magnifier follows the finger while placing points.
- **Performance:** View ▸ Performance picks Auto, Low, Balanced or High, which caps imported-art memory, lighting quality and export size.

## Architecture

- `src/core`: framework-free document model and `Editor` (pub/sub, history, selection, camera).
- `src/render`: Canvas 2D renderer (scene, terrain, lighting, overlay). Painted on demand, HiDPI aware.
- `src/tools`: pointer tools. `src/io`: project, export, UVTT, platform and autosave.
- `src/ui`: Preact components. `electron/`: sandboxed main process and preload.

## Improvements over the original single-file app

On-demand rendering instead of a permanent animation loop, a proper undo system with memory caps,
validated file loading, HiDPI, touch support, resize/rotate handles, cached lighting and terrain,
export size limits, safe file I/O in Electron, and automated tests.
