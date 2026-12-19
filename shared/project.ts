// Project types and constants shared by the API (server/) and the frontend (src/).
import type { IssueTypeIconName } from './hierarchy.ts'

export const PROJECT_NAME_MAX = 100
export const PROJECT_DESCRIPTION_MAX = 2000
export const PROJECT_KEY_MAX = 10
/** 2 to 10 characters, A-Z and 0-9, starting with a letter. */
export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/
export const PROJECT_KEY_MESSAGE = 'Key must be 2 to 10 letters or digits, starting with a letter'
export const DEFAULT_PROJECT_ICON: IssueTypeIconName = 'folder'
export const DEFAULT_PROJECT_COLOR = '#4f46e5'
export const SECTION_NAME_MAX = 100
export const DEFAULT_SECTION_NAME = 'Untitled section'

/** A section of a project. Root issues are placed in one section per project. */
export interface ProjectSection {
  id: string
  name: string
  /** 0 to n-1, in display order. */
  position: number
}

/** A project as returned by the API (dates are ISO strings). */
export interface Project {
  id: string
  name: string
  /** Upper-case key such as BRK. Issues show as <key>-<number>. */
  key: string
  description: string | null
  /** The hierarchy scheme whose levels and types this project's issues use. */
  schemeId: string
  /** The workflow whose statuses this project's issues use. */
  workflowId: string
  icon: IssueTypeIconName
  color: string
  /** When the project was archived (it is read-only then), or null while it is active. */
  archivedAt: string | null
  /** Retired keys that still resolve to this project, sorted. */
  previousKeys: string[]
  /** The project's sections in position order. Never empty. */
  sections: ProjectSection[]
  createdAt: string
  updatedAt: string
}

export interface NewProject {
  name: string
  key: string
  description?: string
  icon?: IssueTypeIconName
  color?: string
  /** The hierarchy scheme to use. Defaults to the default scheme. */
  schemeId?: string
  /** The workflow to use. Defaults to the default workflow. */
  workflowId?: string
}

export interface ProjectUpdate {
  name?: string
  key?: string
  description?: string | null
  icon?: IssueTypeIconName
  color?: string
}
