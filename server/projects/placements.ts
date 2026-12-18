// Which projects an issue is in and which section it has in each (I9 to I11). Only issues without
// a parent can be in other projects: their sub-items come along. All of these run inside the
// caller's withHierarchyLock transaction and throw HierarchyRuleError for refusals.
import { and, eq } from 'drizzle-orm'
import { issueKey } from '../../shared/issue.ts'
import { issue, issueProject, project } from '../db/schema.ts'
import { getAncestors, type Executor } from '../hierarchy/queries.ts'
import { HierarchyRuleError, rankForNewIssue, type Tx } from '../hierarchy/rules.ts'
import { archivedMessage, assertIssuesWritable, assertProjectActive } from './rules.ts'
import { assertSectionInProject, firstSectionId } from './sections.ts'

function ruleError(message: string, field?: string): HierarchyRuleError {
  return new HierarchyRuleError(message, { field })
}

const notFound = () => new HierarchyRuleError('Not found', { status: 404 })

type Subject = {
  id: string
  number: number
  parentId: string | null
  projectId: string
  projectKey: string
  projectName: string
}

async function loadSubject(executor: Executor, id: string): Promise<Subject> {
  const [row] = await executor
    .select({
      id: issue.id,
      number: issue.number,
      parentId: issue.parentId,
      projectId: issue.projectId,
      projectKey: project.key,
      projectName: project.name,
    })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .where(eq(issue.id, id))
  if (!row) throw notFound()
  return row
}

/** The key of the root item an issue with a parent sits under. */
async function rootKey(executor: Executor, subject: Subject): Promise<string> {
  const [root] = await getAncestors(executor, subject.id)
  return root ? issueKey(subject.projectKey, root.number) : 'its parent'
}

const keyOf = (subject: Subject) => issueKey(subject.projectKey, subject.number)

async function findPlacement(executor: Executor, issueId: string, projectId: string) {
  const [row] = await executor
    .select({ issueId: issueProject.issueId })
    .from(issueProject)
    .where(and(eq(issueProject.issueId, issueId), eq(issueProject.projectId, projectId)))
  return row
}

/** Adds an issue without a parent to another project: last in that project's first section. */
export async function addToProject(tx: Tx, id: string, projectId: string): Promise<void> {
  const subject = await loadSubject(tx, id)
  await assertIssuesWritable(tx, [id])
  await assertProjectActive(tx, projectId, 'projectId')
  const [target] = await tx.select({ name: project.name }).from(project).where(eq(project.id, projectId))

  if (subject.projectId === projectId || (await findPlacement(tx, id, projectId))) {
    throw ruleError(`${keyOf(subject)} is already in ${target.name}.`, 'projectId')
  }
  if (subject.parentId !== null) {
    const root = await rootKey(tx, subject)
    throw ruleError(
      `${keyOf(subject)} is under ${root}, so it's in the same projects as ${root}. Add ${root} instead.`,
      'projectId',
    )
  }
  await tx.insert(issueProject).values({
    issueId: id,
    projectId,
    sectionId: await firstSectionId(tx, projectId),
    rank: await rankForNewIssue(tx),
  })
}

/** Removes an issue from one of its other projects. Not being in it is fine. Its home project can't be removed. */
export async function removeFromProject(tx: Tx, id: string, projectId: string): Promise<void> {
  const subject = await loadSubject(tx, id)
  const [target] = await tx
    .select({ name: project.name, archivedAt: project.archivedAt })
    .from(project)
    .where(eq(project.id, projectId))
  if (!target) throw notFound()
  if (target.archivedAt) throw ruleError(archivedMessage(target.name), 'projectId')
  if (subject.projectId === projectId) {
    throw ruleError(
      `${keyOf(subject)} lives in ${subject.projectName}, so it can't be removed from it. Move it to another project instead.`,
      'projectId',
    )
  }
  await tx.delete(issueProject).where(and(eq(issueProject.issueId, id), eq(issueProject.projectId, projectId)))
}

/** Changes an issue's section in one project (its home project or one of its other projects). */
export async function setSection(tx: Tx, id: string, projectId: string, sectionId: string): Promise<void> {
  const subject = await loadSubject(tx, id)
  if (subject.parentId !== null) {
    const root = await rootKey(tx, subject)
    throw ruleError(`${keyOf(subject)} is under ${root}, so it's always in the same section as ${root}.`, 'sectionId')
  }
  const home = subject.projectId === projectId
  if (!home && !(await findPlacement(tx, id, projectId))) throw notFound()
  const [target] = await tx
    .select({ name: project.name, archivedAt: project.archivedAt })
    .from(project)
    .where(eq(project.id, projectId))
  if (!target) throw notFound()
  if (target.archivedAt) throw ruleError(archivedMessage(target.name))
  await assertSectionInProject(tx, sectionId, projectId, 'sectionId')

  if (home) await tx.update(issue).set({ sectionId, updatedAt: new Date() }).where(eq(issue.id, id))
  else {
    await tx
      .update(issueProject)
      .set({ sectionId })
      .where(and(eq(issueProject.issueId, id), eq(issueProject.projectId, projectId)))
  }
}
