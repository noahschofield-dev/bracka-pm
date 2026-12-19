// Issue hierarchy types, constants and pure helpers shared by the API (server/) and the
// frontend (src/). Keep this file free of runtime dependencies.

export const ISSUE_TYPE_ICONS = [
  'lightning',
  'bookmark-simple',
  'check-square',
  'bug',
  'tree-structure',
  'list-checks',
  'flag',
  'rocket',
  'star',
  'target',
  'puzzle-piece',
  'lightbulb',
  'wrench',
  'stack',
  'folder',
  'file-text',
  'users',
  'shield',
  'chart-bar',
  'diamond',
  'cube',
  'circle',
] as const
export type IssueTypeIconName = (typeof ISSUE_TYPE_ICONS)[number]

export const ISSUE_TYPE_ICON_LABELS: Record<IssueTypeIconName, string> = {
  lightning: 'Lightning',
  'bookmark-simple': 'Bookmark',
  'check-square': 'Check square',
  bug: 'Bug',
  'tree-structure': 'Tree structure',
  'list-checks': 'Checklist',
  flag: 'Flag',
  rocket: 'Rocket',
  star: 'Star',
  target: 'Target',
  'puzzle-piece': 'Puzzle piece',
  lightbulb: 'Light bulb',
  wrench: 'Wrench',
  stack: 'Stack',
  folder: 'Folder',
  'file-text': 'Document',
  users: 'People',
  shield: 'Shield',
  'chart-bar': 'Bar chart',
  diamond: 'Diamond',
  cube: 'Cube',
  circle: 'Circle',
}

/** The colors the UI offers for issue types (the server accepts any #rrggbb value). */
export const ISSUE_TYPE_COLORS: readonly { name: string; value: string }[] = [
  { name: 'Purple', value: '#7c3aed' },
  { name: 'Indigo', value: '#4f46e5' },
  { name: 'Blue', value: '#2563eb' },
  { name: 'Sky', value: '#0284c7' },
  { name: 'Teal', value: '#0d9488' },
  { name: 'Green', value: '#16a34a' },
  { name: 'Amber', value: '#d97706' },
  { name: 'Orange', value: '#ea580c' },
  { name: 'Red', value: '#dc2626' },
  { name: 'Pink', value: '#db2777' },
  { name: 'Slate', value: '#475569' },
]

export const HIERARCHY_NAME_MAX = 50

export const HIERARCHY_MODES = ['strict', 'flexible', 'free'] as const
export type HierarchyMode = (typeof HIERARCHY_MODES)[number]
export const HIERARCHY_MODE_LABELS: Record<HierarchyMode, string> = {
  strict: 'Strict',
  flexible: 'Flexible',
  free: 'Free',
}
/** The largest max depth (levels of items) a free scheme can have, and the most depth labels. */
export const MAX_DEPTH_LIMIT = 50
export const CONFLICT_LIST_LIMIT = 50

export interface IssueType {
  id: string
  levelId: string
  name: string
  icon: IssueTypeIconName
  color: string
  /** Position within its level, 0-based. */
  position: number
  isDefault: boolean
  /** How many issues currently use this type. */
  issueCount: number
}

export interface HierarchyLevel {
  id: string
  name: string
  /** 0 is the top level. */
  position: number
  /** Sorted by position. */
  types: IssueType[]
}

/** How a scheme checks parents, its optional max depth and its depth labels (the last two are free mode only). */
export interface HierarchySettings {
  mode: HierarchyMode
  /** Levels of items (not the project or section). Null means no limit. */
  maxDepth: number | null
  depthLabels: string[]
}

export interface Hierarchy {
  /** Sorted by position, top level first. */
  levels: HierarchyLevel[]
  /** A missing mode means strict. */
  mode?: HierarchyMode
  maxDepth?: number | null
  depthLabels?: string[]
}

/** A hierarchy with its settings, as the server returns it. */
export type RuledHierarchy = Hierarchy & HierarchySettings

/** The changes `PATCH /api/hierarchy-schemes/:id` accepts. */
export interface SchemeUpdate {
  name?: string
  mode?: HierarchyMode
  maxDepth?: number | null
  depthLabels?: string[]
}

/** A named hierarchy: the levels and types that a project's issues use. `projectCount` includes archived projects. */
export interface HierarchyScheme extends Hierarchy {
  mode: HierarchyMode
  maxDepth: number | null
  depthLabels: string[]
  id: string
  name: string
  isDefault: boolean
  projectCount: number
}

/** A type in use by some issues, with how many. */
export interface TypeUsage {
  typeId: string
  name: string
  count: number
}

/** Type in use -> type in the target scheme. */
export type TypeMap = Record<string, string>

export interface IssueRef {
  id: string
  /** Display key such as BRK-12. Conflicts can span projects. */
  key: string
  number: number
  title: string
}

export interface HierarchyConflicts {
  /** The true total, which can be larger than `issues.length`. */
  count: number
  /** At most CONFLICT_LIST_LIMIT issues, ordered by number. */
  issues: IssueRef[]
}

/** How many parent links exist between issues of two types. */
export interface TypeLink {
  childTypeId: string
  parentTypeId: string
  count: number
}

/** type id -> index of the level that holds it. */
export function levelIndexByType(h: Hierarchy): Map<string, number> {
  const map = new Map<string, number>()
  h.levels.forEach((level, index) => {
    for (const type of level.types) map.set(type.id, index)
  })
  return map
}

export function findType(h: Hierarchy, typeId: string): { type: IssueType; levelIndex: number } | null {
  for (let levelIndex = 0; levelIndex < h.levels.length; levelIndex++) {
    const type = h.levels[levelIndex].types.find((t) => t.id === typeId)
    if (type) return { type, levelIndex }
  }
  return null
}

/** True when a parent on `parentLevelIndex` may hold a child on `childLevelIndex`. */
export function isParentLevel(childLevelIndex: number, parentLevelIndex: number): boolean {
  return parentLevelIndex === childLevelIndex - 1
}

export function modeOf(h: Hierarchy): HierarchyMode {
  return h.mode ?? 'strict'
}

/** The max depth, which only a free scheme has. */
export function maxDepthOf(h: Hierarchy): number | null {
  return modeOf(h) === 'free' ? (h.maxDepth ?? null) : null
}

/** True when a parent on `parentLevelIndex` may hold a child on `childLevelIndex` in the given mode. */
export function parentLevelAllowed(mode: HierarchyMode, childLevelIndex: number, parentLevelIndex: number): boolean {
  if (mode === 'free') return true
  if (mode === 'flexible') return parentLevelIndex < childLevelIndex
  return isParentLevel(childLevelIndex, parentLevelIndex)
}

/** The links that would no longer fit the mode under the given type -> level map. Nothing is broken in free mode. */
export function brokenLinks(links: TypeLink[], levelIndex: Map<string, number>, mode: HierarchyMode = 'strict'): TypeLink[] {
  if (mode === 'free') return []
  return links.filter((link) => {
    const child = levelIndex.get(link.childTypeId)
    const parent = levelIndex.get(link.parentTypeId)
    return child === undefined || parent === undefined || !parentLevelAllowed(mode, child, parent)
  })
}

/** The types an issue of `typeId` could have as children (the level below its level). */
export function typesOnLevelBelow(h: Hierarchy, typeId: string): IssueType[] {
  const found = findType(h, typeId)
  if (!found) return []
  return h.levels[found.levelIndex + 1]?.types ?? []
}

/** The types an issue of `typeId` could have as a parent (the level above). Empty for top-level. */
export function typesOnLevelAbove(h: Hierarchy, typeId: string): IssueType[] {
  const found = findType(h, typeId)
  if (!found || found.levelIndex === 0) return []
  return h.levels[found.levelIndex - 1]?.types ?? []
}

export function defaultType(h: Hierarchy): IssueType | null {
  for (const level of h.levels) {
    const type = level.types.find((t) => t.isDefault)
    if (type) return type
  }
  return null
}

/** The types an issue of `typeId` could have as children, in level and then type order. Empty for an unknown type. */
export function childTypes(h: Hierarchy, typeId: string): IssueType[] {
  const found = findType(h, typeId)
  if (!found) return []
  const mode = modeOf(h)
  if (mode === 'strict') return typesOnLevelBelow(h, typeId)
  const levels = mode === 'free' ? h.levels : h.levels.slice(found.levelIndex + 1)
  return levels.flatMap((level) => level.types)
}

/** The types an issue of `typeId` could have as a parent, in level and then type order. Empty for an unknown type. */
export function parentTypes(h: Hierarchy, typeId: string): IssueType[] {
  const found = findType(h, typeId)
  if (!found) return []
  const mode = modeOf(h)
  if (mode === 'strict') return typesOnLevelAbove(h, typeId)
  const levels = mode === 'free' ? h.levels : h.levels.slice(0, found.levelIndex)
  return levels.flatMap((level) => level.types)
}

/**
 * The types an issue can have under a parent of `parentTypeId` (null = the top level, where every type
 * is allowed) while every child of `childTypeIds` still fits below it, in level and then type order.
 * An unknown parent or child type fits nothing, except in free mode, which has no level rules.
 */
export function fittingTypes(h: Hierarchy, parentTypeId: string | null, childTypeIds: string[]): IssueType[] {
  const mode = modeOf(h)
  return h.levels.flatMap((level, levelIndex) =>
    level.types.filter((type) => {
      if (parentTypeId !== null && parentRefusal(h, type.id, { key: '', typeId: parentTypeId }) !== null) return false
      if (mode === 'free') return true
      return childTypeIds.every((childTypeId) => {
        const child = findType(h, childTypeId)
        return !!child && parentLevelAllowed(mode, child.levelIndex, levelIndex)
      })
    }),
  )
}

/** The type a child gets when it is created under `parentTypeId` without a type of its own. */
export function defaultChildType(h: Hierarchy, parentTypeId: string): IssueType | null {
  const found = findType(h, parentTypeId)
  if (!found) return null
  const mode = modeOf(h)
  if (mode === 'free') return defaultType(h)
  if (mode === 'strict') return h.levels[found.levelIndex + 1]?.types[0] ?? null
  for (const level of h.levels.slice(found.levelIndex + 1)) {
    if (level.types.length > 0) return level.types[0]
  }
  return null
}

/** True when an item of `typeId` at `depth` (0 for no parent) can have a child that fits the mode and the max depth. */
export function canHaveChild(h: Hierarchy, typeId: string, depth: number): boolean {
  if (childTypes(h, typeId).length === 0) return false
  const max = maxDepthOf(h)
  return max === null || depth + 2 <= max
}

/** Why an issue of `typeId` can't have `parent`, or null when it can (or when the type is unknown). */
export function parentRefusal(h: Hierarchy, typeId: string, parent: { key: string; typeId: string }): string | null {
  const type = findType(h, typeId)
  if (!type) return null
  const mode = modeOf(h)
  if (mode === 'free') return null
  if (type.levelIndex === 0) {
    return `${type.type.name} issues are on the top level ("${h.levels[0].name}"), so they can't have a parent.`
  }
  const parentType = findType(h, parent.typeId)
  if (parentType && parentLevelAllowed(mode, type.levelIndex, parentType.levelIndex)) return null
  const parentLevel = parentType ? h.levels[parentType.levelIndex].name : 'unknown'
  const rule =
    mode === 'strict'
      ? `must be on the "${h.levels[type.levelIndex - 1].name}" level`
      : `must be on a level above "${h.levels[type.levelIndex].name}"`
  return `${parent.key} is on the "${parentLevel}" level. A ${type.type.name}'s parent ${rule}.`
}

/** Why a tree `itemLevels` levels deep is too deep for the max depth, or null when it fits. */
export function depthLimitRefusal(h: Hierarchy, itemLevels: number): string | null {
  const max = maxDepthOf(h)
  if (max === null || itemLevels <= max) return null
  return `That would make the tree ${itemLevels} levels deep. This hierarchy allows at most ${max}.`
}

/** The label for an item `depth` levels down (0 for no parent). Null unless the scheme is free and has a label there. */
export function depthLabelAt(h: Hierarchy, depth: number): string | null {
  if (modeOf(h) !== 'free') return null
  return h.depthLabels?.[depth] ?? null
}
