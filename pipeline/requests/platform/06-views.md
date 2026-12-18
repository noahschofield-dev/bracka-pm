# 06: Views: list, board, table and saved views

Read `00-roadmap.md` first. Needs briefs 02, 03 and 04. This replaces Phase 4 of the old
hierarchy brief.

## Goal

Several ways to look at the same work, all sharing one filter, sort and group engine, and
all able to save and share views:

- **List (tree):** Asana's list and Jira Plans. The full hierarchy, sections as headers,
  expand and collapse at any depth, inline editing, drag to reorder or re-parent, quick
  add.
- **Board:** the existing Kanban, grouped by status *or any single-select or person field*,
  with swimlanes.
- **Table:** monday's main table. A spreadsheet-like grid of top-level items or a flat list
  of every item, with column summaries, grouped by section or any field.
- **Saved views:** each project has view tabs. Each view stores its type, filters, sort,
  grouping, columns and widths, and is shareable by URL.

Timeline and calendar come in brief 07.

## Today (see `00-roadmap.md` §2a)

- **`/list`** already exists on the TreeGrid:
  - inline editing, drag to reorder and re-parent, Move to…, quick add
  - bulk edit (`POST /api/issues/bulk`)
  - a column chooser, and expansion remembered per user
  - search, filters and sort run **in the browser** (`buildListRows`) over every issue
    loaded by one `GET /api/issues`

  That won't scale to 10,000 items, and it can't share filters with other views.
- **`/boards`:** grouped by the three statuses, with optional assignee swimlanes. There's
  no reordering on the board and no board filters.
- **Installed:** TreeGrid and Dropdowns. Grid isn't.
- There's no table view and there are no saved views.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| V1 | New dependency | Only `@syncfusion/ej2-react-grids`, pinned to **`^35.2`** (TreeGrid and Dropdowns are installed already). Approved here. |
| V2 | Filter model | One shared filter object: `AND`/`OR` groups of conditions (`field op value`) over built-in and custom fields. Operators per type: is, is not, contains, before, after, within N days, is empty, is me. Quick filters: "My items", "Due this week", "Overdue", "Done in the last 7 days". It's serialised in the URL and evaluated **on the server** into parameterised Drizzle queries. |
| V3 | Filtering a tree | Matches show **with their ancestors** (greyed), so context is kept. An option shows matches as a flat list instead. |
| V4 | Saved views | Per project, with a type (list, board, table, timeline, calendar), name, filters, sort, group by, visible columns and widths, and expanded state. Views are **shared** (everyone sees them) or **personal**. Each project starts with List, Board and Table views. The last view you used is remembered per project. |
| V5 | Sorting in a tree | Sorting applies **among siblings**, so the hierarchy is kept. "Manual" (rank) is the default and the only order in which drag-to-reorder is enabled. |
| V6 | Inline editing | Uses the brief 04 `FieldEditor` components in cells, with the same `PATCH` API, optimistic updates and rollback, and activity written. |
| V7 | Scale | Load children on expand (`subtree` and `children` APIs from brief 02), plus virtual scrolling. Target: a 10,000-item, 8-level project opens in under 2 s and scrolls smoothly. |

## Phase 1: Query engine and saved views

- **Server:**
  - a filter, sort and group compiler (V2, V5) from the filter object to Drizzle, with zod
    validation and unknown fields refused
  - an endpoint `POST /api/projects/:id/query` returning items, ancestors for tree context
    (V3), total counts and group counts
  - extensive tests: every operator per field type, nested groups, "is me", empty values,
    custom fields, and injection attempts in values (bound, never concatenated)
- **Saved views:** a `saved_view` table plus CRUD, per V4.
- **UI:**
  - a project view bar with tabs, add view, rename, duplicate, delete, and personal or
    shared
  - a filter builder (Syncfusion Dropdowns), quick filters, sort and group pickers
  - the URL holds the view id plus unsaved changes, with "Save" and "Save as new"
- **Acceptance:** opening a URL reproduces the exact view, and filters behave identically
  in every view type.

## Phase 2: List view on the shared engine

Upgrade the existing `/list`; don't rebuild it. Keep everything it does today: inline
editing, drag plus Move up/down and Move to…, quick add, the column chooser, the expansion
memory, edited rows staying visible, bulk edit, the keyboard map, and `ListTree.tsx` as the
only TreeGrid import, with `fakeListTree` in tests.

- **Query on the server.** Replace the browser-side filtering in `buildListRows` with the
  Phase 1 query endpoint, and **load children on expand** (brief 02's subtree and children
  APIs), so a 10,000-item, 8-level project meets V7. Translate today's URL filters to the
  new filter object, so old links still work.
- **Sections** (brief 01) as collapsible header rows. Drag between sections. Quick add per
  section.
- **Workflow statuses** (brief 03) and **custom field columns** (brief 04), with roll-up
  columns for number, estimate and duration fields.
- **Bulk actions** extended to custom fields, move to a section, and add to a project,
  through the existing bulk endpoint (still transactional, capped at 500).
- **Saved views:** the list becomes a view type in the view bar (filters, sort, columns,
  widths and expansion stored per view).
- **Acceptance:**
  - A synthetic 8-level, 10,000-item tree meets V7.
  - Old list URLs open the same results.
  - Every existing list test still passes, and filtering keeps ancestors (V3).

## Phase 3: Board upgrades

- **Board view type** inside the view bar:
  - group columns by status (the workflow's order) **or any single-select or person
    field**
  - swimlanes by any single-select, person or "parent" (an Epic swimlane)
  - cards order by rank within a column, with **drag-to-reorder** (not possible today),
    through the move API
  - **board filters** from the shared engine (not possible today)
  - WIP limit per column, warning only
- Moving a card between columns updates the grouped field. Transition rules apply when
  grouped by status (brief 03).
- **Card settings:** choose which fields show on cards.
- **Acceptance:**
  - Grouping by a custom single-select field works end to end.
  - Transition refusals show the reason.
  - The Kanban gotchas in the README still hold.

## Phase 4: Table view and summaries

- **Syncfusion Grid:**
  - flat rows (all items, or top-level only), grouped by section or any field, with
    collapsible groups
  - a spreadsheet feel: arrow-key navigation, Enter to edit, type to replace, copy and
    paste of a cell value into another cell of the same field type
  - column summaries per group and in total (brief 04 F6: sum, average, count, distribution
    bars for selects)
  - freeze the first column
  - resize, reorder, hide
- **Export** the current view to CSV, with the server generating it from the same query
  (no new dependency).
- **Acceptance:**
  - Summaries match server aggregates for the same filter.
  - Keyboard-only editing works.
  - The CSV export round-trips with brief 10's import.

## Out of scope

Timeline and calendar (brief 07). Dashboards (brief 11). Real-time sync between open
browsers.
