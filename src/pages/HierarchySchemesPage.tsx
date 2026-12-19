import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { PlusIcon } from '@phosphor-icons/react'
import PageButton from '../components/Buttons/PageButton'
import Modal from '../components/Modal/Modal'
import PageHeader from '../components/PageHeader/PageHeader'
import { HIERARCHY_MODE_LABELS, type HierarchyScheme } from '../../shared/hierarchy.ts'
import { deleteScheme, listSchemes } from '../features/hierarchy/api'
import SchemeModal from '../features/hierarchy/SchemeModal'
import './HierarchySchemesPage.scss'

type ModalState = {
  key: number
  open: boolean
  mode: React.ComponentProps<typeof SchemeModal>['mode']
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** "Strict", "Flexible", "Free" or "Free, up to 7 levels". */
const modeText = (scheme: HierarchyScheme) =>
  scheme.mode === 'free' && scheme.maxDepth !== null
    ? `${HIERARCHY_MODE_LABELS.free}, up to ${plural(scheme.maxDepth, 'level')}`
    : HIERARCHY_MODE_LABELS[scheme.mode]

/** /settings/hierarchy-schemes: every hierarchy scheme, with create, copy, rename and delete. */
export default function HierarchySchemesPage() {
  const [schemes, setSchemes] = useState<HierarchyScheme[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [modal, setModal] = useState<ModalState | null>(null)
  const [deleting, setDeleting] = useState<HierarchyScheme | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const counter = useRef(0)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setSchemes(await listSchemes())
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load the hierarchy schemes')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
    void load()
  }, [load])

  function openModal(mode: ModalState['mode']) {
    counter.current += 1
    setModal({ mode, key: counter.current, open: true })
  }

  function closeModal() {
    setModal((current) => (current ? { ...current, open: false } : null))
  }

  async function onSaved(saved: HierarchyScheme, creating: boolean) {
    closeModal()
    setActionError(null)
    setAnnouncement(creating ? `${saved.name} created.` : `${saved.name} renamed.`)
    // The list order and counts depend on the server, so reload rather than patching in place.
    try {
      setSchemes(await listSchemes())
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not reload the hierarchy schemes')
    }
  }

  function askDelete(scheme: HierarchyScheme) {
    setDeleting(scheme)
    setDeleteOpen(true)
  }

  async function confirmDelete() {
    if (!deleting || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setActionError(null)
    try {
      await deleteScheme(deleting.id)
      setSchemes((current) => current?.filter((scheme) => scheme.id !== deleting.id) ?? current)
      setAnnouncement(`${deleting.name} deleted.`)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not delete the scheme')
    } finally {
      busyRef.current = false
      setBusy(false)
      setDeleteOpen(false)
    }
  }

  return (
    <div className="schemes-page">
      <PageHeader
        title="Hierarchy schemes"
        actions={
          <PageButton
            title="Create scheme"
            icon={<PlusIcon size={14} weight="bold" />}
            disabled={!schemes}
            onClick={() => schemes && openModal({ kind: 'create', schemes })}
          />
        }
      />
      <p className="schemes-page__intro">
        A scheme defines the levels and issue types that a project uses. Several projects can share one scheme, and changes
        to a scheme apply to all of them.
      </p>
      {loadError && !loading && (
        <p className="schemes-page__error" role="alert">
          <span>Could not load the hierarchy schemes: {loadError}</span>
          <PageButton title="Try again" variant="secondary" onClick={() => void load()} />
        </p>
      )}
      {actionError && (
        <p className="schemes-page__error" role="alert">
          <span>{actionError}</span>
          <PageButton title="Dismiss" variant="tertiary" onClick={() => setActionError(null)} />
        </p>
      )}
      {loading && !schemes ? (
        <p className="schemes-page__status" role="status">Loading…</p>
      ) : (
        schemes && (
          <table className="schemes-page__table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Levels</th>
                <th scope="col">Mode</th>
                <th scope="col">Used by</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {schemes.map((scheme) => (
                <tr key={scheme.id}>
                  <td className="schemes-page__name">
                    <Link to={`/settings/hierarchy-schemes/${scheme.id}`}>{scheme.name}</Link>
                    {scheme.isDefault && <span className="schemes-page__badge">Default</span>}
                  </td>
                  <td className="schemes-page__levels">{scheme.levels.map((level) => level.name).join(' > ')}</td>
                  <td>{modeText(scheme)}</td>
                  <td>{plural(scheme.projectCount, 'project')}</td>
                  <td>
                    <div className="schemes-page__actions">
                      <PageButton
                        title="Rename"
                        variant="secondary"
                        aria-label={`Rename ${scheme.name}`}
                        onClick={() => openModal({ kind: 'rename', scheme })}
                      />
                      {!scheme.isDefault && (
                        <PageButton
                          title="Delete"
                          variant="tertiary"
                          aria-label={`Delete ${scheme.name}`}
                          onClick={() => askDelete(scheme)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
      <div className="visually-hidden" role="status">{announcement}</div>
      {modal && (
        <SchemeModal
          key={modal.key}
          open={modal.open}
          mode={modal.mode}
          onClose={closeModal}
          onSaved={(saved) => void onSaved(saved, modal.mode.kind === 'create')}
        />
      )}
      <Modal
        open={deleteOpen}
        onClose={() => !busy && setDeleteOpen(false)}
        title={deleting ? `Delete "${deleting.name}"?` : 'Delete scheme'}
        width={420}
        footer={
          <>
            <PageButton title="Cancel" variant="tertiary" onClick={() => setDeleteOpen(false)} disabled={busy} />
            <PageButton
              title={busy ? 'Deleting…' : 'Delete'}
              variant="danger"
              onClick={() => void confirmDelete()}
              disabled={busy}
            />
          </>
        }
      >
        <p>Its levels and issue types are deleted. No work items are affected.</p>
      </Modal>
    </div>
  )
}
