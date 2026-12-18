// Section rules (I10, I12): a project always has at least one section, positions run 0 to n-1,
// and a section id on an issue or issue_project row belongs to that row's project.
// Every function runs inside the caller's withHierarchyLock transaction.
import { and, asc, eq, sql } from 'drizzle-orm'
import { issue, issueProject, projectSection } from '../db/schema.ts'
import type { Executor } from '../hierarchy/queries.ts'
import { HierarchyRuleError, moveItem, type Tx } from '../hierarchy/rules.ts'

function ruleError(message: string, field?: string): HierarchyRuleError {
  return new HierarchyRuleError(message, { field })
}

type SectionRow = { id: string; position: number }

async function sectionsOf(executor: Executor, projectId: string): Promise<SectionRow[]> {
  return executor
    .select({ id: projectSection.id, position: projectSection.position })
    .from(projectSection)
    .where(eq(projectSection.projectId, projectId))
    .orderBy(asc(projectSection.position))
}

/** The project's first section, where new items go. */
export async function firstSectionId(executor: Executor, projectId: string): Promise<string> {
  const [first] = await executor
    .select({ id: projectSection.id })
    .from(projectSection)
    .where(eq(projectSection.projectId, projectId))
    .orderBy(asc(projectSection.position))
    .limit(1)
  if (!first) throw new Error('A project has no sections')
  return first.id
}

/** I10: the section must belong to the project. `field` names the request field in the error. */
export async function assertSectionInProject(
  executor: Executor,
  sectionId: string,
  projectId: string,
  field: string,
): Promise<void> {
  const [found] = await executor
    .select({ id: projectSection.id })
    .from(projectSection)
    .where(and(eq(projectSection.id, sectionId), eq(projectSection.projectId, projectId)))
  if (!found) throw ruleError('Section not found', field)
}

/** Writes positions 0 to n-1 in the given order, in one statement. */
async function writePositions(executor: Executor, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const values = sql.join(
    ids.map((id, position) => sql`(${id}::uuid, ${position}::int)`),
    sql`, `,
  )
  await executor.execute(sql`
    update project_section
    set position = v.position
    from (values ${values}) as v(id, position)
    where project_section.id = v.id
  `)
}

/** Adds a section at the end and returns its id. */
export async function createSection(tx: Tx, projectId: string, name: string): Promise<string> {
  const existing = await sectionsOf(tx, projectId)
  const [row] = await tx
    .insert(projectSection)
    .values({ projectId, name, position: existing.length })
    .returning({ id: projectSection.id })
  return row.id
}

/** Renames and/or moves a section. A section that isn't in the project is a 404. */
export async function updateSection(
  tx: Tx,
  projectId: string,
  sectionId: string,
  changes: { name?: string; position?: number },
): Promise<void> {
  const sections = await sectionsOf(tx, projectId)
  const from = sections.findIndex((section) => section.id === sectionId)
  if (from === -1) throw new HierarchyRuleError('Not found', { status: 404 })
  if (changes.position !== undefined && changes.position > sections.length - 1) {
    throw ruleError('Position is out of range', 'position')
  }
  if (changes.name !== undefined) {
    await tx.update(projectSection).set({ name: changes.name }).where(eq(projectSection.id, sectionId))
  }
  if (changes.position !== undefined && changes.position !== from) {
    await writePositions(
      tx,
      moveItem(sections, from, changes.position).map((section) => section.id),
    )
  }
}

/**
 * Deletes a section. Its issues (home and extra) go to `moveTo`, keeping their ranks. Their
 * `updated_at` doesn't change.
 */
export async function deleteSection(tx: Tx, projectId: string, sectionId: string, moveTo: string): Promise<void> {
  const sections = await sectionsOf(tx, projectId)
  if (!sections.some((section) => section.id === sectionId)) throw new HierarchyRuleError('Not found', { status: 404 })
  if (sections.length === 1) throw ruleError('A project needs at least one section.')
  if (moveTo === sectionId || !sections.some((section) => section.id === moveTo)) {
    throw ruleError('Choose another section of this project', 'moveTo')
  }

  // Lock the affected issues in id order, like the bulk edit, so the two can't deadlock.
  await tx
    .select({ id: issue.id })
    .from(issue)
    .where(eq(issue.sectionId, sectionId))
    .orderBy(asc(issue.id))
    .for('update')
  await tx
    .update(issue)
    .set({ sectionId: moveTo, updatedAt: sql`${issue.updatedAt}` })
    .where(eq(issue.sectionId, sectionId))
  await tx.update(issueProject).set({ sectionId: moveTo }).where(eq(issueProject.sectionId, sectionId))

  await tx.delete(projectSection).where(eq(projectSection.id, sectionId))
  await writePositions(
    tx,
    sections.filter((section) => section.id !== sectionId).map((section) => section.id),
  )
}
