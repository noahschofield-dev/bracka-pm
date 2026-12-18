# pm-app platform roadmap: read this first

This folder turns pm-app into a work-management tool. It should handle anything from a
standard Jira setup (Epic > Story > Sub-task) to a deep Asana-style plan about 8 levels
deep. It aims for the best of Jira, Asana and
monday.com.

Each numbered file is one feature brief, split into phases. **Each phase is one `/pipeline`
run.** Run them in order, starting each from an up-to-date `main` after the previous PR is
merged:

```
/pipeline Build Phase 1 of pipeline/requests/platform/01-projects-and-sections.md
```

**Planner:** always read this file before the brief you were given. §3 lists constraints
that apply to every brief, and §4 is the target data model. Spec only the phase named in the
request.

---

## 1. The target: from Jira-standard to deep Asana-style plans

**The repository is public.** Never commit, quote or describe any real export, company,
project, person or internal field from the user's own data in code, tests, fixtures,
briefs, specs, PRs or the README. Use synthetic data and generic wording only. A real
export is checked by the user, by hand, outside the repo.

The platform must handle both ends:

- **Jira-standard:** Epic > Story/Task/Bug > Sub-task, strictly one level apart.
- **Deep Asana-style plans:** project > section > task, with up to 5 levels of subtasks
  below it (8 levels counting project and section), free nesting without types, about
  3,000 items, and up to 100 children under one parent.

**Patterns to support:**

- **Projects:**
  - **Multi-homing:** a task belongs to several projects at once.
  - Personal "my tasks" lists sit alongside team projects.
- **Fields:**
  - **Review and approval structures:** a review item with one approval subtask per
    reviewer, repeated many times in one plan. That calls for templates and approvals.
  - **Dependencies:** "blocked by" and "blocking", given by task *name* in exports.
  - **Custom fields:** single-select (stages, approval state, priority), multi-select
    (audiences, segments), numbers (hours), and durations logged as `h:mm`.
  - **Dates:** most items have a due date, few have a start date, and many have a
    completion timestamp. Due dates can be earlier than the creation date.
  - **Notes:** long text, often holding links to external documents.
- **Import pitfalls:**
  - Parents are referenced **by name**, not ID, and names repeat. Usually the parent
    appears earlier in the file than its child.
  - People are matched by email.

## 2. Order and dependencies

| # | Brief | Needs | Phases |
|---|---|---|---|
| 01 | Projects and sections | none | 2 |
| 02 | Flexible hierarchy | 01 | 3 |
| 03 | Statuses and workflows | 01 | 2 |
| 04 | Custom fields | 01, 03 | 2 |
| 05 | Create, detail and collaboration | 02, 03, 04 | 2 |
| 06 | Views: list, board, table, saved views | 02, 03, 04 | 4 |
| 07 | Dependencies, timeline and calendar | 06 | 3 |
| 08 | Templates, approvals and automations | 05 | 3 |
| 09 | Time tracking and workload | 05 | 2 |
| 10 | Import (Asana, Jira, monday CSV) | 02, 04 (phase 1); 07, 09 (phase 2) | 3 |
| 11 | Home, inbox and dashboards | 05, 06 | 2 |

**About the earlier brief** `pipeline/requests/issue-hierarchy-overhaul.md`: its Phases 1–3
are merged. Brief 06 replaces its Phase 4. Don't run any more of its phases.

## 2a. What's already built (verified in the repo on 2026-12-18)

Every brief builds on this. Extend it; don't rebuild it.

- **Hierarchy (global):**
  - `hierarchy_level` (name, position) and `issue_type` (level, name, icon, colour,
    position, is_default), in `server/db/hierarchy-schema.ts`.
  - The default hierarchy is Epic > Standard (Story, Task, Bug) > Sub-task.
  - It's global: there's no project or workspace scope.
- **`issue`:**
  - `number` (global identity, shown as `BRK-<n>`), `title`
  - `description` plus `description_format` (`text` or `html`). HTML is sanitized by
    `sanitize-html` in `server/issues/description.ts` and rendered by `RichTextView` without
    `dangerouslySetInnerHTML`.
  - `status` (enum `todo` / `in_progress` / `done`)
  - `type_id`, `parent_id` (self-reference, `ON DELETE RESTRICT`)
  - `rank` (fractional key, **unique across all issues**)
  - `assignee_id`, `reporter_id`
  - `priority` (enum `highest` … `lowest`, default `medium`)
  - `start_date` and `due_date` (`date`; a check constraint keeps due on or after start)
  - `estimate` (0–9999, unit not defined)
  - labels in `label` and `issue_label` (`server/db/label-schema.ts`; no label management
    yet)
  - `created_by`, timestamps
  - Date helpers are in `shared/dates.ts`. Never use `toISOString()` for dates.
- **Rules:** all of them live in `server/hierarchy/rules.ts`:
  - a parent sits exactly one level up
  - no cycles
  - type changes that would break links are refused
  - hierarchy edits that would break links are refused

  Refusals return `ApiErrorBody` (`shared/api.ts`): `{ error, field?, conflicts? }`, where
  `conflicts` lists up to 50 affected issues. Every tree mutation runs inside
  `withHierarchyLock` (a transaction plus a Postgres advisory lock).
- **Ranks:** `shared/rank.ts` (`rankBetween`). Always compare with `COLLATE "C"`
  (`rankOrder` in `server/hierarchy/queries.ts`) and JS `<`, never `localeCompare`.
- **Queries:**
  - On the server, `getRollups` returns `{ done, total, estimate }` over all descendants,
    using recursive CTEs. Also `getAncestors` and `conflictsFor`.
  - In the browser, `computeRollups` (`shared/rollup.ts`) works out the same thing, so the
    UI updates instantly.
- **API:**
  - `/api/hierarchy`: `GET`, plus levels and types CRUD.
  - `/api/issues`: list, which loads **every issue** in one call; create; `PATCH`;
    `POST /:id/move`; `POST /bulk` (transactional, at most 500 items); `GET /:id/children`;
    `GET /:id/ancestors`.
  - `GET /api/users` (`id`, name, email) and `GET /api/labels`.
- **UI:**
  - `/boards`: the Syncfusion Kanban. Cards show type icon, key, parent key, priority, due
    and overdue, and assignee initials. Optional assignee swimlanes. Drag changes status
    only, with no reordering on the board.
  - Jira-style create dialog: type, summary, rich description, parent filtered to the
    level above, assignee, reporter, priority, dates, labels, estimate, "Create another",
    the **C** shortcut, Ctrl/Cmd+Enter, discard guard, "Add child issue".
  - **Editable** `IssueDetailsPanel` in the `SidePanel`: every field edited in place, a
    breadcrumb, a children list with progress.
  - Pickers live in `src/features/issues/fields/` (`TypeSelect`, `ParentPicker`,
    `UserPicker`, `OptionSelect`, `DateInput`, `LabelsInput`, `DescriptionEditor`). Web tests
    swap them for `src/test/fakeFields.tsx`.
  - `useIssues`: optimistic edits with per-field rollback.
  - `/list`: the Syncfusion **TreeGrid**. `ListTree.tsx` is the only file that imports it,
    and web tests use `src/test/fakeListTree.tsx`. The list has:
    - row virtualization, and expanded state remembered per user
    - inline cell editing
    - drag to reorder and re-parent, plus Move up/down and "Move to…"
    - quick-add rows
    - **client-side** search, filters and sort (`buildListRows`), kept in the URL
    - a column chooser, and bulk edit
  - `/settings/issue-hierarchy`: `HierarchyEditor`, drag plus keyboard buttons,
    `ConflictAlert` with "Show me (N)", `IssueTypeIcon`.
  - Side navigation entries are in `SideNavData.tsx`.
- **Not built yet:** projects, sections, custom statuses, custom fields, comments,
  activity, attachments, links, saved views, board filters and board reordering, a table
  view, timeline, calendar, templates, automations, time tracking, import, inbox,
  dashboards, live sync between pages.
- **Syncfusion installed (35.2.x):** `ej2-base`, the Material 3 theme, `ej2-react-kanban`,
  `ej2-react-treegrid`, `ej2-react-dropdowns`, `ej2-react-calendars`,
  `ej2-react-richtexteditor`.
- **Tests:** server tests against `_test`, including `migrations.test.ts`,
  `routes/hierarchy.test.ts` and `routes/issue-tree.test.ts`. Helpers are in
  `server/test/helpers.ts` and `server/test/tree-helpers.ts`.

## 3. Constraints for every brief

- **Follow `CLAUDE.md`.**
  - Document every change in the README, with a Changelog line.
  - Use SCSS tokens.
  - Every route uses `requireAuth`, and validates with zod.
  - Migrations come from `npm run db:generate`, never by hand.
  - No secrets in `VITE_*` variables.
- **Syncfusion for the PM UI components,** restyled the way `KanbanBoard.scss` does it:
  scoped overrides using tokens.
  - TreeGrid for tree lists.
  - Grid for tables.
  - Kanban for boards.
  - Gantt for the timeline.
  - Schedule for the calendar.
  - Dropdowns, DatePicker and RichTextEditor for inputs.
  - Charts for dashboards.

  Keep our own `Modal`, `SidePanel`, `FormField` and `PageButton` for the app shell.
- **Dependencies:**
  - New Syncfusion packages match the installed major, `^35.2`. Don't upgrade to 36 as a
    side effect.
  - Every new package (Syncfusion or otherwise) goes under **Approvals needed**.
- **Reuse the hierarchy machinery:**
  - New tree rules go into `server/hierarchy/rules.ts`, or a module beside it.
  - Every structural change (create, re-parent, move, type change, project or section
    move) runs under `withHierarchyLock`.
  - Refusals use `ApiErrorBody`, with `conflicts` wherever issues are in the way.
  - Ordering uses `shared/rank.ts`.
- **Data safety:**
  - Migrations keep every existing row.
  - Anything destructive needs approval.
  - Multi-row changes run in a transaction.
  - The server enforces every rule; the UI only mirrors it.
- **Authorization:** one shared workspace. Every signed-in user can see and edit everything,
  until the roadmap's organizations, workspaces and roles work happens. Don't add roles in
  these briefs. Do keep every query scoped through a `project_id` (or `workspace_id`), so
  roles can be added later without rewriting queries.
- **Scale:** smooth with **10,000 issues** in one project, 8+ levels deep, with up to 100
  children per parent.
  - No N+1 queries.
  - Use recursive CTEs or materialized paths for trees.
  - TreeGrid and Grid use virtualization or load on demand.
- **Real-time** isn't required. Optimistic UI with rollback is. Every list refreshes after
  its own writes.
- **Accessibility:**
  - Every feature works by keyboard: trees, drag-and-drop alternatives, dialogs.
  - Labels on every control.
  - Status is never shown by colour alone.
- **Tests:** synthetic data only (example.com, made-up names).
  - Server rules are tested through `server/test/helpers.ts` against the `_test` database.
  - UI logic is tested with Testing Library.
  - Syncfusion drag-and-drop can be a manual check, but the API behind it can't skip tests.
- **Naming:** the UI says "work item" in generic places and the type name (Epic, Task,
  Subtask…) where one is known. In code, the table stays `issue`.

## 4. Target data model (after all briefs)

Each brief adds its part. Names are guidance; the planner confirms them against the code.

- **`project`:** name, key (for example `BRK`, `OPS`), description, icon and colour,
  hierarchy mode, archived flag. Issue keys become `<PROJECTKEY>-<n>`, numbered per
  project.
- **`project_section`:** project, name, position. Equivalent to Asana sections and monday
  groups.
- **`issue`:**
  - home project, section, parent, type, status, rank
  - title, description (with format)
  - assignee, reporter, priority
  - start date, due date, completed at
  - estimate
  - materialized `path` and `depth` for fast tree queries
- **`issue_project`:** extra projects for multi-homing, each with its own section and rank.
- **`hierarchy_level` / `issue_type`:** typed-level mode (brief 02).
- **`status`:** per project, with a category (to do, in progress, done), plus transitions
  (brief 03).
- **`custom_field`, `custom_field_option`, `issue_field_value`:** brief 04.
- **`comment`, `activity`, `watcher`, `notification`, `attachment`:** briefs 05 and 11.
- **`issue_link`:** blocks, relates to, duplicates (brief 07).
- **`saved_view`:** brief 06.
- **`template`, `automation_rule`, `approval`:** brief 08.
- **`time_entry`:** brief 09.
- **`import_batch`:** brief 10.
