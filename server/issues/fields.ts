// Small helpers for the issue fields added in phase 2: users, dates and labels.
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { LABELS_PER_ISSUE_MAX, issueKey } from '../../shared/issue.ts'
import { db } from '../db/index.ts'
import { issue, issueLabel, label, project, user } from '../db/schema.ts'
import { HierarchyRuleError } from '../hierarchy/rules.ts'
import type { Executor, IssueScope } from '../hierarchy/queries.ts'

/** A 400 about one field, with a message that is safe to show to people. */
export class IssueFieldError extends HierarchyRuleError {
  constructor(message: string, field: string) {
    super(message, { field })
    this.name = 'IssueFieldError'
  }
}

export async function assertUserExists(
  executor: Executor,
  id: string,
  field: 'assigneeId' | 'reporterId',
): Promise<void> {
  const [found] = await executor.select({ id: user.id }).from(user).where(eq(user.id, id))
  if (!found) throw new IssueFieldError('User not found', field)
}

export const DATE_ORDER_MESSAGE = "Due date can't be before the start date."

export function assertDateOrder(
  startDate: string | null,
  dueDate: string | null,
  field: 'startDate' | 'dueDate',
): void {
  if (startDate !== null && dueDate !== null && dueDate < startDate) {
    throw new IssueFieldError(DATE_ORDER_MESSAGE, field)
  }
}

/** Trims, collapses whitespace, drops empties and dedupes case-insensitively (first spelling wins). */
export function normalizeLabels(names: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ')
    if (name === '') continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}

const labelOrder = [sql`lower(${label.name})`, asc(label.name)] as const

/**
 * Makes sure every named label exists and returns the ids of all of them. Missing labels are
 * inserted in sorted order so concurrent writers take their row locks in the same order.
 */
export async function ensureLabels(executor: Executor, names: string[]): Promise<string[]> {
  const normalized = normalizeLabels(names)
  if (normalized.length === 0) return []
  const keys = normalized.map((n) => n.toLowerCase())
  await executor
    .insert(label)
    .values(
      [...normalized]
        .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1))
        .map((name) => ({ name, nameKey: name.toLowerCase() })),
    )
    .onConflictDoNothing({ target: label.nameKey })
  const rows = await executor.select({ id: label.id }).from(label).where(inArray(label.nameKey, keys))
  return rows.map((r) => r.id)
}

/** Replaces an issue's labels. Run inside the caller's transaction. */
export async function setIssueLabels(executor: Executor, issueId: string, names: string[]): Promise<void> {
  await executor.delete(issueLabel).where(eq(issueLabel.issueId, issueId))
  const labelIds = await ensureLabels(executor, names)
  if (labelIds.length === 0) return
  await executor.insert(issueLabel).values(labelIds.map((labelId) => ({ issueId, labelId })))
}

/** Adds labels to every given issue in one insert. Pairs that already exist are left alone. */
export async function addLabelsToIssues(executor: Executor, issueIds: string[], names: string[]): Promise<void> {
  if (issueIds.length === 0) return
  const labelIds = await ensureLabels(executor, names)
  if (labelIds.length === 0) return
  await executor
    .insert(issueLabel)
    .values(issueIds.flatMap((issueId) => labelIds.map((labelId) => ({ issueId, labelId }))))
    .onConflictDoNothing()
}

/** Removes labels (matched case-insensitively) from every given issue in one delete. */
export async function removeLabelsFromIssues(executor: Executor, issueIds: string[], names: string[]): Promise<void> {
  const keys = normalizeLabels(names).map((n) => n.toLowerCase())
  if (issueIds.length === 0 || keys.length === 0) return
  await executor
    .delete(issueLabel)
    .where(
      and(
        inArray(issueLabel.issueId, issueIds),
        inArray(issueLabel.labelId, executor.select({ id: label.id }).from(label).where(inArray(label.nameKey, keys))),
      ),
    )
}

/** The issues (among `issueIds`) that have more than LABELS_PER_ISSUE_MAX labels, ordered by project key, then number. */
export async function issuesOverLabelLimit(
  executor: Executor,
  issueIds: string[],
): Promise<{ id: string; key: string }[]> {
  if (issueIds.length === 0) return []
  const rows = await executor
    .select({ id: issue.id, projectKey: project.key, number: issue.number })
    .from(issueLabel)
    .innerJoin(issue, eq(issue.id, issueLabel.issueId))
    .innerJoin(project, eq(project.id, issue.projectId))
    .where(inArray(issueLabel.issueId, issueIds))
    .groupBy(issue.id, project.key, issue.number)
    .having(sql`count(*) > ${LABELS_PER_ISSUE_MAX}`)
    .orderBy(asc(project.key), asc(issue.number))
  return rows.map((row) => ({ id: row.id, key: issueKey(row.projectKey, row.number) }))
}

/** Label names per issue, sorted case-insensitively. Issues without labels are absent. */
export async function getLabelsByIssue(executor: Executor, scope: IssueScope): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>()
  if (Array.isArray(scope) && scope.length === 0) return map
  const query = executor
    .select({ issueId: issueLabel.issueId, name: label.name })
    .from(issueLabel)
    .innerJoin(label, eq(label.id, issueLabel.labelId))
  const rows = await (Array.isArray(scope)
    ? query.where(inArray(issueLabel.issueId, scope))
    : query.innerJoin(issue, eq(issue.id, issueLabel.issueId)).where(eq(issue.projectId, scope.projectId))
  ).orderBy(...labelOrder)
  for (const row of rows) {
    const list = map.get(row.issueId)
    if (list) list.push(row.name)
    else map.set(row.issueId, [row.name])
  }
  return map
}

export async function listLabelNames(executor: Executor = db): Promise<string[]> {
  const rows = await executor.select({ name: label.name }).from(label).orderBy(...labelOrder)
  return rows.map((r) => r.name)
}
