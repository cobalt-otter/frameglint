import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  Clapperboard,
  FileVideo,
  FolderOpen,
  Image,
  Monitor,
  ShieldCheck,
  Square,
  Upload,
  X,
} from 'lucide-react'
import { dimensions, FPS, newProject, sample, timecode, type Project } from './model'
import { demo, openVideo } from './media'
import { bundle, download, unpack } from './project'
import { poster, video } from './export'
import { useUnloadProtection, type Editor } from './editor'
import { startRecording } from './recording'
import { ModalBox } from './ui'

const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Please try another file.'
function Export({ ed }: { ed: Editor }) {
  const [format, choose] = useState<'WebM' | 'PNG'>('WebM')
  const [progress, set] = useState<number | null>(null)
  const [result, ready] = useState<Blob>()
  const [error, fail] = useState('')
  const controller = useRef<AbortController>(null)
  const { p, total, media } = ed
  const running = progress !== null
  const ext = format.toLowerCase()
  const description = media.audio && !p.muted ? 'With audio · Opus' : 'Silent'
  async function start() {
    const abort = new AbortController()
    controller.current = abort
    set(0)
    fail('')
    try {
      const blob = await (format === 'PNG' ? poster(p, media, ed.at) : video(p, media, abort.signal, set))
      if (abort.signal.aborted) return
      ready(blob)
      download(blob, p.name, ext)
    } catch (error) {
      if (!abort.signal.aborted) fail(message(error))
    } finally {
      set(null)
      controller.current = null
    }
  }
  return (
    <ModalBox title="Export" close={running ? undefined : () => ed.open(null)}>
      <fieldset disabled={running}>
        <div className="switch formats">
          <button
            aria-pressed={format === 'WebM'}
            onClick={() => {
              choose('WebM')
              ready(undefined)
              fail('')
            }}
          >
            <FileVideo /> WebM video
          </button>
          <button
            aria-pressed={format === 'PNG'}
            onClick={() => {
              choose('PNG')
              ready(undefined)
              fail('')
            }}
          >
            <Image /> PNG poster
          </button>
        </div>
        <h3>
          Output size <span>{p.frame.ratio}</span>
        </h3>
        <div className="switch sizes">
          {([540, 720, 1080] as const).map((resolution) => {
            const { width, height } = dimensions(p.frame.ratio, resolution)
            return (
              <button
                key={resolution}
                aria-pressed={resolution === p.resolution}
                onClick={() => {
                  if (resolution !== p.resolution) ed.commit({ ...p, resolution })
                  ready(undefined)
                  fail('')
                }}
              >
                {width} × {height}
              </button>
            )
          })}
        </div>
        <p>
          {format === 'PNG'
            ? 'Current frame · ' + timecode(ed.at)
            : timecode(total) + ' · 30 fps · ' + description + ' · VP9 or VP8'}
        </p>
        {media.audioWarning && format === 'WebM' && <p className="warning">{media.audioWarning}</p>}
        {p.effects.some((e) => e.kind === 'redact') && (
          <p>
            Review each mask before sharing. Masks cover pixels only during their active ranges. They do not
            remove sound.
          </p>
        )}
      </fieldset>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {running ? (
        <>
          <progress max={total} value={progress!} />
          <div className="row">
            <span role="status">Rendering {Math.round((progress! / total) * 100)}%</span>
            <button className="secondary" onClick={() => controller.current?.abort()}>
              Cancel
            </button>
          </div>
        </>
      ) : result ? (
        <>
          <p role="status">Ready · {(result.size / 1048576).toFixed(2)} MB</p>
          <button className="action primary" onClick={() => download(result, p.name, ext)}>
            <ArrowDownToLine /> Download again
          </button>
        </>
      ) : (
        <button className="action primary" onClick={start}>
          <ArrowDownToLine /> Export {format}
        </button>
      )}
    </ModalBox>
  )
}
type Recovery = { file: File; reason: string }
function Record({
  ed,
  load,
  recover,
}: {
  ed: Editor
  load: (file: File, elapsedMs: number) => void
  recover: (take: Recovery) => void
}) {
  const [stage, set] = useState<'ready' | 'selecting' | 'recording' | 'stopping'>('ready')
  const [error, fail] = useState('')
  const [audio, include] = useState(true)
  const [hasAudio, detected] = useState(false)
  const [elapsed, clock] = useState(0)
  const pending = useRef<symbol | null>(null)
  const recording = useRef<ReturnType<typeof startRecording> | null>(null)
  const busy = stage !== 'ready'
  const supported =
    !!navigator.mediaDevices?.getDisplayMedia && !!window.MediaRecorder && !!window.VideoDecoder
  useUnloadProtection(busy)
  useLayoutEffect(() => {
    function hide() {
      if (pending.current) {
        pending.current = null
        set('ready')
        fail('Sharing canceled when the page closed. Choose a source again to start.')
      }
      recording.current?.stop('Recording interrupted when the page closed.')
    }
    window.addEventListener('pagehide', hide)
    return () => {
      pending.current = null
      window.removeEventListener('pagehide', hide)
      recording.current?.dispose()
    }
  }, [])
  async function begin() {
    const request = Symbol()
    pending.current = request
    set('selecting')
    fail('')
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30, width: { max: 3840 }, height: { max: 2160 } },
        audio,
      })
      // A permission picker can outlive the page or be superseded on restore.
      if (request !== pending.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      recording.current = startRecording(stream, {
        elapsed: clock,
        stopping: () => set('stopping'),
        complete(file, elapsedMs, reason) {
          recording.current = null
          if (reason) recover({ file, reason })
          else load(file, elapsedMs)
        },
        empty(reason) {
          recording.current = null
          fail(reason)
          set('ready')
        },
      })
      detected(stream.getAudioTracks().length > 0)
      set('recording')
      clock(0)
    } catch (e) {
      if (request !== pending.current) return
      set('ready')
      fail(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? 'Sharing was canceled or denied. No video was imported.'
          : message(e),
      )
    } finally {
      if (pending.current === request) pending.current = null
    }
  }
  return (
    <ModalBox title="Record screen" close={busy ? undefined : () => ed.open(null)}>
      {!supported ? (
        <p>
          Screen capture needs HTTPS or localhost and a desktop browser with MediaRecorder and WebCodecs. You
          can still explore the sample.
        </p>
      ) : busy ? (
        <>
          <p role="status">
            {stage === 'selecting'
              ? 'Choose a source in your browser.'
              : stage === 'stopping'
                ? 'Finishing recording…'
                : timecode(elapsed * FPS) + ' · ' + (hasAudio ? 'Audio included' : 'Silent')}
          </p>
          {stage === 'recording' && (
            <button className="action danger" onClick={() => recording.current?.stop()}>
              <Square /> Stop recording
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            Choose a tab, window or screen in the browser picker. Capture stays on this device and stops
            automatically at 9:55.
          </p>
          <label className="checkbox">
            <input type="checkbox" checked={audio} onChange={(e) => include(e.target.checked)} /> Request
            shared audio
          </label>
          <p>
            Audio depends on the browser and source. Enable audio in the picker if offered. No microphone is
            requested.
          </p>
          {ed.dirty && (
            <p className="warning">A new take replaces your unsaved project. Save a copy first to keep it.</p>
          )}
          <button className="action primary" onClick={begin}>
            <Monitor /> Choose screen
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </ModalBox>
  )
}
export function Dialogs({ ed }: { ed: Editor }) {
  const { modal, open, p, media } = ed
  const close = () => open(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [recovery, retain] = useState<Recovery>()
  const [requested, requestSave] = useState<Project>()
  // A browser download has no durable success callback. Only an explicit
  // acknowledgement can mark this exact version as saved.
  useEffect(() => {
    if (requested !== p) requestSave(undefined)
  }, [requested, p])
  useUnloadProtection(!!recovery || (modal === 'record' && !!ed.busy))
  async function load(file: File, elapsedMs?: number) {
    ed.setBusy('Opening local media…')
    ed.warn('')
    try {
      const projectFile = /\.frameglint$/i.test(file.name)
      const parsed = projectFile
        ? await unpack(file)
        : { file, project: undefined, capture: elapsedMs !== undefined ? { elapsedMs } : undefined }
      const source = parsed.file ? await openVideo(parsed.file, parsed.capture) : demo()
      const project: Project = parsed.project ?? newProject(source.frames, file.name.replace(/\.[^.]*$/, ''))
      if (project.frames !== source.frames) {
        source.dispose()
        // Pre-release projects used only the video track length. Never extend
        // their saved ranges or reuse masks on a different clock implicitly.
        if (
          source.file &&
          source.extension &&
          source.pictureFrames === project.frames &&
          source.frames > project.frames
        ) {
          retain({
            file: new File([source.file], 'Original.' + source.extension),
            reason:
              'The saved timeline ends before the audio. The original is available to reimport. Rebuild your edits and masks on the full timeline before sharing.',
          })
          return
        }
        throw new Error('Source length differs from the project. Open the original instead.')
      }
      ed.load(project, source, projectFile)
    } catch (error) {
      if (modal === 'record') retain({ file, reason: message(error) })
      else {
        close()
        ed.warn('Could not open file. ' + message(error))
      }
    } finally {
      ed.setBusy('')
    }
  }
  if (ed.busy)
    return (
      <ModalBox title={ed.busy}>
        <progress />
      </ModalBox>
    )
  if (recovery)
    return (
      <ModalBox title="Recover recording">
        <p role="alert">{recovery.reason}</p>
        <p>
          Download and check the original before dismissing. Keep it private. It includes all captured picture
          and sound, without masks or cuts.
        </p>
        <button
          className="action primary"
          onClick={() => download(recovery.file, 'Screen recording', recovery.file.name.split('.').at(-1)!)}
        >
          Download original
        </button>
        <button
          className="action"
          onClick={() => {
            retain(undefined)
            close()
          }}
        >
          Dismiss recording
        </button>
      </ModalBox>
    )
  if (modal === 'record') return <Record ed={ed} load={load} recover={retain} />
  if (modal === 'export') return <Export ed={ed} />
  if (modal === 'save')
    return (
      <ModalBox title="Save project" close={close}>
        <p>
          Download an editable .frameglint file. Open it later with Import. Projects are not saved
          automatically. Check that the download finished before choosing Mark saved.
        </p>
        <p className="warning">
          Keep this file private. It contains the full original source, including deleted footage, masked
          pixels and muted audio. Use Export to share a rendered copy.
        </p>
        <button
          className="action primary"
          onClick={() => {
            download(bundle(p, media.file, media.capture), p.name, 'frameglint')
            if (ed.dirty) requestSave(p)
            close()
          }}
        >
          <ArrowDownToLine /> Download project
        </button>
      </ModalBox>
    )
  if (modal === 'import')
    return (
      <ModalBox title="Import" close={close}>
        <p>
          Open a local video or a saved .frameglint project. Video support depends on your browser’s codecs.
        </p>
        {ed.dirty && <p className="warning">Opening a file or sample replaces your unsaved edits.</p>}
        <button
          className="drop"
          onClick={() => fileInput.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const file = e.dataTransfer.files[0]
            if (file) void load(file)
          }}
        >
          <Upload />
          Choose a file or drop it here<small>MP4, WebM, MOV, MKV · Up to 10 min / 4K</small>
        </button>
        <input
          ref={fileInput}
          aria-label="Open local file"
          type="file"
          hidden
          accept=".webm,.mp4,.mov,.mkv,.frameglint,video/*"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void load(file)
          }}
        />
        <button className="action" onClick={() => ed.load(sample(), demo(), true)}>
          <Clapperboard /> Open Orbit sample
        </button>
        {ed.dirty && (
          <button className="action" onClick={() => open('save')}>
            <FolderOpen /> Save current project
          </button>
        )}
        <div className="local">
          <ShieldCheck /> Files stay on your device
        </div>
      </ModalBox>
    )
  if (modal === 'help')
    return (
      <ModalBox title="Keyboard shortcuts" close={close}>
        {[
          ['Play or pause', 'Space'],
          ['Step one frame', '← / →'],
          ['Step one second', 'Shift + ← / →'],
          ['First or last frame', 'Home / End'],
          ['Split at playhead', 'S'],
          ['Delete selection', 'Delete'],
          ['Undo / redo', '⌘ or Ctrl + Z / Shift + Z'],
          ['Save project', '⌘ or Ctrl + S'],
          ['Expand preview', 'F'],
          ['Exit tool or preview', 'Esc'],
          ['Shortcuts', '?'],
        ].map(([action, key]) => (
          <div className="row shortcut" key={action}>
            {action}
            <kbd>{key}</kbd>
          </div>
        ))}
        <p>
          Space activates a focused button. Click the ruler to use Space for playback. Time is shown as
          minutes, seconds and frames at 30 fps. Use the Clip and effect panels for precise keyboard edits.
        </p>
      </ModalBox>
    )
  if (requested === p && !ed.notice && !ed.full)
    return (
      <div className="notice" role="status">
        Check your downloads for the project file.
        <button
          className="secondary"
          onClick={() => {
            ed.setSaved(p)
            requestSave(undefined)
          }}
        >
          Mark saved
        </button>
        <button className="icon" aria-label="Dismiss save reminder" onClick={() => requestSave(undefined)}>
          <X />
        </button>
      </div>
    )
  return null
}
