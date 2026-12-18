import { useState } from 'react'
import { Outlet } from 'react-router'
import ProjectsProvider from '../../features/projects/ProjectsProvider'
import Header from '../Header/Header'
import SideNav from '../SideNav/SideNav'
import { SidePanelSlotContext } from './SidePanelSlot'
import styles from './Layout.module.scss'

/**
 * Signed-in app frame: header, collapsible side navigation, and the routed page.
 * The page and an optional docked SidePanel share one row; opening the panel squeezes the page.
 */
export default function Layout() {
  const [navOpen, setNavOpen] = useState(true)
  // A state (not a ref) so SidePanel re-renders once the slot element exists.
  const [panelSlot, setPanelSlot] = useState<HTMLElement | null>(null)

  return (
    <ProjectsProvider>
      <Header onMenuClick={() => setNavOpen((open) => !open)} />
      <SideNav open={navOpen} />
      <div className={navOpen ? `${styles.frame} ${styles.shifted}` : styles.frame}>
        <SidePanelSlotContext.Provider value={panelSlot}>
          <main className={styles.main}>
            <Outlet />
          </main>
        </SidePanelSlotContext.Provider>
        <div ref={setPanelSlot} className={styles.panelSlot} />
      </div>
    </ProjectsProvider>
  )
}
