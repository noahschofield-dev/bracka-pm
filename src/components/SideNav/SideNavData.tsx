import { HouseIcon, FoldersIcon, TreeStructureIcon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

export interface SideNavItem {
  title: string
  icon: ReactNode
  link: string
}

// Add an entry here when you add a top-level page (and its <Route> in App.tsx).
export const sideNavItems: SideNavItem[] = [
  { title: 'HOME', icon: <HouseIcon size={20} />, link: '/' },
  { title: 'BOARDS', icon: <FoldersIcon size={20} />, link: '/boards' },
  { title: 'HIERARCHY', icon: <TreeStructureIcon size={20} />, link: '/settings/issue-hierarchy' },
]
