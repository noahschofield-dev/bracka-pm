# 02: Flexible hierarchy (from Jira-strict to Asana-free, any depth)

Read `00-roadmap.md` first. Needs brief 01.

## Goal

The same app has to run a classic Jira project (Epic > Story > Sub-task, strictly one level
apart) and a deep Asana-style plan: free nesting, no types, up to 6 levels of tasks under
sections, with up to 100 children per parent. This brief makes the hierarchy:

- **Per project:** each project picks a hierarchy scheme.
- **Choose a mode:** each scheme picks how strict it is.
- **Fast:** trees 8 or more levels deep, with 10,000 items, stay quick to read and move.

## Today

Phase 1 of the old hierarchy brief is built: one **global** hierarchy of levels and types,
the **strict** rule (a parent sits exactly one level up), refusal rules with conflicts,
`withHierarchyLock`, roll-ups over recursive CTEs, and the settings page at
`/settings/issue-hierarchy`. See `00-roadmap.md` §2a. Keep all of it working: the strict
mode below *is* today's behaviour.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| H1 | Where hierarchies live | A **hierarchy scheme** owns levels and types. Each project uses one scheme, and a scheme can be shared by many projects. The migration turns today's global hierarchy into a scheme called **"Default (Jira-style)"**, and every project uses it. |
| H2 | Modes | **Strict:** the parent is exactly one level up (today's rule). **Flexible:** the parent is on *any* level above, so a Story can sit directly under an Initiative. **Free:** levels don't constrain anything. Any item can be the child of any item, and types are a flat list allowed at any depth. |
| H3 | Depth in free mode | Unlimited by default, with an optional **max depth** per scheme (1–50). Optional **depth labels** name the depths for display ("Workstream", "Deliverable", "Task", "Review", "Approval"), so an 8-level plan reads clearly. They're labels only, not rules. |
| H4 | Changing a scheme's mode | Loosening (strict → flexible → free) is always allowed. Tightening is refused while items would break the new rule, with `conflicts` and "Show me". Nothing is rewritten automatically. |
| H5 | Switching a project to another scheme | A wizard: map every type in use to a type in the target scheme, check the target scheme's rules against the project's items, then apply in one transaction. It's refused with conflicts if items break the target scheme. |
| H6 | Tree storage | Add `depth` (0 = top) and a materialized **`path`** (ancestor ids, root first) to `issue`. The rules module maintains them on every create, re-parent and project move. They're indexed so subtree queries need no recursion. Roll-ups and ancestors switch to them, with tests proving the results match the old recursive CTEs. |
| H7 | Converting an item | Actions available in every mode: **"Make subtask of…"** (pick a new parent), **"Promote"** (move up one level, under the grandparent or to the top), and **"Change type"**. All of them follow the scheme's rules and keep the subtree attached. |
| H8 | Free-mode default type | Free-mode schemes start with one type, "Task", as the default. More types (Milestone, Approval…) can be added and used at any depth. |

## Phase 1: Schemes per project

- **Schema:**
  - `hierarchy_scheme` (name, mode, max depth, depth labels as JSON, is_default)
  - `hierarchy_level.scheme_id`
  - `project.scheme_id`
  - the migration follows H1
  - names are unique *within* a scheme rather than globally
- **Rules:** every check resolves the item's scheme through its home project. Levels and
  types from another scheme are refused (`400`, `field`).
- **API:**
  - `/api/hierarchy-schemes`: list, create (empty, or a copy of another scheme), rename,
    delete (refused while any project uses it)
  - `/api/hierarchy-schemes/:id/levels` and `/types`, with the same contract as today
  - keep `GET /api/hierarchy` as a read-only alias for the default scheme until the UI no
    longer uses it, then remove it in the same phase
- **UI:**
  - "Hierarchy schemes" in settings lists the schemes, with "used by N projects", and opens
    today's `HierarchyEditor` for the chosen one
  - project settings get a scheme picker, which opens the H5 wizard when the project
    already has items
- **Acceptance:**
  - After the migration, behaviour is identical for existing items.
  - Two projects on different schemes can't use each other's types.
  - Switching schemes with a type mapping works, and is refused with conflicts when it
    should be.

## Phase 2: Flexible and free modes

- **Rules** (H2–H4, H8), in `server/hierarchy/rules.ts`:
  - mode-aware parent checks
  - max depth (counting the whole subtree when re-parenting: the new parent's depth + 1 +
    the subtree's height must stay within the limit)
  - type changes per mode
  - mode changes per H4
- **Settings UI:**
  - a mode selector with a plain-language explanation and a small diagram for each mode
  - max depth and depth labels for free mode
  - refusals use the existing `ConflictAlert`
- **Mirror the rules in the UI:** the client-side checks (`planDrop` in the list,
  `ParentPicker` and `TypeSelect` in the dialog and panel, `typesOnLevelBelow` in
  `shared/hierarchy.ts`) follow the scheme's mode. Shared helpers in `shared/hierarchy.ts`
  hold the mode logic for both sides.
- **Board and details:** where a scheme has depth labels, show "Depth label · Type". Cards
  show the parent key, as they do today.
- **Acceptance** (server tests with synthetic data):
  - A free-mode project holds an **8-level** tree (section + 6 levels of nesting + an
    approval leaf), with **75 children** under one parent.
  - Max depth is enforced on create and on subtree moves.
  - Tightening is refused with conflicts.
  - Strict-mode tests from today still pass unchanged.

## Phase 3: Fast trees and conversions

- **Path and depth** (H6): new columns, a backfill migration (keeps data, computed from
  `parent_id`), and maintenance under `withHierarchyLock`. Subtree moves update descendants'
  paths in one statement.
- **Switch the queries** to path-based: roll-ups, ancestors, subtree fetch, and "load
  children of N on demand" for the views. Add `GET /api/issues/:id/subtree?depth=`.
- **Conversions** (H7): server actions with rules and tests. Reuse and generalise the list
  view's existing "Move to…" dialog and `planDrop` (`src/features/list/listDrop.ts`) so they
  follow the scheme's mode rather than the hard-coded one-level-up rule, and use them from
  the details panel too.
- **Performance test:** seed 10,000 synthetic items in a 10-level free tree. Subtree
  fetch, roll-ups for a page of 100 items, and moving a 500-item subtree each finish within
  a budget the planner sets and records (for example under 200 ms on the test database).
- **Acceptance:**
  - Path and depth always agree with `parent_id`, with a consistency check in the tests.
  - Conversions keep the subtree intact.
  - The old recursive and the new path-based results are identical in tests.

## Out of scope

Workflows that differ per type (brief 03 covers statuses per project). Cross-project parents
(01 P8 keeps a subtree within one project; multi-homing covers showing items elsewhere).
