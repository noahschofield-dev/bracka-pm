// Helpers for finding the hierarchy scheme an issue or project uses. Type ids are unique across
// schemes, so an existing issue's scheme is found by its type id.
import { findType, type HierarchyScheme, type TypeMap, type TypeUsage } from '../../../shared/hierarchy.ts'
import type { Hierarchy } from '../../../shared/hierarchy.ts'

export function schemeById(schemes: HierarchyScheme[] | null, id: string | null | undefined): HierarchyScheme | null {
  if (!schemes || !id) return null
  return schemes.find((scheme) => scheme.id === id) ?? null
}

/** The scheme that holds a type, or null when it isn't in any (or `schemes` isn't loaded). */
export function schemeOfType(schemes: HierarchyScheme[] | null, typeId: string): HierarchyScheme | null {
  if (!schemes) return null
  return schemes.find((scheme) => findType(scheme, typeId) !== null) ?? null
}

/**
 * The schemes a list of issues needs: the project's scheme first, then any other scheme used by
 * the listed issues (items shown in several projects keep their home project's scheme).
 * Null while the schemes aren't loaded.
 */
export function listedSchemes(
  schemes: HierarchyScheme[] | null,
  issues: readonly { typeId: string }[],
  projectSchemeId: string | null | undefined,
): HierarchyScheme[] | null {
  if (!schemes) return null
  const result: HierarchyScheme[] = []
  const first = schemeById(schemes, projectSchemeId)
  if (first) result.push(first)
  const seen = new Set<string>(result.map((scheme) => scheme.id))
  const seenTypes = new Set<string>()
  for (const issue of issues) {
    if (seenTypes.has(issue.typeId)) continue
    seenTypes.add(issue.typeId)
    const scheme = schemeOfType(schemes, issue.typeId)
    if (scheme && !seen.has(scheme.id)) {
      seen.add(scheme.id)
      result.push(scheme)
    }
  }
  return result
}

/** Preselects the types of `target` that have the same name (case-insensitive) as a type in use. */
export function suggestTypeMap(used: TypeUsage[], target: Hierarchy): TypeMap {
  const byName = new Map<string, string>()
  for (const level of target.levels) {
    for (const type of level.types) {
      const key = type.name.trim().toLowerCase()
      if (!byName.has(key)) byName.set(key, type.id)
    }
  }
  const map: TypeMap = {}
  for (const type of used) {
    const match = byName.get(type.name.trim().toLowerCase())
    if (match) map[type.typeId] = match
  }
  return map
}
