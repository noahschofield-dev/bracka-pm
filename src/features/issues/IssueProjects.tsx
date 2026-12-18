import { useEffect, useMemo, useRef, useState } from 'react'
import { PlusIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import type { Issue } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { OptionSelect } from './fields'
import './IssueProjects.scss'

interface IssueProjectsProps {
  issue: Issue
  /** The loaded issues, to find the root item of an issue that has a parent. */
  issues: Issue[]
  /** Every project, archived ones included. */
  projects: Project[]
  /** The project whose board or list is open (the panel is read-only when it is archived, see `readOnly`). */
  currentProject: Project
  /** The open project is archived: no control is shown. */
  readOnly?: boolean
  onAdd: (projectId: string) => Promise<unknown>
  onRemove: (projectId: string) => Promise<unknown>
  onSetSection: (projectId: string, sectionId: string) => Promise<unknown>
  /** Opens another issue (the root item of an issue that has a parent). */
  onOpenIssue?: (id: string) => void
}

interface Row {
  project: Project
  sectionId: string | null
  home: boolean
}

const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** The root item of `issue` (itself when it has no parent). Safe against cycles in bad data. */
function rootOf(issues: Issue[], issue: Issue): Issue | null {
  const byId = new Map(issues.map((i) => [i.id, i]))
  const seen = new Set<string>([issue.id])
  let current: Issue = issue
  while (current.parentId) {
    const parent = byId.get(current.parentId)
    if (!parent || seen.has(parent.id)) return null
    seen.add(parent.id)
    current = parent
  }
  return current
}

function rowsOf(issue: Issue, projects: Project[]): Row[] {
  const byId = new Map(projects.map((p) => [p.id, p]))
  const home = byId.get(issue.projectId)
  const rows: Row[] = home ? [{ project: home, sectionId: issue.sectionId, home: true }] : []
  for (const placement of issue.extraProjects) {
    const project = byId.get(placement.projectId)
    if (project) rows.push({ project, sectionId: placement.sectionId, home: false })
  }
  return rows
}

/** The "Projects" part of the details panel: where the issue lives, its section in each, and add/remove. */
export default function IssueProjects({
  issue,
  issues,
  projects,
  readOnly = false,
  onAdd,
  onRemove,
  onSetSection,
  onOpenIssue,
}: IssueProjectsProps) {
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [sectionErrors, setSectionErrors] = useState<Record<string, string>>({})
  const [status, setStatus] = useState('')
  const [addId, setAddId] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const sectionRef = useRef<HTMLElement>(null)
  const needFocus = useRef(false)

  const root = useMemo(() => (issue.parentId ? rootOf(issues, issue) : issue), [issues, issue])
  const rows = useMemo(() => (root ? rowsOf(root, projects) : []), [root, projects])
  const homeRow = rows[0]
  const homeActive = homeRow?.project.archivedAt === null
  const available = useMemo(() => {
    const inIds = new Set(rows.map((row) => row.project.id))
    return projects.filter((p) => p.archivedAt === null && !inIds.has(p.id))
  }, [projects, rows])
  const chosenId = available.some((p) => p.id === addId) ? addId : (available[0]?.id ?? '')

  // After an add or remove the focused control may be gone: put focus on the section heading.
  useEffect(() => {
    if (busy || !needFocus.current) return
    needFocus.current = false
    const active = document.activeElement
    if (!active || !sectionRef.current?.contains(active) || (active as HTMLButtonElement).disabled) {
      headingRef.current?.focus()
    }
  }, [busy, rows.length])

  /** One request at a time. Returns true when it worked. */
  async function run(action: () => Promise<unknown>, onError: (text: string) => void): Promise<boolean> {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(true)
    setError(null)
    setStatus('')
    try {
      await action()
      return true
    } catch (err) {
      onError(message(err, 'Could not save the change'))
      return false
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function add() {
    const target = projects.find((p) => p.id === chosenId)
    if (!target) return
    const ok = await run(() => onAdd(target.id), setError)
    if (ok) {
      needFocus.current = true
      setStatus(`${issue.key} was added to ${target.name}.`)
    }
  }

  async function remove(project: Project) {
    const ok = await run(() => onRemove(project.id), setError)
    if (ok) {
      needFocus.current = true
      setStatus(`${issue.key} was removed from ${project.name}.`)
    }
  }

  async function changeSection(project: Project, sectionId: string) {
    setSectionErrors((current) => {
      const { [project.id]: _removed, ...rest } = current
      void _removed
      return rest
    })
    const ok = await run(
      () => onSetSection(project.id, sectionId),
      (text) => setSectionErrors((current) => ({ ...current, [project.id]: text })),
    )
    if (ok) {
      const name = project.sections.find((s) => s.id === sectionId)?.name ?? 'the new section'
      setStatus(`Section in ${project.name} is now ${name}.`)
    }
  }

  const heading = (
    <h4 id="issue-details-projects-heading" ref={headingRef} tabIndex={-1} className="issue-details__label">
      Projects
    </h4>
  )

  // An issue with a parent is in the same projects as its root item.
  if (issue.parentId) {
    return (
      <section className="issue-details__section issue-projects" aria-labelledby="issue-details-projects-heading">
        {heading}
        <ul className="issue-projects__list">
          {rows.map((row) => (
            <li key={row.project.id} className="issue-projects__row">
              <IssueTypeIcon icon={row.project.icon} color={row.project.color} />
              <span className="issue-projects__name">{row.project.name}</span>
            </li>
          ))}
        </ul>
        <p className="issue-projects__note">
          Sub-items follow{' '}
          {root && onOpenIssue ? (
            <button type="button" className="issue-link-button" onClick={() => onOpenIssue(root.id)}>
              {root.key}
            </button>
          ) : (
            (root?.key ?? 'their root item')
          )}
          . Change its projects there.
        </p>
      </section>
    )
  }

  return (
    <section
      ref={sectionRef}
      className="issue-details__section issue-projects"
      aria-labelledby="issue-details-projects-heading"
    >
      {heading}
      <ul className="issue-projects__list">
        {rows.map((row) => {
          const archived = row.project.archivedAt !== null
          const selectId = `issue-projects-section-${row.project.id}`
          const options = row.project.sections.map((s) => ({ value: s.id, label: s.name }))
          return (
            <li key={row.project.id} className="issue-projects__row">
              <div className="issue-projects__head">
                <IssueTypeIcon icon={row.project.icon} color={row.project.color} />
                <span className="issue-projects__key">{row.project.key}</span>
                <span className="issue-projects__name">{row.project.name}</span>
                {row.home && <span className="issue-projects__badge">Home</span>}
                {archived && <span className="issue-projects__badge issue-projects__badge--warn">Archived</span>}
              </div>
              {!readOnly && (
                <div className="issue-projects__controls">
                  <label htmlFor={selectId} className="visually-hidden">
                    Section in {row.project.name}
                  </label>
                  <OptionSelect
                    id={selectId}
                    options={options}
                    value={row.sectionId ?? ''}
                    onChange={(sectionId) => void changeSection(row.project, sectionId)}
                    disabled={archived || busy}
                  />
                  {!row.home && (
                    <PageButton
                      title="Remove"
                      variant="tertiary"
                      aria-label={`Remove ${issue.key} from ${row.project.name}`}
                      disabled={archived || busy}
                      onClick={() => void remove(row.project)}
                    />
                  )}
                </div>
              )}
              {sectionErrors[row.project.id] && (
                <p className="form-field__error" role="alert">
                  {sectionErrors[row.project.id]}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {!readOnly && available.length > 0 && (
        <div className="issue-projects__add">
          <label htmlFor="issue-projects-add" className="issue-details__label">
            Add to project
          </label>
          <div className="issue-projects__controls">
            <OptionSelect
              id="issue-projects-add"
              options={available.map((p) => ({ value: p.id, label: p.name }))}
              value={chosenId}
              onChange={setAddId}
              disabled={!homeActive || busy}
            />
            <PageButton
              title="Add"
              variant="secondary"
              icon={<PlusIcon size={14} weight="bold" />}
              disabled={!homeActive || busy || chosenId === ''}
              onClick={() => void add()}
            />
          </div>
          {!homeActive && homeRow && (
            <p className="issue-projects__note">{homeRow.project.name} is archived, so {issue.key} can&apos;t be added to other projects.</p>
          )}
        </div>
      )}
      {error && (
        <p className="form-field__error" role="alert">
          {error}
        </p>
      )}
      <div className="visually-hidden" role="status">
        {status}
      </div>
    </section>
  )
}
