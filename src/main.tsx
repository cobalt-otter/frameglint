import mark from './mark.svg?inline'
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { ArrowUpRight, Download, FolderOpen, Redo2, Undo2, Video, X } from 'lucide-react'
import { useEditor } from './editor'
import { Stage } from './Stage'
import { Timeline } from './Timeline'
import { Inspector, Rail } from './Inspector'
import { Dialogs } from './Dialogs'
import './style.css'

// Number fields commit on blur. Waiting for native focus transfer is too
// late for pointerdown gestures and can miss focusless button activation.
// Flush in the capture phase so the action receives the new React handlers,
// including the updated project, selection, frame bounds and history.
function commitTiming(target?: EventTarget) {
  const input = document.activeElement
  if (!(input instanceof HTMLInputElement) || input.type !== 'number' || target === input) return
  flushSync(() => input.blur())
}

function Studio() {
  const ed = useEditor(),
    { p, open, restore } = ed
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (ed.modal || ed.busy || ed.dragging || e.isComposing) return
      const key = e.key.toLowerCase(),
        target = e.target as HTMLElement
      if ((e.ctrlKey || e.metaKey) && key === 's') {
        e.preventDefault()
        commitTiming()
        open('save')
        return
      }
      if (target.matches('input,textarea,select,[contenteditable]') && !(ed.full && key === 'escape')) return
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z' || key === 'y') {
          e.preventDefault()
          restore(e.shiftKey || key === 'y')
        }
        return
      }
      if (e.altKey) return
      if (key === ' ' && target.matches('button:focus-visible')) return
      switch (key) {
        case ' ':
          ed.toggle()
          break
        case 'arrowleft':
        case 'arrowright':
          ed.seek(ed.at + (key === 'arrowright' ? 1 : -1) * (e.shiftKey ? 30 : 1))
          break
        case 'home':
          ed.seek(0)
          break
        case 'end':
          ed.seek(ed.total - 1)
          break
        case 's':
          if (!ed.full) ed.cut()
          break
        case 'delete':
        case 'backspace':
          if (!ed.full) ed.erase()
          break
        case 'f':
          ed.expand(!ed.full)
          break
        case 'escape':
          ed.expand(false)
          ed.setDrawing(false)
          ed.focus(false)
          ed.warn('')
          break
        case '?':
          open('help')
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  })
  return (
    <main onPointerDownCapture={(e) => commitTiming(e.target)} onClickCapture={(e) => commitTiming(e.target)}>
      <header className="top" inert={ed.full}>
        <div className="brand">
          <img src={mark} alt="" />
          Frameglint
        </div>
        <div className="project">
          <input
            aria-label="Project name"
            title="Rename project"
            value={p.name}
            placeholder="Untitled"
            maxLength={80}
            style={{ width: Math.max(9, p.name.length + 0.8) + 'ch' }}
            onChange={(e) => ed.commit({ ...p, name: e.target.value }, 'name')}
            onBlur={ed.finish}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
          {!ed.media.file && <span className="tag">Sample</span>}
          {ed.dirty && <i title="Unsaved project" />}
        </div>
        <div className="history">
          {!ed.media.file && (
            <a
              className="source"
              href="https://github.com/cobalt-otter/frameglint"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub ↗
            </a>
          )}
          <button
            className="icon"
            title="Undo (⌘ / Ctrl Z)"
            aria-label="Undo"
            disabled={!ed.past.length}
            onClick={() => restore()}
          >
            <Undo2 />
          </button>
          <button
            className="icon"
            title="Redo (⌘ / Ctrl Shift Z)"
            aria-label="Redo"
            disabled={!ed.future.length}
            onClick={() => restore(true)}
          >
            <Redo2 />
          </button>
        </div>
        <div className="file">
          <button aria-label="Record" title="Record screen" onClick={() => open('record')}>
            <Video />
            <span>Record</span>
          </button>
          <button aria-label="Import" title="Import footage or project" onClick={() => open('import')}>
            <FolderOpen />
            <span>Import</span>
          </button>
          <button
            aria-label="Save project"
            title="Save project"
            className="save"
            onClick={() => open('save')}
          >
            <Download />
            <span>Save</span>
          </button>
          <button className="primary" onClick={() => open('export')}>
            Export
            <ArrowUpRight />
          </button>
        </div>
      </header>
      <div className="workspace">
        <div className="rail" inert={ed.full}>
          <Rail ed={ed} />
        </div>
        <Stage ed={ed} />
        <div className="inspector" inert={ed.full}>
          <Inspector ed={ed} />
        </div>
      </div>
      <div className="bottom" inert={ed.full}>
        <Timeline ed={ed} />
      </div>
      <Dialogs ed={ed} />
      {ed.notice && (
        <div role="alert" className="notice">
          {ed.notice}
          <button className="icon" onClick={() => ed.warn('')} aria-label="Dismiss">
            <X />
          </button>
        </div>
      )}
    </main>
  )
}
async function start() {
  await Promise.allSettled([500, 650, 750].map((weight) => document.fonts.load(weight + ' 20px Inter')))
  createRoot(document.getElementById('root')!).render(<Studio />)
}
void start()
