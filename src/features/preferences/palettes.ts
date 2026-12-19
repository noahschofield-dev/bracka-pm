// The colour palette, kept in localStorage (like src/pages/boardPrefs.ts). It's per browser rather than
// per user, so it can be applied before we know who is signed in, and on the login page too.
// The colours themselves are in src/styles/_palettes.scss, under the same ids.
export const PALETTES = [
  { id: 'indigo', name: 'Indigo', description: 'Cool greys with an indigo accent. The default.', dark: false },
  { id: 'forest', name: 'Forest', description: 'Soft greens with an emerald accent.', dark: false },
  { id: 'terracotta', name: 'Terracotta', description: 'Warm sand with a burnt orange accent.', dark: false },
  { id: 'midnight', name: 'Midnight', description: 'Deep navy with a lavender accent.', dark: true },
  { id: 'carbon', name: 'Carbon', description: 'Neutral near-black with a teal accent.', dark: true },
] as const

export type PaletteId = (typeof PALETTES)[number]['id']

const PALETTE_KEY = 'bracka.palette'
const DEFAULT_PALETTE: PaletteId = 'indigo'

/** An unknown id (or no storage) means the default palette. */
export function readPalette(): PaletteId {
  try {
    const stored = localStorage.getItem(PALETTE_KEY)
    return PALETTES.find((p) => p.id === stored)?.id ?? DEFAULT_PALETTE
  } catch {
    return DEFAULT_PALETTE
  }
}

export function writePalette(id: PaletteId): void {
  try {
    localStorage.setItem(PALETTE_KEY, id)
  } catch {
    // Storage can be unavailable (private mode); the preference just isn't remembered.
  }
}

/** Recolours the whole app. `e-dark-mode` is the class Syncfusion's theme uses for its dark colours. */
export function applyPalette(id: PaletteId): void {
  const root = document.documentElement
  root.dataset.palette = id
  root.classList.toggle('e-dark-mode', PALETTES.some((p) => p.id === id && p.dark))
}
