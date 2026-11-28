# Strudel Node Studio

A browser instrument for making and arranging techno. It has two screens: **TRACKS** shows the song as a grid of sounds and parts, and **SOUND** is a canvas of connected sound and effect cards where you shape how each one sounds. Strudel handles the patterns; a WebAudio graph handles live effects. The playing surface has no code editor.

## Run locally

Requires Node.js 22 or newer.

```sh
npm ci
npm run dev
```

Open the address Vite prints in a desktop browser. Audio starts only after pressing **PLAY**. Headphones or speakers are needed. A screen at least 1024px wide is recommended.

## Build a set

1. Pick a starter set, or start with Empty Guided Canvas and add a kick from the guide.
2. On **SOUND**, use the preset drawer to audition sounds, add cards and insert effects onto cables. Wiring a sound into an effect keeps it in the same parts of the song.
3. On **TRACKS**, click a cell to put a sound in a part (INTRO, BUILD, MAIN, BREAK, OUTRO). The ▾ menu picks the version: clean, or through one of its effects. Part headers launch on the next bar, change length and reorder. Click a sound's name to open it on SOUND.
4. Change the compact musical controls, edit the visual steps, or open **Deep** for more control. **Inspire** makes a constrained variation.
5. Use **LOOP STAGE** to jam one section or **FLOW SONG** to move through the arrangement.

Space plays or stops from the canvas. Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes, and Delete removes the selected card or cable. Form controls keep their normal keyboard behavior.

## Save and move to Ableton

**EXPORT** opens JSON save/load, share links, live WAV recording, and the Ableton Live 12 project export. Edits also save in this browser's local storage. A share link contains the patch, not a recording.

Ableton export packages the arrangement as a gzipped `.als`, relative `Samples/*.wav`, and separate `MIDI/*.mid` files. Extract the ZIP before opening the `.als`. Sidechain ducking is baked into stems by default and can be switched off. Stems retain their relative pre-master levels; the optional mastered mix is a listening reference. Keep that reference muted when playing the stems together.

Export pauses the jam while the offline renderer uses Strudel's audio context. Press **PLAY** again afterward. The advanced **Copy Strudel Pattern** section exports patterns; the external WebAudio effect graph is not included in copied code.

## Verify

```sh
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
```

E2E tests run real browser audio and a short Ableton ZIP export. Set `BASE_URL` to run them against an existing development, preview or deployed instance.

## Architecture

- `src/model`, `src/presets`, `src/store`: validated patches, contextual presets and undoable editing.
- `src/compiler`, `src/audio`: graph-to-Strudel compilation, live stage timing, WebAudio routing and recording.
- `src/components`: React Flow canvas, progressive controls, guidance and file dialogs.
- `src/export`: offline stems, loudness processing, MIDI and Ableton project writing.
- `docs/superpowers`: approved product specification and implementation plan.

The app runs on the client and has no account service. The 22 procedural drum samples are bundled locally. Fonts have system fallbacks when Google Fonts cannot be reached.

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). Powered by [Strudel](https://strudel.cc), whose packages include their own license notices. The source link stays visible in the studio footer.
