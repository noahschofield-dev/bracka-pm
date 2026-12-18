# Feature request: Issue hierarchy, Jira-style creation and a list view

**How to run this.** There are four phases, and each one is its own `/pipeline` run.
Start each phase from an up-to-date `main` once the previous phase's PR is merged:

```
/pipeline Build Phase 1 of pipeline/requests/issue-hierarchy-overhaul.md
```

**Planner:** read this whole file, but spec only the phase named in the request. Use the
rest as context so you don't paint later phases into a corner. The decisions in §4 are
proposed defaults. List each one under **Open questions** so the user confirms or changes
it at the checkpoint. List every new dependency under **Approvals needed**.

---

## 1. Goal

Turn pm-app's flat issue board into a real work tracker:

1. **Customizable hierarchy, like Jira's but with no limit on levels.** The team defines
   its own levels (for example Initiative > Epic > Story > Sub-task) and the issue types on
   each level. Any issue can have a parent one level up and children one level down.
2. **Issue creation that works like Jira's:** a fast create dialog with type, summary,
   rich description, parent, assignee, priority, dates and labels; "Create another"; "Add
   child issue" from any parent; and a details panel where every field can be edited in
   place.
3. **A list view like Asana or Jira Plans:** the whole hierarchy as an expandable tree
   table, with inline editing, drag to reorder or re-parent, quick add, sorting, filtering,
   columns you choose, and progress rolled up from children.

The bar: it should feel as quick as Jira for everyday use, with no setup required. The
default hierarchy works out of the box, and the existing board keeps working throughout.

## 2. What exists today (verified in the repo, 2026-12-17)

- **Data:** one `issue` table (`server/db/issue-schema.ts`):
  - columns: `id` (uuid), `number` (identity, shown as `BRK-<n>`), `title` (≤200),
    `description` (plain text, ≤5000), `status` (enum `todo` / `in_progress` / `done`),
    `created_by`, and timestamps
  - two migrations so far (`0000`, `0001`)
  - no parent, type, assignee, priority, dates, labels or ordering
- **API:** `server/routes/issues.ts`, mounted in `server/app.ts`, protected by
  `requireAuth`, with zod validation and `{ error }` responses:
  - `GET /api/issues` (all, oldest first)
  - `POST /api/issues`
  - `PATCH /api/issues/:id` (title, description, status)
- **Shared:** `shared/issue.ts` holds `ISSUE_STATUSES`, `ISSUE_STATUS_LABELS`, the
  `Issue` type, `issueKey()` and `ISSUE_KEY_PREFIX = 'BRK'`.
- **Frontend:**
  - `src/pages/BoardPage.tsx` owns the issue state.
  - `src/components/KanbanBoard/` is the Syncfusion Kanban, fully restyled in
    `KanbanBoard.scss`. Its gotchas are documented in the README: the `code` vs `key`
    prop, manual `refresh()`, and the fixed-height parent.
  - `src/features/issues/` has `api.ts`, `CreateIssueModal.tsx` (title, description,
    status, inside our `Modal`) and `IssueDetailsPanel.tsx` (read-only, in the docked
    `SidePanel`).
  - Shared UI: `FormField`, `PageButton`, `PageHeader`, `Modal`, `SidePanel`,
    `useModalFocus`, the Phosphor icons, and SCSS tokens in `src/styles/_tokens.scss`.
- **Syncfusion:** Community License, Material 3 theme.
  - Installed at **35.2.x**: `ej2-base`, `ej2-react-kanban`, plus transitive `ej2-data`,
    `ej2-dropdowns`, `ej2-inputs`, `ej2-navigations`, `ej2-popups`, `ej2-lists`,
    `ej2-buttons`, `ej2-notifications`.
  - Not installed: `ej2-react-treegrid`, `ej2-react-grids`, `ej2-react-dropdowns`,
    `ej2-react-calendars`, `ej2-react-richtexteditor`.
  - The newest Syncfusion release is 36.x.
- **Users:** Better Auth `user` table. All signed-in users share one workspace; there are no
  projects. The README roadmap plans organizations and workspaces later.
- **Tests:** Vitest. Server tests run against the `_test` database through
  `server/test/helpers.ts`; web tests use Testing Library.

## 3. Constraints

- **Syncfusion first for the PM UI:**
  - TreeGrid for the list view.
  - DropDownList, ComboBox and MultiSelect for pickers.
  - DatePicker for dates.
  - RichTextEditor for descriptions.
  - Keep using our own `Modal`, `SidePanel`, `FormField` and `PageButton` for the app
    shell.

  Restyle Syncfusion the way `KanbanBoard.scss` does: scoped overrides, tokens from
  `_tokens.scss`, no `!important` unless unavoidable.
- **Dependencies:** every new Syncfusion package must match the installed major (`^35.2`),
  so `ej2-base` isn't duplicated. Don't upgrade to 36 as part of this work. Each new package,
  and any sanitizer library, needs the user's approval at the checkpoint.
- **Server is the source of truth for hierarchy rules.** It validates parent level, rejects
  cycles, enforces level rules on type changes and re-parenting, and does multi-row changes
  (re-parent plus rank) in a transaction. The UI only mirrors the rules.
- **Migrations keep existing data.** Every existing issue survives with its number, title,
  description, status and creator. Migrations are generated with `npm run db:generate`,
  never hand-written. Anything destructive needs approval.
- **Security:**
  - Every route uses `requireAuth`, with zod on every body, param and query.
  - Rich-text HTML is sanitized on the server before it's stored, and only sanitized HTML
    is rendered.
  - No `dangerouslySetInnerHTML` on unsanitized content.
  - The authorization model doesn't change: one shared workspace.
- **Performance:** the list view stays smooth with 5,000 issues (TreeGrid virtualization or
  lazy-loaded children). Hierarchy queries use recursive CTEs or indexed parent lookups,
  never N+1 queries.
- **Accessibility:**
  - Everything works by keyboard: the create dialog, the tree (arrow keys
    expand and collapse), inline edits, and a keyboard alternative to drag and drop.
  - Labels on every control; focus handled in modals.
- **Tests:**
  - Server tests cover every hierarchy rule: depth, cycles, level changes, deleting
    levels and types in use, re-parenting with rank, and rollups.
  - Web tests cover the create dialog and its validation.
  - TreeGrid drag and drop can be listed as a manual check, but the rank and re-parent API
    behind it must be tested.

## 4. Decisions: proposed defaults for the user to confirm

| # | Question | Proposed default |
|---|---|---|
| D1 | Hierarchy model | **Ordered levels, each holding one or more issue types**, as in Jira. Levels have no maximum. An issue's parent must be on the level **directly above** its own. Issues on the top level have no parent. |
| D2 | Default hierarchy (seeded by the migration) | 3 levels: **Epic** (type Epic) > **Standard** (types Story, Task, Bug) > **Sub-task** (type Sub-task). Every existing issue becomes a **Task** with no parent. |
| D3 | Can an issue exist without a parent below the top level? | **Yes** (as in Jira). A Story without an Epic is fine. |
| D4 | Changing an issue's type to one on another level | Allowed only if its current parent and children still satisfy D1 afterwards. Otherwise refuse with a message saying which links break. Never detach anything automatically. |
| D5 | Editing the hierarchy | Rename levels and types, set each type's icon and colour, add levels anywhere, and reorder or delete levels and types. Deleting or reordering is **refused** while it would break existing issues or links, with a count and a "show me" link. There's no automatic data rewriting. |
| D6 | Who can edit the hierarchy settings | **Any signed-in user** (today's shared-workspace model). Revisit with the organizations and roles roadmap. |
| D7 | Description format | Syncfusion RichTextEditor producing HTML, **sanitized on the server** with an allowlist (needs a sanitizer dependency, for example `sanitize-html`, approved at the checkpoint). Add a `description_format` column (`text` or `html`). Existing descriptions stay `text` and are shown as escaped plain text, so no existing data is rewritten. |
| D8 | New fields | **Assignee** (any registered user, optional). **Reporter** (defaults to the creator, editable). **Priority**: Highest, High, Medium, Low, Lowest, default Medium. **Start date** and **due date** (date only, no time zone shift). **Labels** (free-text tags, created on the fly, shared). **Estimate** (optional story points, a non-negative integer). |
| D9 | Ordering | A **rank** per issue (fractional string rank, LexoRank-style), so reordering moves one row. Siblings are ordered by rank in the list view. The board orders cards within a column by rank too. |
| D10 | Progress roll-up on parents | **Done descendants ÷ all descendants** (every depth), shown as "3/8" and a bar. Leaf issues show no roll-up. Estimates also roll up as a sum when present. |
| D11 | Status | Keep the existing three statuses for every type. Custom workflows per type are out of scope. |
| D12 | Issue key | Unchanged: `BRK-<number>` for every type. |

## 5. Phases

Each phase ships on its own, keeps the board working, updates the README (data model,
API, how-to) with a Changelog line, and adds tests.

### Phase 1: Hierarchy foundation

- **Schema** (D1, D2, D9):
  - new tables, for example `hierarchy_level` (name, position) and `issue_type` (name,
    icon, colour, level, position)
  - on `issue`: `type_id` (required), `parent_id` (self-reference, nullable, indexed) and
    `rank`
  - the migration seeds the default hierarchy and assigns every existing issue to Task,
    with ranks in its current number order
- **Rules in one server module**, used by every route:
  - the parent must be one level up (D1)
  - no cycles
  - type changes follow D4
  - hierarchy edits follow D5

  Each rule has clear `400` messages, and multi-row changes run in a transaction.
- **API:**
  - `GET` and `PATCH` for the hierarchy configuration: levels and types, with create,
    rename, reorder, delete, icon and colour.
  - `POST` and `PATCH /api/issues` accept `typeId` and `parentId`.
  - `POST /api/issues/:id/move` for re-parenting and reordering in one call (new parent,
    and before or after a sibling).
  - `GET /api/issues/:id/children` and `GET /api/issues/:id/ancestors` (breadcrumb).
  - `GET /api/issues` returns `typeId`, `parentId`, `rank` and the roll-up counts (D10).
  - Update the shared types in `shared/`.
- **Settings page** "Issue hierarchy":
  - new route and side-nav entry
  - edit levels and their types (name, icon from Phosphor, colour)
  - reorder by drag and by keyboard
  - add a level above, between or below
  - delete with D5's refusal messages
- **Board:** cards show the type icon and the parent key. Nothing else changes.
- **Acceptance:**
  - Existing issues survive unchanged as Tasks.
  - A 6-level custom hierarchy works end to end.
  - Every rule has a passing server test, including cycles and transactional moves.

### Phase 2: Jira-style create and edit

- **Fields** (D7, D8): assignee, reporter, priority, start and due dates, labels, estimate,
  and rich description with `description_format`. Add a migration, the API, shared types,
  and a users endpoint for pickers (`id`, name, email only, never anything sensitive).
- **Create dialog,** rebuilt on our `Modal`:
  - **Type** (DropDownList with icons, grouped by level).
  - **Summary** (required).
  - **Description** (RichTextEditor).
  - **Parent** (searchable ComboBox, limited to issues on the level above the chosen type,
    showing key, type icon and title).
  - **Assignee** and **Reporter** (ComboBox with "Assign to me").
  - **Priority**, **Start** and **Due** (DatePicker, due date not before start).
  - **Labels** (MultiSelect with free entry).
  - **Estimate**.
  - **"Create another"**, which keeps type, parent and assignee and clears the rest.
  - Keyboard shortcut **C** to open (not while typing in a field), and Ctrl/Cmd+Enter to
    submit.
  - Asks before discarding unsaved input.
  - Field-level validation messages from the server's `400`s.
- **Add child issue:** from a parent's details panel. Opens the dialog with the parent set
  and the type limited to the level below.
- **Details panel** (`IssueDetailsPanel`):
  - every field editable in place, saving on blur or Enter, with optimistic update and
    rollback plus an error message on failure
  - an ancestor breadcrumb (clickable)
  - a children list with roll-up progress and "Add child"
  - type change following D4
- **Board:** cards show assignee initials or avatar, priority icon and due date (red when
  overdue). Enable assignee swimlanes as the README already suggests.
- **Acceptance:**
  - Create and edit match the field list above.
  - Sanitizer tests prove that scripts, event handlers and `javascript:` URLs are
    stripped.
  - Old plain-text descriptions still display correctly.

### Phase 3: List view (Asana / Jira Plans)

- **New "List" page** (route and side-nav entry) built on **Syncfusion TreeGrid**:
  - the whole hierarchy as an expandable tree
  - expand and collapse all, with expansion state remembered per user in local storage
  - default columns: Key, Type, Summary, Status, Assignee, Priority, Start, Due, Estimate,
    Progress (roll-up)
- **Inline editing** of Summary, Status, Assignee, Priority, Dates, Estimate and Labels in
  the cells, using the same editors as the dialog and the same PATCH API. Errors revert the
  cell and show a message.
- **Drag and drop** rows to reorder among siblings or move under another parent. Only drops
  that satisfy D1 are allowed: invalid targets are shown and refused, and the server
  rechecks. It saves through the Phase 1 move endpoint. There's a keyboard equivalent:
  "Move to…" and "Move up/down" in the row menu.
- **Quick add:**
  - an "Add issue" row at the end of any expanded parent's children (type defaults to the
    first type on the level below)
  - a top-level add row
  - Enter creates the issue and opens a fresh row
- **Find and focus:**
  - search by key or summary, matching rows shown with their ancestors
  - filters for type, status, assignee ("Me"), priority, label and due (overdue, this
    week)
  - sort by any column within siblings
  - filters and sort kept in the URL so views can be shared
- **Columns:** show, hide, reorder and resize, saved per user in local storage.
- **Bulk actions:** multi-select rows, then change status, assignee, priority or labels in
  one call. The API endpoint is transactional, with a cap on batch size.
- **Performance:** virtual scrolling, or loading children on expand, so 5,000 issues stay
  smooth. Roll-ups come from the server.
- **Acceptance:**
  - Every edit in the list shows up on the board and in the details panel, and the other
    way round.
  - Invalid drops are impossible in both the UI and the API.
  - Search keeps context by showing ancestors.

### Phase 4: Polish and consistency

- **Details panel from the list:** clicking a row's key opens the same `SidePanel` as the
  board.
- **Board filters** to match the list: type, level, assignee, label. There's also an
  option to show only one level, for example "Stories and Tasks".
- **Empty, loading and error states** on every new screen. Skeleton rows in the list.
- **Keyboard map** dialog (`?`) listing the shortcuts.
- **Visual pass:** type icons and colours, priority icons, TreeGrid and dropdown styling
  aligned with `KanbanBoard.scss` and the tokens. No layout shift when panels open.
- **README:**
  - a full "Hierarchy and list view" section (data model, rules, API, how to customize
    levels)
  - an update to "Issues and the board"
  - a Changelog line
- **Acceptance:**
  - Fully usable without a mouse.
  - The board, list and details panel always agree after any edit.
  - Lint, build and every test pass.

## 6. Out of scope (for all phases)

- Projects, organizations, workspaces and roles (on the README roadmap).
- Custom workflows or statuses per type.
- Comments, activity history, attachments, watchers and notifications.
- Sprints, a timeline or Gantt view, and dependencies between issues ("blocks").
- Deleting issues. That needs its own rules for children.
- Import and export.
- Upgrading Syncfusion to 36.
