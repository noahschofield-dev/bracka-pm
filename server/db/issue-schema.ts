import {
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
import { ISSUE_STATUSES } from '../../shared/issue.ts'
import { user } from './auth-schema.ts'
import { issueType } from './hierarchy-schema.ts'

export const issueStatus = pgEnum('issue_status', ISSUE_STATUSES)

export const issue = pgTable(
  'issue',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Sequence number shown to people as BRK-<number>.
    number: integer('number').generatedAlwaysAsIdentity().notNull().unique(),
    title: text('title').notNull(),
    description: text('description'),
    status: issueStatus('status').notNull().default('todo'),
    // The issue's level is its type's level.
    typeId: uuid('type_id').notNull().references(() => issueType.id, { onDelete: 'restrict' }),
    // The parent sits on the level directly above. Null for top-level or unparented issues.
    parentId: uuid('parent_id').references((): AnyPgColumn => issue.id, { onDelete: 'restrict' }),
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
  ],
)
