import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { DotsThreeIcon } from '@phosphor-icons/react'
import { useListStore } from '../listStore'
import type { CellProps, IssueCellProps } from './types'

interface MenuItem {
  id: string
  label: string
  disabled: boolean
  title?: string
  onSelect: () => void
}

export default function RowActionsMenu({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssueActions row={row} store={store} />
}

function IssueActions({ row, store }: IssueCellProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const hierarchyLoaded = useListStore(store, (s) => s.hierarchy !== null)
  const sortActive = useListStore(store, (s) => s.sortActive)
  const moving = useListStore(store, (s) => s.moving)
  const readOnly = useListStore(store, (s) => s.readOnly)
  const hasPrevious = useListStore(store, (s) => s.neighbours.get(row.id)?.previousId != null)
  const hasNext = useListStore(store, (s) => s.neighbours.get(row.id)?.nextId != null)
  const hasParent = useListStore(store, (s) => s.issuesById.get(row.id)?.parentId != null)

  const items: MenuItem[] = []
  const { actions } = store.get()
  if (row.canHaveChildren && hierarchyLoaded) {
    items.push({ id: 'add-child', label: 'Add child issue', disabled: false, onSelect: () => actions.addChild(row.id) })
  }
  const stepTitle = sortActive ? 'Clear the sort to reorder' : undefined
  items.push({
    id: 'up',
    label: 'Move up',
    disabled: !hasPrevious || sortActive || moving,
    title: stepTitle,
    onSelect: () => actions.moveStep(row.id, 'up'),
  })
  items.push({
    id: 'down',
    label: 'Move down',
    disabled: !hasNext || sortActive || moving,
    title: stepTitle,
    onSelect: () => actions.moveStep(row.id, 'down'),
  })
  const typesTitle = hierarchyLoaded ? undefined : "Issue types couldn't be loaded"
  items.push({
    id: 'move-to',
    label: 'Make subtask of…',
    disabled: row.foreign || !hierarchyLoaded || moving,
    title: row.foreign ? 'Open it in its own project to change its parent' : typesTitle,
    onSelect: () => actions.openMoveTo(row.id),
  })
  items.push({
    id: 'promote',
    label: 'Promote',
    disabled: row.foreign || !hasParent || !hierarchyLoaded || moving,
    title: row.foreign
      ? 'Open it in its own project to change its parent'
      : !hasParent
        ? 'Already at the top level'
        : typesTitle,
    onSelect: () => actions.promote(row.id),
  })
  items.push({
    id: 'change-type',
    label: 'Change type…',
    disabled: !hierarchyLoaded,
    title: typesTitle,
    onSelect: () => actions.openChangeType(row.id),
  })
  items.push({
    id: 'move-to-project',
    label: 'Move to another project…',
    disabled: moving,
    onSelect: () => actions.openMoveToProject(row.id),
  })

  function close(returnFocus: boolean) {
    setOpen(false)
    if (returnFocus) buttonRef.current?.focus()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="list-cell__actions"
        data-cell-activate
        data-row-id={row.id}
        aria-label={`Actions for ${row.code}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={readOnly}
        onClick={() => setOpen((current) => !current)}
      >
        <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
      </button>
      {open && <Menu label={`Actions for ${row.code}`} items={items} anchor={buttonRef} onClose={close} />}
    </>
  )
}

function Menu({
  label,
  items,
  anchor,
  onClose,
}: {
  label: string
  items: MenuItem[]
  anchor: RefObject<HTMLButtonElement | null>
  onClose: (returnFocus: boolean) => void
}) {
  const menuRef = useRef<HTMLUListElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)

  // Under the button, with the menu's right edge on the button's right edge.
  useLayoutEffect(() => {
    const rect = anchor.current?.getBoundingClientRect()
    if (!rect) return
    const width = menuRef.current?.offsetWidth ?? 180
    setPosition({ top: rect.bottom + 4, left: Math.max(8, rect.right - width) })
  }, [anchor])

  // The first enabled item has focus when the menu opens.
  useEffect(() => {
    const list = menuRef.current
    if (!list) return
    const index = items.findIndex((item) => !item.disabled)
    list.querySelectorAll<HTMLElement>('[role="menuitem"]')[Math.max(index, 0)]?.focus()
    // Only on open: the items are rebuilt on every render of the cell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A press outside closes the menu.
  useEffect(() => {
    function onPress(e: MouseEvent) {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || anchor.current?.contains(target)) return
      onClose(false)
    }
    document.addEventListener('mousedown', onPress)
    return () => document.removeEventListener('mousedown', onPress)
  }, [anchor, onClose])

  function focusItem(index: number) {
    const nodes = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    if (!nodes || nodes.length === 0) return
    nodes[(index + nodes.length) % nodes.length].focus()
  }

  function onKeyDown(e: KeyboardEvent<HTMLUListElement>) {
    const nodes = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const current = nodes.indexOf(document.activeElement as HTMLElement)
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        focusItem(current + 1)
        break
      case 'ArrowUp':
        e.preventDefault()
        focusItem(current < 0 ? -1 : current - 1)
        break
      case 'Home':
        e.preventDefault()
        focusItem(0)
        break
      case 'End':
        e.preventDefault()
        focusItem(nodes.length - 1)
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (current >= 0) activate(items[current])
        break
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        onClose(true)
        break
      case 'Tab':
        onClose(false)
        break
    }
  }

  function activate(item: MenuItem | undefined) {
    if (!item || item.disabled) return
    onClose(false)
    item.onSelect()
  }

  return createPortal(
    <ul
      ref={menuRef}
      role="menu"
      aria-label={label}
      className="list-menu"
      style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: 'hidden' }}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <li
          key={item.id}
          role="menuitem"
          tabIndex={-1}
          aria-disabled={item.disabled || undefined}
          title={item.title}
          className="list-menu__item"
          onClick={() => activate(item)}
        >
          {item.label}
        </li>
      ))}
    </ul>,
    document.body,
  )
}
