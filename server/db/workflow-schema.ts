import { boolean, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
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
  // When true, an item may only change status along the workflow_transition rows (see server/workflows/transitions.ts).
  enforceTransitions: boolean('enforce_transitions').notNull().default(false),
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

// One allowed move between two statuses of the same workflow (I23: same workflow, never the same
// status twice, no duplicates). The server checks the same-workflow rule under the hierarchy lock.
// The list is kept while the workflow's rule is off. Deleting a status removes its moves.
export const workflowTransition = pgTable(
  'workflow_transition',
  {
    fromStatusId: uuid('from_status_id')
      .notNull()
      .references(() => workflowStatus.id, { onDelete: 'cascade' }),
    toStatusId: uuid('to_status_id')
      .notNull()
      .references(() => workflowStatus.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.fromStatusId, table.toStatusId] }), index('workflow_transition_to_status_id_idx').on(table.toStatusId)],
)
