import { createContext } from 'react'

/**
 * The element next to the main page area where a docked SidePanel renders itself.
 * Layout provides it; SidePanel reads it. null until Layout has mounted.
 */
export const SidePanelSlotContext = createContext<HTMLElement | null>(null)
