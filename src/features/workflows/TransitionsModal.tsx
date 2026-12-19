import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import Modal from '../../components/Modal/Modal'
import type { StatusTransition, Workflow } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import { setTransitions } from './api'
import StatusBadge from './StatusBadge'
import './TransitionsModal.scss'

interface TransitionsModalProps {
  open: boolean
  workflow: Workflow
  onClose: () => void
  onSaved: (workflow: Workflow) => void
  /** Called when the server says the statuses changed meanwhile (a 400 on `transitions`). */
  onRefused: (error: ApiError) => void
}

const FORM_ID = 'transitions-form'
const pairKey = (fromId: string, toId: string) => `${fromId}>${toId}`

/** Every move between two different statuses of the workflow. */
function everyPair(workflow: Workflow): Set<string> {
  const pairs = new Set<string>()
  for (const from of workflow.statuses) for (const to of workflow.statuses) if (from.id !== to.id) pairs.add(pairKey(from.id, to.id))
  return pairs
}

/**
 * The dialog that edits a workflow's rule and its allowed moves as a matrix (rows are where an item is,
 * columns where it goes). Nothing is saved until "Save". Remount it (change its `key`) to reset.
 */
export default function TransitionsModal({ open, workflow, onClose, onSaved, onRefused }: TransitionsModalProps) {
  const statuses = [...workflow.statuses].sort((a, b) => a.position - b.position)
  const ruleRef = useRef<HTMLInputElement>(null)
  const boxes = useRef(new Map<string, HTMLInputElement>())
  const submitting = useRef(false)
  const [enforce, setEnforce] = useState(workflow.enforceTransitions)
  // The first time the rule is turned on nothing is saved yet, so every move starts ticked.
  const [pairs, setPairs] = useState<Set<string>>(() =>
    !workflow.enforceTransitions && workflow.transitions.length === 0
      ? everyPair(workflow)
      : new Set(workflow.transitions.map((pair) => pairKey(pair.fromId, pair.toId))),
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) ruleRef.current?.focus()
  }, [open])

  function toggle(fromId: string, toId: string, checked: boolean) {
    setPairs((current) => {
      const next = new Set(current)
      if (checked) next.add(pairKey(fromId, toId))
      else next.delete(pairKey(fromId, toId))
      return next
    })
  }

  /** Arrow keys move to the next checkbox in that direction, skipping the "–" cells and stopping at the edges. */
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>, row: number, column: number) {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]
    if (!step) return
    e.preventDefault()
    let r = row + step[0]
    let c = column + step[1]
    while (r >= 0 && c >= 0 && r < statuses.length && c < statuses.length) {
      const next = boxes.current.get(`${r}:${c}`)
      if (next) {
        next.focus()
        return
      }
      r += step[0]
      c += step[1]
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setError(null)
    setSaving(true)
    try {
      // With the rule off the saved list is sent back unchanged, so it is there when the rule is turned on again.
      const transitions: StatusTransition[] = enforce
        ? statuses.flatMap((from) =>
            statuses.filter((to) => pairs.has(pairKey(from.id, to.id))).map((to) => ({ fromId: from.id, toId: to.id })),
          )
        : workflow.transitions
      onSaved(await setTransitions(workflow.id, { enforce, transitions }))
    } catch (err) {
      if (err instanceof ApiError && err.field === 'transitions') {
        onRefused(err)
        return
      }
      setError(err instanceof Error ? err.message : 'Could not save the transitions')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Transitions of ${workflow.name}`}
      width={720}
      closeOnBackdrop={false}
      footer={
        <>
          <PageButton title="Cancel" variant="tertiary" onClick={onClose} disabled={saving} />
          <PageButton title={saving ? 'Saving…' : 'Save'} type="submit" form={FORM_ID} disabled={saving} />
        </>
      }
    >
      <form id={FORM_ID} className="transitions-modal" onSubmit={onSubmit} noValidate>
        {error && <p className="transitions-modal__error" role="alert">{error}</p>}
        <label className="transitions-modal__rule">
          <input ref={ruleRef} type="checkbox" checked={enforce} onChange={(e) => setEnforce(e.target.checked)} />
          Only allow the transitions ticked below
        </label>
        <p className="transitions-modal__hint">
          {enforce
            ? 'Items can only change status along the ticked moves. A row is where an item is now, a column is where it goes.'
            : 'The rule is off: items can move from any status to any other. Any moves already saved are kept. Changes to the boxes are only saved while the rule is on.'}
        </p>
        <div className="transitions-modal__buttons">
          <PageButton title="Allow all" variant="secondary" disabled={!enforce || saving} onClick={() => setPairs(everyPair(workflow))} />
          <PageButton title="Clear all" variant="secondary" disabled={!enforce || saving} onClick={() => setPairs(new Set())} />
        </div>
        <div className="transitions-modal__scroll">
          <table className="transitions-matrix">
            <caption className="visually-hidden">Allowed transitions: from the row&apos;s status to the column&apos;s status</caption>
            <thead>
              <tr>
                <td />
                {statuses.map((to) => (
                  <th key={to.id} scope="col">
                    <StatusBadge name={to.name} color={to.color} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {statuses.map((from, row) => (
                <tr key={from.id}>
                  <th scope="row">
                    <StatusBadge name={from.name} color={from.color} />
                  </th>
                  {statuses.map((to, column) => (
                    <td key={to.id}>
                      {from.id === to.id ? (
                        <span aria-hidden="true">–</span>
                      ) : (
                        <input
                          ref={(element) => {
                            if (element) boxes.current.set(`${row}:${column}`, element)
                            else boxes.current.delete(`${row}:${column}`)
                          }}
                          type="checkbox"
                          aria-label={`From ${from.name} to ${to.name}`}
                          checked={pairs.has(pairKey(from.id, to.id))}
                          disabled={!enforce || saving}
                          onChange={(e) => toggle(from.id, to.id, e.target.checked)}
                          onKeyDown={(e) => onKeyDown(e, row, column)}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </form>
    </Modal>
  )
}
