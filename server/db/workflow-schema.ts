import { boolean, index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { STATUS_CATEGORIES } from '../../shared/workflow.ts'

// A workflow owns an ordered list of statuses, and each project uses one workflow. The server
// keeps these rules under the hierarchy advisory lock (see server/workflows/workflows.ts), so
// there are no expression or partial indexes here: exactly one workflow is the default, every
// workflow has at least one To do and one Done status, names are unique (case-insensitive,
// per workflow for statuses) and positions run 0 to n-1.

export const statusCategory = pgEnum('status_category', STATUS_CATEGORIES)

export const workflow = pgTable('workflow', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const workflowStatus = pgTable(
  'workflow_status',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflow.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    category: statusCategory('category').notNull(),
    // Lowercase #rrggbb.
    color: text('color').notNull(),
    // 0 is first. Positions are contiguous.
    position: integer('position').notNull(),
  },
  (table) => [index('workflow_status_workflow_id_idx').on(table.workflowId)],
)
