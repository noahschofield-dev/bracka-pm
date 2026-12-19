// Helpers for the hierarchy scheme tests (synthetic data only).
import type { Hierarchy, HierarchyScheme } from '../../shared/hierarchy.ts'
import { api, body } from './helpers.ts'
import { createScheme, getHierarchy, send } from './tree-helpers.ts'

/** The ids of a scheme's types, by name. Unlike defaultTypeIds() it only looks at one scheme. */
export function typeIds(h: Hierarchy): Record<string, string> {
  return Object.fromEntries(h.levels.flatMap((l) => l.types).map((t) => [t.name, t.id]))
}

/** The ids of a scheme's levels, by name. */
export function levelIds(h: Hierarchy): Record<string, string> {
  return Object.fromEntries(h.levels.map((l) => [l.name, l.id]))
}

/** A copy of the default scheme (Epic > Standard > Sub-task, new ids). */
export async function copyOfDefault(cookie: string, name = 'Copy'): Promise<HierarchyScheme> {
  const defaults = (await body<{ schemes: HierarchyScheme[] }>(await api('/api/hierarchy-schemes', { cookie }))).schemes
  return createScheme(cookie, { name, copyFromId: defaults.find((s) => s.isDefault)!.id })
}

/** An empty scheme: one level "Standard" with the type "Task". */
export async function flatScheme(cookie: string, name = 'Flat'): Promise<HierarchyScheme> {
  return createScheme(cookie, { name })
}

/** Adds a type to a level of a scheme and returns the scheme's new hierarchy. */
export async function addType(cookie: string, schemeId: string, levelId: string, name: string, position?: number): Promise<Hierarchy> {
  const res = await api(`/api/hierarchy-schemes/${schemeId}/types`, {
    ...send('POST', { levelId, name, icon: 'flag', color: '#2563eb', ...(position === undefined ? {} : { position }) }),
    cookie,
  })
  if (res.status !== 201) throw new Error(`add type failed: ${res.status} ${await res.text()}`)
  return (await body<{ hierarchy: Hierarchy }>(res)).hierarchy
}

/** Maps each type of the default scheme to the type of the same name in `target`. */
export function mapByName(from: Hierarchy, target: Hierarchy): Record<string, string> {
  const to = typeIds(target)
  const map: Record<string, string> = {}
  for (const t of from.levels.flatMap((l) => l.types)) if (to[t.name]) map[t.id] = to[t.name]
  return map
}

export { getHierarchy }
