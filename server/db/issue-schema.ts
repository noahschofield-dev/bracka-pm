import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import { ISSUE_PRIORITIES, ISSUE_STATUSES } from '../../shared/issue.ts'
import { DESCRIPTION_FORMATS } from '../../shared/richText.ts'
import { user } from './auth-schema.ts'
import { issueType } from './hierarchy-schema.ts'

export const issueStatus = pgEnum('issue_status', ISSUE_STATUSES)
export const issuePriority = pgEnum('issue_priority', ISSUE_PRIORITIES)
export const descriptionFormat = pgEnum('description_format', DESCRIPTION_FORMATS)

export const issue = pgTable(
  'issue',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Sequence number shown to people as BRK-<number>.
    number: integer('number').generatedAlwaysAsIdentity().notNull().unique(),
    title: text('title').notNull(),
    description: text('description'),
    // How `description` is stored: plain text, or HTML sanitized on the server.
    descriptionFormat: descriptionFormat('description_format').notNull().default('text'),
    status: issueStatus('status').notNull().default('todo'),
    // The issue's level is its type's level.
    typeId: uuid('type_id').notNull().references(() => issueType.id, { onDelete: 'restrict' }),
    // The parent sits on the level directly above. Null for top-level or unparented issues.
    parentId: uuid('parent_id').references((): AnyPgColumn => issue.id, { onDelete: 'restrict' }),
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
    index('issue_status_idx').on(table.status),
    index('issue_parent_id_idx').on(table.parentId),
    index('issue_type_id_idx').on(table.typeId),
    uniqueIndex('issue_rank_unique_idx').on(table.rank),
    index('issue_assignee_id_idx').on(table.assigneeId),
    check('issue_dates_order_chk', sql`${table.startDate} IS NULL OR ${table.dueDate} IS NULL OR ${table.dueDate} >= ${table.startDate}`),
    check('issue_estimate_range_chk', sql`${table.estimate} IS NULL OR (${table.estimate} >= 0 AND ${table.estimate} <= 9999)`),
  ],
)
