import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import { ISSUE_PRIORITIES } from '../../shared/issue.ts'
import { DESCRIPTION_FORMATS } from '../../shared/richText.ts'
import { user } from './auth-schema.ts'
import { issueType } from './hierarchy-schema.ts'
import { project, projectSection } from './project-schema.ts'
import { workflowStatus } from './workflow-schema.ts'

export const issueStatus = pgEnum('issue_status', ['todo', 'in_progress', 'done'])
export const issuePriority = pgEnum('issue_priority', ISSUE_PRIORITIES)
export const descriptionFormat = pgEnum('description_format', DESCRIPTION_FORMATS)

export const issue = pgTable(
  'issue',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // The project this issue belongs to. A child is always in its parent's project.
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'restrict' }),
    // Number inside the project, shown as <PROJECT KEY>-<number>. Handed out from project.next_number.
    number: integer('number').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    // How `description` is stored: plain text, or HTML sanitized on the server.
    descriptionFormat: descriptionFormat('description_format').notNull().default('text'),
    // FROZEN: the status before workflows existed. Nothing reads or writes it any more (see status_id).
    legacyStatus: issueStatus('status').notNull().default('todo'),
    // The issue's status. It belongs to the workflow of the home project (I20).
    statusId: uuid('status_id').notNull().references(() => workflowStatus.id, { onDelete: 'restrict' }),
    // Set exactly when the status's category is done (I22).
    completedAt: timestamp('completed_at', { withTimezone: true }),
    // The issue's level is its type's level.
    typeId: uuid('type_id').notNull().references(() => issueType.id, { onDelete: 'restrict' }),
    // The parent fits the scheme's mode (one level up when strict). Null for top-level or unparented issues.
    parentId: uuid('parent_id').references((): AnyPgColumn => issue.id, { onDelete: 'restrict' }),
    // Number of ancestors (0 = no parent) and their ids, root first, without the issue itself (I19).
    // The defaults are right only for an issue without a parent: any write that gives an issue a
    // parent must also write its path and depth.
    depth: integer('depth').notNull().default(0),
    path: uuid('path').array().notNull().default(sql`'{}'::uuid[]`),
    // The issue's section in its home project. Set exactly when parent_id is null (a child follows its root item).
    sectionId: uuid('section_id').references(() => projectSection.id, { onDelete: 'restrict' }),
    assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' }),
    // Set to the creator on create. Null only if that user is later deleted.
    reporterId: text('reporter_id').references(() => user.id, { onDelete: 'set null' }),
    priority: issuePriority('priority').notNull().default('medium'),
    // Date only (YYYY-MM-DD), no time zone.
    startDate: date('start_date', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    estimate: integer('estimate'),
    // Fractional order key (shared/rank.ts). Always compare with COLLATE "C".
    rank: text('rank').notNull(),
    // Kept (as null) if the creating user is later deleted.
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    // timestamptz so database time and JavaScript dates agree regardless of time zone.
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex('issue_project_number_unique_idx').on(table.projectId, table.number),
    index('issue_status_idx').on(table.legacyStatus),
    index('issue_status_id_idx').on(table.statusId),
    index('issue_parent_id_idx').on(table.parentId),
    index('issue_type_id_idx').on(table.typeId),
    uniqueIndex('issue_rank_unique_idx').on(table.rank),
    index('issue_assignee_id_idx').on(table.assigneeId),
    index('issue_section_id_idx').on(table.sectionId),
    index('issue_path_idx').using('gin', table.path),
    check('issue_dates_order_chk', sql`${table.startDate} IS NULL OR ${table.dueDate} IS NULL OR ${table.dueDate} >= ${table.startDate}`),
    check('issue_estimate_range_chk', sql`${table.estimate} IS NULL OR (${table.estimate} >= 0 AND ${table.estimate} <= 9999)`),
    check('issue_path_depth_chk', sql`cardinality(${table.path}) = ${table.depth}`),
    check('issue_path_parent_chk', sql`${table.parentId} IS NOT DISTINCT FROM ${table.path}[${table.depth}]`),
    check('issue_section_root_chk', sql`(${table.parentId} IS NULL) = (${table.sectionId} IS NOT NULL)`),
  ],
)

// Former keys of moved issues: the project they were in and their number there. Stores the
// project id, not the key text, so the old key survives later key changes of that project.
export const issueKeyAlias = pgTable(
  'issue_key_alias',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.number] }), index('issue_key_alias_issue_id_idx').on(table.issueId)],
)

// An issue without a parent can also be listed in other projects, with its own section and order
// there. Its home project is issue.project_id and never has a row here. `rank` is unique across
// this table and issue.rank together (enforced by the server under the hierarchy lock).
export const issueProject = pgTable(
  'issue_project',
  {
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => projectSection.id, { onDelete: 'restrict' }),
    // Fractional order key (shared/rank.ts), the issue's place in this project's list.
    rank: text('rank').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.issueId, table.projectId] }),
    index('issue_project_project_id_idx').on(table.projectId),
    index('issue_project_section_id_idx').on(table.sectionId),
    uniqueIndex('issue_project_rank_unique_idx').on(table.rank),
  ],
)
