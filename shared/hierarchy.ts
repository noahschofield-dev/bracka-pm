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

export interface Hierarchy {
  /** Sorted by position, top level first. */
  levels: HierarchyLevel[]
}

/** A named hierarchy: the levels and types that a project's issues use. `projectCount` includes archived projects. */
export interface HierarchyScheme extends Hierarchy {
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

/** The links that would no longer be one level apart under the given type -> level map. */
export function brokenLinks(links: TypeLink[], levelIndex: Map<string, number>): TypeLink[] {
  return links.filter((link) => {
    const child = levelIndex.get(link.childTypeId)
    const parent = levelIndex.get(link.parentTypeId)
    return child === undefined || parent === undefined || !isParentLevel(child, parent)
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
