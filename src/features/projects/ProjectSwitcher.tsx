import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { CaretDownIcon } from '@phosphor-icons/react'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { projectPageOf } from './projectLookup'
import { useProjects } from './projectsContext'
import { useNavProject } from './useNavProject'
import './ProjectSwitcher.scss'

/** A disclosure button in the side nav that lists the active projects and opens one. */
export default function ProjectSwitcher() {
  const { projects } = useProjects()
  const current = useNavProject()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listId = 'project-switcher-list'

  const active = projects.filter((p) => p.archivedAt === null)
  // A link keeps the page type (board or list) and drops the query.
  const page = projectPageOf(location.pathname) ?? 'board'

  useEffect(() => {
    if (!open) return
    function onPress(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPress)
    return () => document.removeEventListener('mousedown', onPress)
  }, [open])

  return (
    <div
      ref={rootRef}
      className="project-switcher"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
          buttonRef.current?.focus()
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="project-switcher__button"
        aria-expanded={open}
        aria-controls={listId}
        title={current?.name}
        onClick={() => setOpen((value) => !value)}
      >
        {current && <IssueTypeIcon icon={current.icon} color={current.color} size={16} />}
        <span className="project-switcher__label">{current ? `Project: ${current.name}` : 'Projects'}</span>
        <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <ul id={listId} className="project-switcher__list">
          {active.map((project) => (
            <li key={project.id}>
              <Link
                to={`/p/${project.key}/${page}`}
                className="project-switcher__link"
                title={project.name}
                aria-current={project.id === current?.id ? 'true' : undefined}
                onClick={() => setOpen(false)}
              >
                <IssueTypeIcon icon={project.icon} color={project.color} size={16} />
                <span className="project-switcher__name">{project.name}</span>
                <span className="project-switcher__key">{project.key}</span>
              </Link>
            </li>
          ))}
          <li>
            <Link to="/projects" className="project-switcher__link project-switcher__all" onClick={() => setOpen(false)}>
              All projects
            </Link>
          </li>
        </ul>
      )}
    </div>
  )
}
