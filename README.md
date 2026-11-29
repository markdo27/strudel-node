# Strudel Node Studio

A browser instrument for making and arranging techno. **TRACKS** shows the song as a grid of sounds and parts, **SOUND** is a canvas of sound and effect cards, and **SPLIT** puts them side by side. Strudel handles patterns; a WebAudio graph handles live effects. The optional **CODE** panel lets experienced users edit patterns.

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
5. Use **LOOP** to jam one section or **SONG** to move through the arrangement.

Space plays or stops from the canvas. Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes, and Delete removes the selected card or cable. Form controls keep their normal keyboard behavior.

## Levels, track order and MIDI controllers

Track meters measure stereo PCM sample peaks after the sound's volume, mute/solo and sidechain, before shared FX and the master bus. They are not estimates from scheduled notes. Hover for dBFS; red indicates a sample peak above 0 dBFS at this point. They do not measure inter-sample true peaks or include downstream shared FX tails. The separate flashing dots still show note triggers.

Drag the grip beside a track name to reorder rows. With the grip focused, Up/Down moves it by one row. Order is included in undo/redo, autosave, project JSON and share links; it does not change sound routing or node positions. Older projects keep their existing row order.

Open **MIDI**, click **Connect MIDI**, choose an input and a target, then click **LEARN** and move a hardware control. Use a CC knob or fader for continuous controls, and a key, pad or CC button for mute/solo, transport and part launch. Click the normal **PLAY** button once to unlock browser audio before starting from MIDI. Closing the panel keeps the connection active; **Disconnect MIDI** releases it. Mappings are stored in this browser, separately from shared projects.

Web MIDI needs a supporting browser and HTTPS (localhost also works). Access is requested only when Connect MIDI is pressed, without SysEx. Unavailable devices, permission denial and unplugged controllers are shown in the panel. This is MIDI controller input, not MIDI clock sync, external MIDI output or recording keyboard notes into a pattern.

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
