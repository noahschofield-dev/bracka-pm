import type { Hierarchy, IssueTypeIconName } from '../../../shared/hierarchy.ts'
import { apiRequest } from '../../lib/api'

type HierarchyResponse = { hierarchy: Hierarchy }

const send = async (url: string, method: string, payload?: unknown): Promise<Hierarchy> =>
  (
    await apiRequest<HierarchyResponse>(url, {
      method,
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
  ).hierarchy

export async function getHierarchy(): Promise<Hierarchy> {
  return (await apiRequest<HierarchyResponse>('/api/hierarchy')).hierarchy
}

export const createLevel = (input: { name: string; position: number }) => send('/api/hierarchy/levels', 'POST', input)

export const updateLevel = (id: string, changes: { name?: string; position?: number }) =>
  send(`/api/hierarchy/levels/${id}`, 'PATCH', changes)

export const deleteLevel = (id: string) => send(`/api/hierarchy/levels/${id}`, 'DELETE')

export const createType = (input: {
  levelId: string
  name: string
  icon: IssueTypeIconName
  color: string
  position?: number
}) => send('/api/hierarchy/types', 'POST', input)

export const updateType = (
  id: string,
  changes: {
    name?: string
    icon?: IssueTypeIconName
    color?: string
    levelId?: string
    position?: number
    isDefault?: boolean
  },
) => send(`/api/hierarchy/types/${id}`, 'PATCH', changes)

export const deleteType = (id: string) => send(`/api/hierarchy/types/${id}`, 'DELETE')
