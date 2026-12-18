import { index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { ISSUE_STATUSES } from '../../shared/issue.ts'
import { user } from './auth-schema.ts'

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
    // Kept (as null) if the creating user is later deleted.
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    // timestamptz so database time and JavaScript dates agree regardless of time zone.
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('issue_status_idx').on(table.status)],
)
