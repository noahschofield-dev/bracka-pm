import type { StatusCategory, StatusTransition, Workflow } from '../../../shared/workflow.ts'
import { apiRequest } from '../../lib/api'

type WorkflowResponse = { workflow: Workflow }

const send = async (url: string, method: string, payload?: unknown): Promise<Workflow> =>
  (
    await apiRequest<WorkflowResponse>(url, {
      method,
      body: payload === undefined ? undefined : JSON.stringify(payload),
    })
  ).workflow

const base = (workflowId: string) => `/api/workflows/${workflowId}`

/** Every workflow with its statuses: the default first, then by name. */
export async function listWorkflows(): Promise<Workflow[]> {
  return (await apiRequest<{ workflows: Workflow[] }>('/api/workflows')).workflows
}

export async function getWorkflow(id: string): Promise<Workflow> {
  return (await apiRequest<WorkflowResponse>(base(id))).workflow
}

/** Creates a workflow: the starter statuses, or a copy of `copyFromId`. */
export const createWorkflow = (input: { name: string; copyFromId?: string }) => send('/api/workflows', 'POST', input)

export const renameWorkflow = (id: string, name: string) => send(base(id), 'PATCH', { name })

export async function deleteWorkflow(id: string): Promise<void> {
  await apiRequest<{ ok: true }>(base(id), { method: 'DELETE' })
}

export const createStatus = (
  workflowId: string,
  input: { name: string; category: StatusCategory; color: string; position?: number },
) => send(`${base(workflowId)}/statuses`, 'POST', input)

export const updateStatus = (
  workflowId: string,
  statusId: string,
  changes: { name?: string; category?: StatusCategory; color?: string; position?: number },
) => send(`${base(workflowId)}/statuses/${statusId}`, 'PATCH', changes)

/** A status in use needs `replaceWith`: all its items move to that status of the same workflow. */
export const deleteStatus = (workflowId: string, statusId: string, replaceWith?: string) =>
  send(
    `${base(workflowId)}/statuses/${statusId}${replaceWith ? `?replaceWith=${encodeURIComponent(replaceWith)}` : ''}`,
    'DELETE',
  )

/** Replaces the whole list of allowed moves and turns the rule on or off. */
export const setTransitions = (workflowId: string, input: { enforce: boolean; transitions: StatusTransition[] }) =>
  send(`${base(workflowId)}/transitions`, 'PUT', input)
