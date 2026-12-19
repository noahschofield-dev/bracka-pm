import { FlowArrowIcon, HouseIcon, FoldersIcon, KanbanIcon, ListBulletsIcon, TreeStructureIcon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

export interface SideNavItem {
  title: string
  icon: ReactNode
  link: string
}

// Add an entry here when you add a top-level page (and its <Route> in App.tsx).
// BOARD and LIST belong to a project, so they are left out when there is no project to open.
export function sideNavItems(projectKey: string | null): SideNavItem[] {
  return [
    { title: 'HOME', icon: <HouseIcon size={20} />, link: '/' },
    ...(projectKey
      ? [
          { title: 'BOARD', icon: <KanbanIcon size={20} />, link: `/p/${projectKey}/board` },
          { title: 'LIST', icon: <ListBulletsIcon size={20} />, link: `/p/${projectKey}/list` },
        ]
      : []),
    { title: 'PROJECTS', icon: <FoldersIcon size={20} />, link: '/projects' },
    { title: 'HIERARCHY', icon: <TreeStructureIcon size={20} />, link: '/settings/hierarchy-schemes' },
    { title: 'WORKFLOWS', icon: <FlowArrowIcon size={20} />, link: '/settings/workflows' },
  ]
}
