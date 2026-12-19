import type { Hierarchy, HierarchyMode, HierarchyScheme, IssueTypeIconName, SchemeUpdate } from '../../../shared/hierarchy.ts'
import { apiRequest } from '../../lib/api'

type HierarchyResponse = { hierarchy: Hierarchy }

const send = async (url: string, method: string, payload?: unknown): Promise<Hierarchy> =>
  (
    await apiRequest<HierarchyResponse>(url, {
      method,
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
  ).hierarchy

const base = (schemeId: string) => `/api/hierarchy-schemes/${schemeId}`

/** Every scheme with its levels and types: the default first, then by name. */
export async function listSchemes(): Promise<HierarchyScheme[]> {
  return (await apiRequest<{ schemes: HierarchyScheme[] }>('/api/hierarchy-schemes')).schemes
}

export async function getScheme(id: string): Promise<HierarchyScheme> {
  return (await apiRequest<{ scheme: HierarchyScheme }>(base(id))).scheme
}

/** Creates a scheme: empty (in `mode`), or a copy of `copyFromId`. */
export async function createScheme(input: {
  name: string
  copyFromId?: string
  mode?: HierarchyMode
}): Promise<HierarchyScheme> {
  return (
    await apiRequest<{ scheme: HierarchyScheme }>('/api/hierarchy-schemes', { method: 'POST', body: JSON.stringify(input) })
  ).scheme
}

export async function renameScheme(id: string, name: string): Promise<HierarchyScheme> {
  return (await apiRequest<{ scheme: HierarchyScheme }>(base(id), { method: 'PATCH', body: JSON.stringify({ name }) })).scheme
}

/** Changes the name, mode, max depth or depth labels of a scheme. Send only what changed. */
export async function updateScheme(id: string, changes: SchemeUpdate): Promise<HierarchyScheme> {
  return (await apiRequest<{ scheme: HierarchyScheme }>(base(id), { method: 'PATCH', body: JSON.stringify(changes) })).scheme
}

export async function deleteScheme(id: string): Promise<void> {
  await apiRequest<{ ok: true }>(base(id), { method: 'DELETE' })
}

export const createLevel = (schemeId: string, input: { name: string; position: number }) =>
  send(`${base(schemeId)}/levels`, 'POST', input)

export const updateLevel = (schemeId: string, id: string, changes: { name?: string; position?: number }) =>
  send(`${base(schemeId)}/levels/${id}`, 'PATCH', changes)

export const deleteLevel = (schemeId: string, id: string) => send(`${base(schemeId)}/levels/${id}`, 'DELETE')

export const createType = (
  schemeId: string,
  input: {
    levelId: string
    name: string
    icon: IssueTypeIconName
    color: string
    position?: number
  },
) => send(`${base(schemeId)}/types`, 'POST', input)

export const updateType = (
  schemeId: string,
  id: string,
  changes: {
    name?: string
    icon?: IssueTypeIconName
    color?: string
    levelId?: string
    position?: number
    isDefault?: boolean
  },
) => send(`${base(schemeId)}/types/${id}`, 'PATCH', changes)

export const deleteType = (schemeId: string, id: string) => send(`${base(schemeId)}/types/${id}`, 'DELETE')
