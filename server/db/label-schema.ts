import { index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { issue } from './issue-schema.ts'

// Labels are shared by all issues and never deleted. `nameKey` is the lower-cased name, so
// matching is case-insensitive without an expression index.
export const label = pgTable(
  'label',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // The canonical spelling (the first one used).
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('label_name_key_unique_idx').on(table.nameKey)],
)

export const issueLabel = pgTable(
  'issue_label',
  {
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issue.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id')
      .notNull()
      .references(() => label.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.issueId, table.labelId] }),
    index('issue_label_label_id_idx').on(table.labelId),
  ],
)
