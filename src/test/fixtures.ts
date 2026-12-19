// Synthetic hierarchy, users and issues for web tests.
import type { Hierarchy, HierarchyScheme, IssueType } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import type { UserSummary } from '../../shared/user.ts'
import type { Workflow } from '../../shared/workflow.ts'

const type = (id: string, levelId: string, name: string, position: number, isDefault = false): IssueType => ({
  id,
  levelId,
  name,
  icon: 'flag',
  color: '#2563eb',
  position,
  isDefault,
  issueCount: 0,
})

const strictSettings = { mode: 'strict', maxDepth: null, depthLabels: [] as string[] } as const

export const hierarchy: Hierarchy = {
  levels: [
    { id: 'L0', name: 'Epic level', position: 0, types: [type('t-epic', 'L0', 'Epic', 0)] },
    {
      id: 'L1',
      name: 'Standard level',
      position: 1,
      types: [type('t-story', 'L1', 'Story', 0), type('t-task', 'L1', 'Task', 1, true)],
    },
    { id: 'L2', name: 'Sub level', position: 2, types: [type('t-sub', 'L2', 'Sub-task', 0)] },
  ],
}

/** The synthetic default scheme: the hierarchy above. */
export const scheme: HierarchyScheme = {
  id: 'sch-1',
  name: 'Default scheme',
  isDefault: true,
  projectCount: 2,
  ...strictSettings,
  ...hierarchy,
}

/** A second synthetic scheme with other levels (Phase > Step) and types (Phase, Task). */
export const otherScheme: HierarchyScheme = {
  id: 'sch-2',
  name: 'Phased scheme',
  isDefault: false,
  projectCount: 0,
  ...strictSettings,
  levels: [
    { id: 'L20', name: 'Phase', position: 0, types: [type('t2-phase', 'L20', 'Phase', 0)] },
    { id: 'L21', name: 'Step', position: 1, types: [type('t2-task', 'L21', 'Task', 0, true)] },
  ],
}

/** A synthetic free scheme (id sch-3): one level "Standard" with the types Task (default), Milestone and Approval. */
export const freeScheme: HierarchyScheme = {
  id: 'sch-3',
  name: 'Free scheme',
  isDefault: false,
  projectCount: 0,
  mode: 'free',
  maxDepth: null,
  depthLabels: [],
  levels: [
    {
      id: 'L30',
      name: 'Standard',
      position: 0,
      types: [type('t3-task', 'L30', 'Task', 0, true), type('t3-milestone', 'L30', 'Milestone', 1), type('t3-approval', 'L30', 'Approval', 2)],
    },
  ],
}

/** A synthetic flexible scheme (id sch-4): Epic > Standard > Sub-task. */
export const flexibleScheme: HierarchyScheme = {
  id: 'sch-4',
  name: 'Flexible scheme',
  isDefault: false,
  projectCount: 0,
  mode: 'flexible',
  maxDepth: null,
  depthLabels: [],
  levels: [
    { id: 'L40', name: 'Epic', position: 0, types: [type('t4-epic', 'L40', 'Epic', 0)] },
    { id: 'L41', name: 'Standard', position: 1, types: [type('t4-task', 'L41', 'Task', 0, true)] },
    { id: 'L42', name: 'Sub-task', position: 2, types: [type('t4-sub', 'L42', 'Sub-task', 0)] },
  ],
}

/** A synthetic workflow (the default): To do, In progress, Done. */
export const workflow: Workflow = {
  id: 'wf-1',
  name: 'Default',
  isDefault: true,
  projectCount: 2,
  statuses: [
    { id: 'st-todo', name: 'To do', category: 'todo', color: '#475569', position: 0, issueCount: 0 },
    { id: 'st-progress', name: 'In progress', category: 'in_progress', color: '#2563eb', position: 1, issueCount: 0 },
    { id: 'st-done', name: 'Done', category: 'done', color: '#16a34a', position: 2, issueCount: 0 },
  ],
  enforceTransitions: false,
  transitions: [],
}

/**
 * The same workflow and ids as `workflow`, with the rule on. Allowed: To do to In progress, In progress to
 * To do, and In progress to Done. Everything else is refused (for example To do to Done).
 */
export const strictWorkflow: Workflow = {
  ...workflow,
  enforceTransitions: true,
  transitions: [
    { fromId: 'st-todo', toId: 'st-progress' },
    { fromId: 'st-progress', toId: 'st-todo' },
    { fromId: 'st-progress', toId: 'st-done' },
  ],
}

/** A second synthetic workflow with other names: Draft (to do), In review (in progress), Published (done). */
export const otherWorkflow: Workflow = {
  id: 'wf-2',
  name: 'Publishing',
  isDefault: false,
  projectCount: 0,
  statuses: [
    { id: 'st2-draft', name: 'Draft', category: 'todo', color: '#7c3aed', position: 0, issueCount: 0 },
    { id: 'st2-review', name: 'In review', category: 'in_progress', color: '#d97706', position: 1, issueCount: 0 },
    { id: 'st2-published', name: 'Published', category: 'done', color: '#0284c7', position: 2, issueCount: 0 },
  ],
  enforceTransitions: false,
  transitions: [],
}

export const ada: UserSummary = { id: 'u-ada', name: 'Ada Lovelace', email: 'ada@example.com' }
export const bob: UserSummary = { id: 'u-bob', name: 'Bob Byron', email: 'bob@example.com' }
export const users = [ada, bob]

const projectDefaults = { description: null, schemeId: 'sch-1', workflowId: 'wf-1', icon: 'folder', archivedAt: null, previousKeys: [] as string[] } as const

/** A synthetic default project (key BRK). */
export const project: Project = {
  id: 'p-brk',
  name: 'Bracka',
  key: 'BRK',
  color: '#4f46e5',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  sections: [
    { id: 's-brk-1', name: 'Untitled section', position: 0 },
    { id: 's-brk-2', name: 'Backlog', position: 1 },
  ],
  ...projectDefaults,
}

/** A second synthetic project (key OPS). */
export const otherProject: Project = {
  id: 'p-ops',
  name: 'Operations',
  key: 'OPS',
  color: '#16a34a',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  sections: [{ id: 's-ops-1', name: 'Untitled section', position: 0 }],
  ...projectDefaults,
}

let counter = 0
/** The key is built from the number unless `key` is given, so `makeIssue({ number: 7 })` is BRK-7. */
export function makeIssue(overrides: Partial<Issue> = {}): Issue {
  counter += 1
  const number = overrides.number ?? counter
  return {
    id: `i-${counter}`,
    projectId: 'p-brk',
    number,
    title: `Issue ${counter}`,
    description: null,
    descriptionFormat: 'text',
    statusId: 'st-todo',
    statusCategory: 'todo',
    completedAt: null,
    typeId: 't-task',
    parentId: null,
    sectionId: overrides.parentId ? null : 's-brk-1',
    extraProjects: [],
    rank: `a${counter}`,
    assigneeId: null,
    reporterId: ada.id,
    priority: 'medium',
    startDate: null,
    dueDate: null,
    estimate: null,
    labels: [],
    rollup: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    ...overrides,
    key: overrides.key ?? `BRK-${number}`,
  }
}
