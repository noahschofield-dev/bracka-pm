// Synthetic hierarchy, users and issues for web tests.
import type { Hierarchy, IssueType } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import type { UserSummary } from '../../shared/user.ts'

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

export const ada: UserSummary = { id: 'u-ada', name: 'Ada Lovelace', email: 'ada@example.com' }
export const bob: UserSummary = { id: 'u-bob', name: 'Bob Byron', email: 'bob@example.com' }
export const users = [ada, bob]

let counter = 0
export function makeIssue(overrides: Partial<Issue> = {}): Issue {
  counter += 1
  return {
    id: `i-${counter}`,
    number: counter,
    title: `Issue ${counter}`,
    description: null,
    descriptionFormat: 'text',
    status: 'todo',
    typeId: 't-task',
    parentId: null,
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
  }
}
