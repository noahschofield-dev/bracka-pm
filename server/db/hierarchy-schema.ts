import { boolean, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core'

// The issue hierarchy is global (one shared workspace). Names are unique and exactly one
// issue type is the default; the server enforces both under an advisory lock
// (see server/hierarchy/rules.ts), so there are no expression or partial indexes here.

export const hierarchyLevel = pgTable('hierarchy_level', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  // 0 is the top level. Positions are contiguous.
  position: integer('position').notNull(),
})

export const issueType = pgTable(
  'issue_type',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    levelId: uuid('level_id')
      .notNull()
      .references(() => hierarchyLevel.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // One of ISSUE_TYPE_ICONS in shared/hierarchy.ts.
    icon: text('icon').notNull(),
    // Lowercase #rrggbb.
    color: text('color').notNull(),
    // Position within its level.
    position: integer('position').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (table) => [index('issue_type_level_id_idx').on(table.levelId)],
)
