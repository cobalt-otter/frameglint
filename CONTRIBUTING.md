# Contributing to Frameglint

Please use synthetic examples. Never submit a private recording, a real customer screenshot, a project containing original media, or secrets in an issue or test fixture. A short list of reproduction steps with the Orbit sample and the affected frame numbers is ideal.

## Work locally

Use Node.js 24+ and npm. Run `npm ci --ignore-scripts`, then `npm run dev`. The Vite base path is `/frameglint/`. Third-party libraries and fonts are installed locally. Keep new runtime dependencies small, lock their versions and update notices when they change. Keep both READMEs in sync.

```sh
npm run format
npm run format:check
npx playwright install chromium
npm run check
npm run test:offline
```

On a new Linux runner, use `npx playwright install --with-deps chromium` to install supporting libraries as well. The read-only workflow runs the same checks with no deployment step or credentials persisted in the checkout.

- `npm test` runs the TypeScript math and serialization tests in Node.
- `npm run build` type-checks, bundles static files and copies the root license and writes dependency licenses.
- `npm run test:browser` tests the most recent build on a temporary loopback server. Rebuild after changing source. Playwright replaces the capture picker before app startup. All pictures and sound are generated.

## Code map

| Module | Responsibility |
| --- | --- |
| `src/model.ts` | Project schema, half-open ranges, camera and coordinate transforms |
| `src/editor.ts` | History, selection, playback clock and audio scheduling |
| `src/sample.ts`, `src/art.ts` | Deterministic Orbit frames, gradients and canvas primitives |
| `src/media.ts` | Local track decoding, preview reader and audio slices |
| `src/render.ts` | Shared compositor, chrome, masking and captions |
| `src/export.ts` | Offline WebM frame iteration and PNG encoding |
| `src/project.ts` | Versioned bundle validation, downloads and object URL cleanup |
| `src/Stage.tsx`, `src/Timeline.tsx`, `src/Inspector.tsx` | Preview gestures, tracks, tools and timing controls |
| `src/Dialogs.tsx` | Permission requests, recovery, import, export and save actions |
| `src/recording.ts` | MediaRecorder events, final chunks and track cleanup |

The v1 project container begins with the ASCII string `FRAMEGLINT/1` followed by a newline, then a four-byte big-endian JSON byte count, UTF-8 metadata, and the full original media bytes. The header is bounded and validated. The optional capture metadata records elapsed milliseconds and the frame count derived from the original streams. Validate both on reopen and keep original bytes unchanged. Plain file imports use only the embedded media timestamps. Projects are unencrypted. Treat them as private. Preserve original sources and reject mismatched lengths or unsupported versions.

Source times are integer indices on the 30 fps grid. `sourceAt` maps an output frame into a retained span. `outputAt` maps a source boundary to the running count of retained frames. Never rebase masks by subtracting rounded seconds. A decoder surface and all compositing passes must agree on the same source frame. The preview coalesces rapid seeks, while export consumes each retained frame with encoder backpressure. Audio uses 1,600 samples per output frame at 48 kHz. Account for genuine audio outside the picture range. Hold the corresponding boundary picture and apply effects at each output time. Preserve invisible source boundaries when an effect is clipped by an edit. Flush pending timing inputs before taking a gesture snapshot so dragging another effect cannot roll back a mask edit.

## Review before every release

1. Start from a clean install. Review the entire diff, lockfile changes, advisories, build artifacts and licenses. Confirm the release contains no recordings, project files, credentials, test outputs or unexpected network endpoints.
2. Run the full check locally and in CI. Verify both READMEs and the deployed subpath. Open the built app in a clean browser profile and check for CSP, network and console errors. Production scripts require no dynamic evaluation.
3. Review the capture lifecycle. Permission must follow an explicit action. Denial and cancellation must preserve the current project. Stop all tracks on finish, errors and page exit, including detached tracks and late picker results. Confirm that a failed recorder offers the final chunk for recovery. Check blocked downloads and reload protection. Record a synthetic silent canvas, stop drawing early and check the final color and duration through save, reopen and export.
4. Check the frame before, at and after both boundaries of every mask in a synthetic export. Include zoom ramps, a timing field edited immediately before another gesture, a cut through the mask, pause, fast scrubbing, an unchanged drag on a trimmed timeline, restoring footage, saved-project restoration and a PNG. Verify the decoded file independently. Review audible content separately.
5. Test keyboard navigation, a narrow viewport, unsupported codecs, canceling an export, and reopening a project with media. Report browser and operating system versions, resolution, frame indices and reproduction steps for any difference.

For changes to privacy boundaries, decoding, camera math or project loading, include a targeted regression test and ask for independent review before release.

## Check the offline edition

Run `npm run test:offline` after installing Chromium with Playwright. The command builds the single HTML, copies it to a new directory and opens it with networking disabled. The test exports a PNG, decodes mask coverage after a timing edit and caption drag, imports synthetic transparent VP9 using local workers, exports WebM and rejects extra requests, CSP violations or browser errors. For release, keep this standalone file separate from the web deployment. Check the file in more than one browser and review its embedded license notices.
