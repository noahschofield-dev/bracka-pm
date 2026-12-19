import { sql } from 'drizzle-orm'
import { boolean, check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { HIERARCHY_MODES } from '../../shared/hierarchy.ts'

// Levels and issue types belong to a hierarchy scheme, and each project uses one scheme. Within a
// scheme, names are unique and exactly one issue type is the default; exactly one scheme is the
// default scheme. The server enforces all of these under an advisory lock
// (see server/hierarchy/rules.ts), so there are no expression or partial indexes here.

export const hierarchyMode = pgEnum('hierarchy_mode', HIERARCHY_MODES)

export const hierarchyScheme = pgTable(
  'hierarchy_scheme',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // mode says how parents are checked. max_depth and depth_labels are only for free mode (null and [] otherwise).
    mode: hierarchyMode('mode').notNull().default('strict'),
    maxDepth: integer('max_depth'),
    depthLabels: jsonb('depth_labels').$type<string[]>().notNull().default([]),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('hierarchy_scheme_max_depth_chk', sql`${table.maxDepth} is null or (${table.maxDepth} between 1 and 50)`),
  ],
)

export const hierarchyLevel = pgTable(
  'hierarchy_level',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schemeId: uuid('scheme_id')
      .notNull()
      .references(() => hierarchyScheme.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // 0 is the top level. Positions are contiguous.
    position: integer('position').notNull(),
  },
  (table) => [index('hierarchy_level_scheme_id_idx').on(table.schemeId)],
)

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
