// The last project a person worked in, kept in localStorage per user (like src/pages/boardPrefs.ts).
// It stores the project id, so changing a project's key doesn't lose it.
const lastProjectKey = (userId: string) => `bracka.project.last.${userId}`

export function readLastProjectId(userId: string): string | null {
  try {
    const raw = localStorage.getItem(lastProjectKey(userId))
    return raw !== null && raw !== '' ? raw : null
  } catch {
    return null
  }
}

export function writeLastProjectId(userId: string, projectId: string): void {
  try {
    localStorage.setItem(lastProjectKey(userId), projectId)
  } catch {
    // Storage can be unavailable (private mode); the last project just isn't remembered.
  }
}
