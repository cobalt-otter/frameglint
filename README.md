# <img src="./src/mark.svg" width="32" alt=""> Frameglint

**A local-first screen recording studio for product demos.** Trim the setup, zoom in on a click, cover an email address and export a framed video. Everything runs in the browser. No account, uploads, analytics, remote fonts or cloud rendering.

**[Open the studio](https://cobalt-otter.github.io/frameglint/)** · [Watch the quick tour](https://cobalt-otter.github.io/frameglint/tour/) · [Download offline HTML](https://github.com/cobalt-otter/frameglint/releases/latest/download/frameglint-0.1.0.html) · [简体中文](README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

Start with **Orbit walkthrough**, an editable 12-second demo generated from vector shapes, text and a scripted cursor. Press **Space**, drag a purple zoom block, then choose **Export → WebM video**. No screen permission or media file is needed for the sample.

[![Frameglint editing the Orbit demo with zoom, caption and mask tracks](docs/studio.png)](https://cobalt-otter.github.io/frameglint/)

## Use the offline edition

Download the HTML above and open it in a recent desktop browser. It includes the editor, sample, fonts and media processing code. You can import, edit and render without a network connection. If your browser restricts screen sharing from local files, use the HTTPS studio or localhost. To build your own copy after installing dependencies, run `npm run build:offline` and open the file under `portable/`.

## Run locally

Use a current desktop Chromium browser and Node.js 24 or newer.

```sh
git clone https://github.com/cobalt-otter/frameglint.git
cd frameglint
npm ci --ignore-scripts
npm run dev
```

Open the printed URL, normally <http://localhost:5173/frameglint/>. The development server serves files and supports hot reload. No backend or API keys are required.

For a static build, run `npm run build` and `npm run preview`. The distributable is the complete `dist/` directory, including assets and notices. Serve it under `/frameglint/` on HTTPS, the default path for this repository on GitHub Pages. For a different mount point, change `base` in `vite.config.ts` and adjust the Playwright base URL and request checks. The standard build uses ES modules and needs a static HTTP server. CI only runs checks.

## Make a demo

1. **Choose a source.** Import a local MP4, WebM, MOV or MKV. You can also open a saved project or reset to the sample from **Import**. **Record → Choose screen** invokes the browser picker. Share only the intended tab, window or display. To include sound, request shared audio and enable it in the picker if offered. Frameglint never requests microphone access. Stop from the studio or the browser’s sharing controls.
2. **Cut the pauses.** Drag the ruler or filmstrip to seek. Drag either end of a clip to trim. For a middle cut, split at both ends with **S**, select the middle piece and delete it. Later footage closes the gap. The Clip panel accepts exact source frame numbers and can restore all footage.
3. **Guide attention.** In Zoom, choose **Click to add zoom** and pick a point on the video. Adjust magnification and easing. Set ease to zero for an instant jump. Add and style timed captions. Drag effect blocks to move them or drag either edge to change duration. The most recently added zoom or caption wins when effects of the same type overlap. Masks combine.
4. **Cover sensitive pixels.** In Redact, choose **Draw new mask** and drag over the footage. Check the start and end in output frames. A mask stays at fixed source coordinates through camera motion and cuts. Add more masks if the content moves. Use **Audio** to mute the entire soundtrack if necessary.
5. **Frame and export.** Pick a ratio, background, padding, corners, shadow and optional window bar. Use **F** for a larger preview. Export WebM video or a PNG of the current frame, with a short edge of 540, 720 or 1080 pixels. The dialog shows the exact even dimensions. Keep the tab open until the download finishes.

The time display is **minutes:seconds:frames** at 30 fps. Start and In are inclusive. End and Out are the first excluded frames. For example, 30 through 59 is the range [30, 60). Clip controls use the original source clock. Effect controls use the edited output clock. The underlying effects remain attached to the source if you remove or restore a segment. If a trim hides one edge of a mask, editing the other edge preserves that hidden boundary. A drag pinned against the timeline boundary leaves the mask unchanged.

| Key | Action |
| --- | --- |
| Space | Play or pause on the page or timeline ruler. A focused button runs its own action. |
| ← / → | Step one frame, or one second with Shift |
| Home / End | First or last frame |
| S / Delete | Split at the playhead / remove the selection |
| Ctrl or ⌘ + Z | Undo, add Shift to redo |
| Ctrl or ⌘ + S | Save an editable project |
| F / Esc / ? | Expand preview / exit the tool or preview / shortcuts |

Click the ruler to put keyboard focus on the timeline. Buttons, inputs and menus keep their native Space behavior. Tab through controls to edit with the keyboard. Timing fields commit on Enter or when focus leaves the field. You can type a frame number and immediately drag a different block. Undo reverses the drag and timing edit separately. Zoom and mask position sliders offer an alternative to pointing. Up to 80 edits can be undone in the current session.

## Privacy and sharing

**Keep project files private.** Save requests a download of a self-contained, unencrypted `.frameglint` file. It includes edits and the entire original recording, including deleted portions, uncovered pixels beneath masks, original audio and embedded metadata. Sample projects refer to the built-in generator. Use Import to restore a project. Save before closing the tab or changing sources. There is no autosave or cloud recovery.

**Check your downloads before choosing Mark saved.** The browser does not tell Frameglint whether a project download completed. The unsaved indicator and replacement warning stay active until you confirm that revision. If the download is blocked, allow it and retry. Browsers can suppress navigation warnings even when a recording or unsaved edit is present.

**Save the project or export a video to preserve a still ending.** Frameglint measures new takes until you stop recording. When a stationary screen stops producing pictures, the editor holds the final image for the remaining time. The project stores elapsed time alongside the original recording. **Download original** returns the browser’s unchanged bytes, which may end early. Importing those bytes alone or opening an older project without timing information cannot recover missing elapsed time.

If capture fails after producing data, use **Download original** in the recovery dialog before dismissing it. Interrupted files can be incomplete. For an open recording, **Audio → Download original** saves the unedited source, including the original sound even when the browser cannot decode it. Keep these files private. If a project from a previous build counted only the shorter video track, Frameglint offers the original recording for recovery. Rebuild and verify the edits on the longer timeline before sharing.

For sharing, export the rendered video or poster. Frameglint covers active mask regions with opaque pixels before resampling and again in the output. Masks do not track moving information, sanitize audio or inspect other frames for secrets. Allow a margin for edges and time, check every transition, then inspect the downloaded result before publishing. Even a single missed frame can reveal information.

The production site loads its own static resources, including a lazily loaded media library. Both editions permit local blob workers for decoding transparent video. Their Content Security Policies block network connections and dynamic script evaluation. The app keeps media and editor state in memory. Browser downloads and any backups or sync of your download folder are under your control.

## Compatibility and limits in v0.1.0

- HTTPS or localhost is recommended. Screen capture needs browser support for display capture and MediaRecorder. Shared audio depends on the browser, operating system and chosen surface. Automatic stop targets 9 minutes 55 seconds. Background throttling can delay it.
- Import uses WebCodecs and the first primary video and audio tracks supported by the browser. File extensions alone do not guarantee support. Unsupported audio produces a warning and silent output. The sample and PNG export can run without video codecs. Mobile layouts are supported, but capture and encoding vary widely.
- One recording at a time, up to ten minutes, roughly 4K and 500 timed effects. Long videos, decoded audio and in-memory exports can exhaust browser memory. Use shorter clips or smaller output sizes on constrained devices. No multi-source assembly, automatic tracking, transcription or cloud processing.
- The timeline samples at **30 fps**, with half a millisecond of tolerance for rounded timestamps. Variable-rate or high-rate sources may repeat or skip source frames. Preview may skip display frames under load. Export renders every output frame sequentially with WebCodecs and Mediabunny. Export speed depends on the device.
- When audio starts earlier or ends later than the video by more than one frame, Frameglint holds the first or last picture through the extra sound. Smaller differences are treated as codec padding. A last update between output ticks can appear in the final frame. Check mask coverage there and across the entire held image. The ten-minute limit includes audio.
- Video output is WebM with VP9 or VP8. Supported mono or stereo audio is aligned to the same cuts, resampled to 48 kHz and encoded as Opus. If the browser cannot encode Opus, mute explicitly or use another browser. MP4 and GIF export are outside this version.

## Verify and contribute

```sh
npx playwright install chromium
npm run check
npm run test:offline
```

The suite tests frame math, edit boundaries, camera transforms, project validation, real WebM downloads and decoded pixels, audio cuts, masking, keyboard controls and mobile layout. Capture tests substitute a generated canvas and sine wave for the operating system picker. They never request your screen. See [CONTRIBUTING.md](CONTRIBUTING.md) for the architecture and release checklist.

## License

Frameglint is [MIT licensed](LICENSE), © 2026 cobalt-otter. [Mediabunny 1.66.8 source](https://github.com/Vanilagy/mediabunny/tree/4a470008c6ec73c0ae614d7446e84374f78770ac) is available under MPL-2.0. Inter and IBM Plex Mono are distributed under the SIL Open Font License 1.1. See [third-party notices](public/licenses/NOTICE.txt) and the generated `dist/LICENSE.txt` and `dist/THIRD-PARTY-LICENSES.md`.
