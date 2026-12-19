import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { user } from './auth-schema.ts'
import { hierarchyScheme } from './hierarchy-schema.ts'
import { workflow } from './workflow-schema.ts'

// Every issue belongs to one project. The project key (BRK) and its own issue counter
// (`next_number`) build the keys people see: BRK-12. Writes run under the hierarchy advisory
// lock (see server/hierarchy/rules.ts); the unique indexes are a safety net.

export const project = pgTable(
  'project',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // Upper case, see PROJECT_KEY_PATTERN in shared/project.ts.
    key: text('key').notNull(),
    description: text('description'),
    // The hierarchy scheme whose levels and types the project's issues use.
    schemeId: uuid('scheme_id')
      .notNull()
      .references(() => hierarchyScheme.id, { onDelete: 'restrict' }),
    // The workflow whose statuses the project's issues use.
    workflowId: uuid('workflow_id').notNull().references(() => workflow.id, { onDelete: 'restrict' }),
    // One of ISSUE_TYPE_ICONS in shared/hierarchy.ts.
    icon: text('icon').notNull(),
    // Lowercase #rrggbb.
    color: text('color').notNull(),
    // The number the next issue in this project gets. Only ever goes up, so numbers are never reused.
    nextNumber: integer('next_number').notNull().default(1),
    // Set while the project is archived (read-only).
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    // No $onUpdate: creating an issue updates this row, and that isn't an edit of the project.
    // Routes set updatedAt explicitly.
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('project_key_unique_idx').on(table.key),
    index('project_scheme_id_idx').on(table.schemeId),
    index('project_workflow_id_idx').on(table.workflowId),
  ],
)

// Retired project keys. They keep resolving to their project, and no other project can take them.
export const projectKeyAlias = pgTable(
  'project_key_alias',
  {
    key: text('key').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('project_key_alias_project_id_idx').on(table.projectId)],
)

// The ordered sections of a project. A project always has at least one. Every issue without a
// parent sits in one section of its home project (issue.section_id) and, when it is also in other
// projects, in one section of each (issue_project.section_id). Position runs 0 to n-1.
export const projectSection = pgTable(
  'project_section',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('project_section_project_id_idx').on(table.projectId)],
)
