# 01: Projects and sections

Read `00-roadmap.md` first.

## Goal

Give work a home. Today every issue lives on one global board. This brief adds:

- **projects**, each with its own key and issue numbers (as in Jira)
- **sections** that group work inside a project (Asana sections, monday groups)
- **multi-homing**, so one work item can appear in several projects (as in Asana)

Everything after this builds on projects.

## Today (see `00-roadmap.md` §2a)

- `issue.number` is a global identity, shown as `BRK-<n>` (`shared/issue.ts`:
  `ISSUE_KEY_PREFIX`, `issueKey()`).
- `issue.rank` is unique across all issues.
- The hierarchy (levels and types) is global.
- There's no project, section or workspace table. The board lives at `/boards`, and the
  hierarchy settings at `/settings/issue-hierarchy`.
- Side navigation items are in `src/components/SideNav/SideNavData.tsx`.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| P1 | Existing issues | The migration creates a project **"Bracka" with key `BRK`** and moves every issue into it, keeping its number, so `BRK-12` stays `BRK-12`. |
| P2 | Key and number | Key: 2–10 capital letters or digits, starting with a letter, unique. Numbers are counted per project and never reused. Changing a key keeps the old key working as an alias for links (`BRK-12` still resolves). |
| P3 | Sections | Optional. Each project starts with one section, "Untitled section", where unsectioned items live. Sections can be reordered, renamed, collapsed and deleted. Deleting a section moves its items to another section that you choose. Only top-level items sit directly in a section. Children follow their parent. |
| P4 | Multi-homing | An item has **one home project**, which owns its key and number. It can be added to other projects, with its own section and order in each. Children stay with their parent's home project. Removing an item from an extra project never deletes it. |
| P5 | Archiving | Projects can be archived: hidden from navigation and read-only, and fully restorable. There's no project deletion in this brief. |
| P6 | Who can create or edit projects | Any signed-in user (shared workspace). |
| P7 | Hierarchy scope | It **stays global** in this brief: every project uses the current hierarchy. Brief 02 adds per-project hierarchy schemes. |
| P8 | Parent and child across projects | A child's home project must be its parent's home project. Moving a parent to another project moves its whole subtree, under `withHierarchyLock` in one transaction. Ranks stay globally unique, so moves never collide. |
| P9 | Numbering | The global `number` identity column is replaced by a per-project counter: a `next_number` on `project`, taken under a row lock. The migration keeps every existing number and sets BRK's counter to max + 1. |

## Phase 1: Projects

- **Schema:**
  - a `project` table: name, key, description, icon, colour, archived, created by,
    timestamps
  - on `issue`: `project_id` (required), plus a unique number per project
  - a key alias table, or equivalent
  - the migration follows P1, and existing numbers stay exactly as they are
- **API:**
  - `GET /api/projects`, `POST`, `PATCH /api/projects/:id`, and archive and restore
  - issue routes take `projectId`
  - `GET /api/issues?projectId=`
  - a lookup by key (`GET /api/issues/by-key/BRK-12`)
  - update the shared types and `issueKey(projectKey, number)`
- **UI:**
  - a "Projects" list page: create, edit, archive
  - a project switcher in the side navigation, plus the last-used project remembered per
    user in local storage
  - the board and create dialog work inside the current project
  - routes take the form `/p/:projectKey/board`
  - the create dialog's project defaults to the current one
- **Move to project:** move an item, with its whole subtree, to another project (P8). It
  gets new keys there, and its old keys stay as aliases.
- **Acceptance:**
  - After the migration, every existing issue shows the same key.
  - Numbers are independent per project.
  - The old key resolves after a key change.
  - Server tests cover key validation, uniqueness, numbering under concurrent creates, and
    aliases.

## Phase 2: Sections and multi-homing

- **Schema:**
  - a `project_section` table (project, name, position)
  - on `issue`: `section_id` (top-level items only)
  - an `issue_project` table for extra projects (project, section, rank)
- **Rules (server):**
  - Only top-level items carry a section. Children follow their parent.
  - An item can't be added to its home project as an extra.
  - Deleting a section requires a destination (P3).
- **API:**
  - section create, rename, reorder (position), delete-with-destination
  - add an item to a project, remove it from one
  - project item queries return items whose home **or** extra membership is that project,
    each with that project's section and rank
- **UI:**
  - The board gets a "Group by section" option. The full list and table views arrive in
    brief 06.
  - The details panel shows "Projects: BRK, OPS" with add and remove.
  - Sections can be managed from the project page.
- **Acceptance:**
  - An item added to two projects appears in both, with separate sections and order, and
    keeps one key.
  - Deleting a section never orphans items.

## Out of scope

Organizations, workspaces, roles and permissions (README roadmap). Project templates (brief
08). Project deletion.
