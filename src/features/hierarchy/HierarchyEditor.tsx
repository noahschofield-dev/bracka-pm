import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  DotsSixVerticalIcon,
  PencilSimpleIcon,
  PlusIcon,
  StarIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { Link } from 'react-router'
import PageButton from '../../components/Buttons/PageButton'
import Modal from '../../components/Modal/Modal'
import PageHeader from '../../components/PageHeader/PageHeader'
import {
  modeOf,
  type Hierarchy,
  type HierarchyMode,
  type HierarchyConflicts,
  type HierarchyLevel,
  type HierarchyScheme,
  type IssueType,
  type SchemeUpdate,
} from '../../../shared/hierarchy.ts'
import { ApiError } from '../../lib/api'
import { deleteLevel, deleteType, getScheme, updateLevel, updateScheme, updateType } from './api'
import ConflictAlert from './ConflictAlert'
import IssueTypeIcon from './IssueTypeIcon'
import IssueTypeModal from './IssueTypeModal'
import LevelModal from './LevelModal'
import SchemeRules from './SchemeRules'
import './HierarchyEditor.scss'

type LevelModalState = {
  key: number
  open: boolean
  mode: React.ComponentProps<typeof LevelModal>['mode']
}
type TypeModalState = {
  key: number
  open: boolean
  mode: React.ComponentProps<typeof IssueTypeModal>['mode']
}
type Confirm = { kind: 'level' | 'type'; id: string; name: string }
type Dragging = { kind: 'level' | 'type'; id: string }

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

const INTRO: Record<HierarchyMode, string> = {
  strict: 'Issues can have a parent on the level directly above. Top-level issues have no parent.',
  flexible: 'Issues can have a parent on any level above. Top-level issues have no parent.',
  free: "Any issue can be the parent of any other. Levels don't limit nesting. They only group the types here and in the type picker.",
}

/** The settings page of one hierarchy scheme: edit its levels and issue types. */
export default function HierarchyEditor({ schemeId }: { schemeId: string }) {
  const [hierarchy, setHierarchy] = useState<Hierarchy | null>(null)
  const [meta, setMeta] = useState<{ name: string; projectCount: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<{ message: string; conflicts?: HierarchyConflicts } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [levelModal, setLevelModal] = useState<LevelModalState>({ key: 0, open: false, mode: { kind: 'add', position: 0 } })
  const [typeModal, setTypeModal] = useState<TypeModalState | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const rootRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const dragging = useRef<Dragging | null>(null)
  // Which button to focus once the page settles after a move (see the effect below).
  const pendingFocus = useRef<{ primary: string; fallback: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const scheme = await getScheme(schemeId)
      setHierarchy(scheme)
      setMeta({ name: scheme.name, projectCount: scheme.projectCount })
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the hierarchy scheme')
    } finally {
      setLoading(false)
    }
  }, [schemeId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load()
  }, [load])

  // A moved item's buttons are disabled while saving and may be re-created, so put focus back
  // on the same button (or on its opposite when that one is now disabled at the end of the list).
  useEffect(() => {
    if (busy || !pendingFocus.current) return
    const { primary, fallback } = pendingFocus.current
    pendingFocus.current = null
    const find = (key: string) => rootRef.current?.querySelector<HTMLButtonElement>(`[data-focus-key="${key}"]`)
    const target = find(primary)
    ;(target && !target.disabled ? target : find(fallback))?.focus()
  }, [busy, hierarchy])

  function showRefusal(err: unknown, fallback: string) {
    if (err instanceof ApiError) setConflict({ message: err.message, conflicts: err.conflicts })
    else setConflict({ message: err instanceof Error ? err.message : fallback })
  }

  /** Runs one change at a time. Returns the new hierarchy, or null if it was refused. */
  async function run<T extends Hierarchy>(action: () => Promise<T>): Promise<T | null> {
    if (busyRef.current) return null
    busyRef.current = true
    setBusy(true)
    setConflict(null)
    try {
      const next = await action()
      setHierarchy(next)
      return next
    } catch (err) {
      showRefusal(err, 'Could not save the change')
      return null
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  function announceLevel(next: Hierarchy | null, id: string) {
    if (!next) return
    const level = next.levels.find((l) => l.id === id)
    if (level) setAnnouncement(`Moved "${level.name}" to position ${level.position + 1} of ${next.levels.length}.`)
  }

  function announceType(next: Hierarchy | null, id: string) {
    if (!next) return
    for (const level of next.levels) {
      const type = level.types.find((t) => t.id === id)
      if (type) setAnnouncement(`Moved "${type.name}" to position ${type.position + 1} of ${level.types.length}.`)
    }
  }

  async function moveLevel(level: HierarchyLevel, position: number, focus?: 'up' | 'down') {
    if (focus) {
      pendingFocus.current = {
        primary: `level-${focus}-${level.id}`,
        fallback: `level-${focus === 'up' ? 'down' : 'up'}-${level.id}`,
      }
    }
    announceLevel(await run(() => updateLevel(schemeId, level.id, { position })), level.id)
  }

  async function moveType(
    type: IssueType,
    changes: { position?: number; levelId?: string },
    focus?: 'up' | 'down',
  ) {
    if (focus) {
      pendingFocus.current = {
        primary: `type-${focus}-${type.id}`,
        fallback: `type-${focus === 'up' ? 'down' : 'up'}-${type.id}`,
      }
    }
    announceType(await run(() => updateType(schemeId, type.id, changes)), type.id)
  }

  /** Saves the mode, max depth and depth labels. Focus goes back to "Save rules" either way. */
  async function saveRules(changes: SchemeUpdate): Promise<HierarchyScheme | null> {
    pendingFocus.current = { primary: 'save-rules', fallback: 'save-rules' }
    const saved = await run(() => updateScheme(schemeId, changes))
    if (saved) setAnnouncement('Nesting rules saved.')
    return saved
  }

  async function makeDefault(type: IssueType) {
    await run(() => updateType(schemeId, type.id, { isDefault: true }))
  }

  async function confirmDelete() {
    if (!confirm) return
    setConfirmOpen(false)
    await run(() => (confirm.kind === 'level' ? deleteLevel(schemeId, confirm.id) : deleteType(schemeId, confirm.id)))
  }

  function askDelete(next: Confirm) {
    setConfirm(next)
    setConfirmOpen(true)
  }

  function openAddLevel(position: number) {
    setLevelModal((current) => ({ key: current.key + 1, open: true, mode: { kind: 'add', position } }))
  }

  function openRenameLevel(level: HierarchyLevel) {
    setLevelModal((current) => ({
      key: current.key + 1,
      open: true,
      mode: { kind: 'rename', id: level.id, name: level.name },
    }))
  }

  function openAddType(levelId: string) {
    setTypeModal((current) => ({ key: (current?.key ?? 0) + 1, open: true, mode: { kind: 'add', levelId } }))
  }

  function openEditType(type: IssueType) {
    setTypeModal((current) => ({ key: (current?.key ?? 0) + 1, open: true, mode: { kind: 'edit', type } }))
  }

  function onModalSaved(next: Hierarchy) {
    setHierarchy(next)
    setConflict(null)
    setLevelModal((current) => ({ ...current, open: false }))
    setTypeModal((current) => (current ? { ...current, open: false } : current))
  }

  function onModalRefused(err: ApiError) {
    setLevelModal((current) => ({ ...current, open: false }))
    setTypeModal((current) => (current ? { ...current, open: false } : current))
    showRefusal(err, 'Could not save the change')
  }

  // ---- Drag and drop (the buttons are the keyboard path)
  function startDrag(e: DragEvent, drag: Dragging) {
    dragging.current = drag
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', drag.id)
  }

  function allowDrop(e: DragEvent, kinds: Dragging['kind'][]) {
    if (dragging.current && kinds.includes(dragging.current.kind) && !busyRef.current) e.preventDefault()
  }

  function dropOnLevel(e: DragEvent, level: HierarchyLevel) {
    const drag = dragging.current
    dragging.current = null
    if (!drag || !hierarchy) return
    e.preventDefault()
    if (drag.kind === 'level') {
      if (drag.id !== level.id) {
        const moved = hierarchy.levels.find((l) => l.id === drag.id)
        if (moved) void moveLevel(moved, level.position)
      }
      return
    }
    dropTypeAt(drag.id, level, null)
  }

  /** Places a dragged type before `before` in `level`, or at the end of `level` when `before` is null. */
  function dropTypeAt(typeId: string, level: HierarchyLevel, before: IssueType | null) {
    const type = hierarchy?.levels.flatMap((l) => l.types).find((t) => t.id === typeId)
    if (!type || type.id === before?.id) return
    const remaining = level.types.filter((t) => t.id !== typeId)
    const at = before ? remaining.findIndex((t) => t.id === before.id) : remaining.length
    const changes: { position?: number; levelId?: string } = { position: at }
    if (type.levelId !== level.id) changes.levelId = level.id
    void moveType(type, changes)
  }

  function dropOnType(e: DragEvent, level: HierarchyLevel, type: IssueType) {
    const drag = dragging.current
    if (!drag || drag.kind !== 'type') return
    e.preventDefault()
    e.stopPropagation()
    dragging.current = null
    dropTypeAt(drag.id, level, type)
  }

  function dropOnTypes(e: DragEvent, level: HierarchyLevel) {
    const drag = dragging.current
    if (!drag || drag.kind !== 'type') return
    e.preventDefault()
    e.stopPropagation()
    dragging.current = null
    dropTypeAt(drag.id, level, null)
  }

  const levels = hierarchy?.levels ?? []
  const mode = hierarchy ? modeOf(hierarchy) : 'strict'
  const addLevelButton = (position: number, label: string) => (
    <PageButton
      variant="tertiary"
      className="hierarchy-editor__insert"
      icon={<PlusIcon size={12} weight="bold" />}
      title="Add level"
      aria-label={label}
      disabled={busy}
      onClick={() => openAddLevel(position)}
    />
  )

  return (
    <div className="hierarchy-editor" ref={rootRef}>
      <PageHeader
        title={meta?.name ?? 'Hierarchy scheme'}
        actions={
          <>
            <Link className="page-button page-button--tertiary" to="/settings/hierarchy-schemes">
              <span className="page-button__text">All schemes</span>
            </Link>
            <PageButton
              title="Add level"
              icon={<PlusIcon size={14} weight="bold" />}
              disabled={busy || !hierarchy}
              onClick={() => openAddLevel(levels.length)}
            />
          </>
        }
      />
      <p className="hierarchy-editor__intro">
        {INTRO[mode]}
        {meta && ` Used by ${plural(meta.projectCount, 'project')}. Changes here apply to all of them.`}
      </p>

      {conflict && (
        <ConflictAlert message={conflict.message} conflicts={conflict.conflicts} onDismiss={() => setConflict(null)} />
      )}

      {loading && !hierarchy && (
        <p className="hierarchy-editor__status" role="status">Loading…</p>
      )}
      {loadError && !loading && (
        <div className="hierarchy-editor__load-error" role="alert">
          <p>{loadError}</p>
          <PageButton title="Try again" variant="secondary" onClick={() => void load()} />
        </div>
      )}

      {hierarchy && (
        <>
          <SchemeRules
            settings={{ mode, maxDepth: hierarchy.maxDepth ?? null, depthLabels: hierarchy.depthLabels ?? [] }}
            disabled={busy}
            onSave={saveRules}
          />
          {levels.length > 0 && addLevelButton(0, `Add level above ${levels[0].name}`)}
          <ol className="hierarchy-editor__levels" aria-label="Hierarchy levels">
            {levels.map((level, index) => (
              <li
                key={level.id}
                className="hierarchy-level"
                onDragOver={(e) => allowDrop(e, ['level', 'type'])}
                onDrop={(e) => dropOnLevel(e, level)}
              >
                <div className="hierarchy-level__card">
                  <header className="hierarchy-level__header">
                    <span
                      className="hierarchy-editor__handle"
                      aria-hidden="true"
                      draggable={!busy}
                      onDragStart={(e) => startDrag(e, { kind: 'level', id: level.id })}
                      onDragEnd={() => (dragging.current = null)}
                    >
                      <DotsSixVerticalIcon size={18} />
                    </span>
                    <h2 className="hierarchy-level__name">{level.name}</h2>
                    {mode !== 'free' && <span className="hierarchy-level__index">Level {index + 1}</span>}
                    <div className="hierarchy-editor__buttons">
                      <PageButton
                        variant="tertiary"
                        icon={<PencilSimpleIcon size={16} />}
                        aria-label={`Rename level ${level.name}`}
                        disabled={busy}
                        onClick={() => openRenameLevel(level)}
                      />
                      <PageButton
                        variant="tertiary"
                        icon={<ArrowUpIcon size={16} />}
                        aria-label={`Move level ${level.name} up`}
                        data-focus-key={`level-up-${level.id}`}
                        disabled={busy || index === 0}
                        onClick={() => void moveLevel(level, index - 1, 'up')}
                      />
                      <PageButton
                        variant="tertiary"
                        icon={<ArrowDownIcon size={16} />}
                        aria-label={`Move level ${level.name} down`}
                        data-focus-key={`level-down-${level.id}`}
                        disabled={busy || index === levels.length - 1}
                        onClick={() => void moveLevel(level, index + 1, 'down')}
                      />
                      <PageButton
                        variant="tertiary"
                        icon={<TrashIcon size={16} />}
                        aria-label={`Delete level ${level.name}`}
                        disabled={busy}
                        onClick={() => askDelete({ kind: 'level', id: level.id, name: level.name })}
                      />
                    </div>
                  </header>

                  <div
                    className="hierarchy-level__types"
                    onDragOver={(e) => allowDrop(e, ['type'])}
                    onDrop={(e) => dropOnTypes(e, level)}
                  >
                    {level.types.length === 0 ? (
                      <p className="hierarchy-level__empty">No issue types on this level yet.</p>
                    ) : (
                      <ul aria-label={`${level.name} issue types`} className="hierarchy-types">
                        {level.types.map((type, typeIndex) => (
                          <li
                            key={type.id}
                            className="hierarchy-type"
                            onDragOver={(e) => allowDrop(e, ['type'])}
                            onDrop={(e) => dropOnType(e, level, type)}
                          >
                            <span
                              className="hierarchy-editor__handle"
                              aria-hidden="true"
                              draggable={!busy}
                              onDragStart={(e) => startDrag(e, { kind: 'type', id: type.id })}
                              onDragEnd={() => (dragging.current = null)}
                            >
                              <DotsSixVerticalIcon size={16} />
                            </span>
                            <IssueTypeIcon icon={type.icon} color={type.color} />
                            <span className="hierarchy-type__name">{type.name}</span>
                            {type.isDefault && <span className="hierarchy-type__badge">Default</span>}
                            <span className="hierarchy-type__count">{plural(type.issueCount, 'issue')}</span>
                            <div className="hierarchy-editor__buttons">
                              <PageButton
                                variant="tertiary"
                                icon={<PencilSimpleIcon size={16} />}
                                aria-label={`Edit ${type.name}`}
                                disabled={busy}
                                onClick={() => openEditType(type)}
                              />
                              <PageButton
                                variant="tertiary"
                                icon={<ArrowUpIcon size={16} />}
                                aria-label={`Move ${type.name} up`}
                                data-focus-key={`type-up-${type.id}`}
                                disabled={busy || typeIndex === 0}
                                onClick={() => void moveType(type, { position: typeIndex - 1 }, 'up')}
                              />
                              <PageButton
                                variant="tertiary"
                                icon={<ArrowDownIcon size={16} />}
                                aria-label={`Move ${type.name} down`}
                                data-focus-key={`type-down-${type.id}`}
                                disabled={busy || typeIndex === level.types.length - 1}
                                onClick={() => void moveType(type, { position: typeIndex + 1 }, 'down')}
                              />
                              {!type.isDefault && (
                                <PageButton
                                  variant="tertiary"
                                  icon={<StarIcon size={16} />}
                                  aria-label={`Make ${type.name} the default`}
                                  disabled={busy}
                                  onClick={() => void makeDefault(type)}
                                />
                              )}
                              <PageButton
                                variant="tertiary"
                                icon={<TrashIcon size={16} />}
                                aria-label={`Delete ${type.name}`}
                                disabled={busy}
                                onClick={() => askDelete({ kind: 'type', id: type.id, name: type.name })}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <PageButton
                    variant="secondary"
                    className="hierarchy-level__add-type"
                    icon={<PlusIcon size={12} weight="bold" />}
                    title="Add issue type"
                    aria-label={`Add issue type to ${level.name}`}
                    disabled={busy}
                    onClick={() => openAddType(level.id)}
                  />
                </div>
                {index < levels.length - 1 &&
                  addLevelButton(index + 1, `Add level between ${level.name} and ${levels[index + 1].name}`)}
              </li>
            ))}
          </ol>
          {levels.length > 0 && addLevelButton(levels.length, `Add level below ${levels[levels.length - 1].name}`)}
        </>
      )}

      {/* Screen readers announce each move here. */}
      <div className="hierarchy-editor__live" aria-live="polite">{announcement}</div>

      <LevelModal
        key={`level-${levelModal.key}`}
        schemeId={schemeId}
        open={levelModal.open}
        mode={levelModal.mode}
        onClose={() => setLevelModal((current) => ({ ...current, open: false }))}
        onSaved={onModalSaved}
        onRefused={onModalRefused}
      />
      {typeModal && hierarchy && (
        <IssueTypeModal
          key={`type-${typeModal.key}`}
          schemeId={schemeId}
          open={typeModal.open}
          mode={typeModal.mode}
          hierarchy={hierarchy}
          onClose={() => setTypeModal((current) => (current ? { ...current, open: false } : current))}
          onSaved={onModalSaved}
          onRefused={onModalRefused}
        />
      )}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={confirm?.kind === 'level' ? 'Delete level' : 'Delete issue type'}
        width={420}
        footer={
          <>
            <PageButton title="Cancel" variant="tertiary" onClick={() => setConfirmOpen(false)} />
            <PageButton title="Delete" variant="danger" onClick={() => void confirmDelete()} />
          </>
        }
      >
        <p>
          {confirm?.kind === 'level'
            ? `Delete the "${confirm.name}" level and its issue types?`
            : `Delete the "${confirm?.name}" issue type?`}
        </p>
      </Modal>
    </div>
  )
}
