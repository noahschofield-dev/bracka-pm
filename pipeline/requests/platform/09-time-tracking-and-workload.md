# 09: Time tracking and workload

Read `00-roadmap.md` first. Needs brief 05 (and 04 for estimates).

## Goal

Know where time goes and who's overloaded. Jira has work logs, monday has time tracking and
workload views, and Asana has actual time. Imported plans often carry logged time as
`h:mm`, plus hour counts in number fields.

## Today

`estimate` already exists (0–9999). Brief 04 adds its unit (points or hours per project) and a duration custom-field type.
There are no time logs.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| W1 | Time entries | `time_entry`: item, user, date, minutes (a positive integer), optional note, and source (manual, timer, import). Anyone can log time on any item. Only the author can edit or delete their entries. |
| W2 | Timer | One running timer per user, with start and stop recorded on the server, so it survives a reload or a different device. Stopping creates an entry, rounded to the minute. A timer left running more than 12 hours asks you to confirm the time on stop. |
| W3 | Totals | Each item shows **logged** (the sum of its entries) and, through the brief 02 path columns, **logged including subtasks**. If the estimate unit is hours, it also shows **remaining** = estimate − logged (never below 0, with overrun shown). |
| W4 | Workload | Capacity per user (default 40 hours a week, editable). Workload = the estimate in hours of open items assigned, spread evenly across each item's start → due (or placed on the due date when there's no start). Point estimates use a per-project hours-per-point setting, or are counted as items only. |
| W5 | Duration format | Input accepts `1:30`, `1h 30m`, `90m` or `1.5h`. Display is `h:mm`. Storage is minutes. |

## Phase 1: Time entries and timer

- **Schema:** `time_entry`, plus a running-timer row per user.
- **API:** entries CRUD (W1), timer start, stop and status, a parsing helper in `shared/`
  (W5, with tests), and totals in item payloads (W3).
- **UI:**
  - a "Time" section in the details panel: log time (quick input, date, note), list of
    entries, totals
  - a header timer chip, showing the running item and elapsed time, with stop
  - columns in the list and table: logged, logged incl. subtasks, remaining
  - summaries per brief 04 F6
- **Timesheet page:** your week, by day × item, with inline add and edit, and week
  navigation.
- **Acceptance:**
  - Parsing tests cover every format and the invalid ones.
  - Totals roll up correctly through an 8-level synthetic tree.
  - The timer survives a reload.

## Phase 2: Workload

- **Capacity settings** per user.
- **Workload view:** people as rows, weeks (or days) as columns, cells show hours planned
  against capacity, with over-capacity shown by colour **and** an icon or text. Expanding a
  person lists their items, and dragging an item to another person or week reassigns or
  reschedules it (through the existing APIs, with activity written). It's filterable by
  project with the shared filter engine. Syncfusion Grid or Schedule's timeline layout,
  whichever the planner judges fits (no new package beyond those approved in briefs 06 and
  07).
- **Time reports:** logged time by person, project or label over a date range, as a table
  plus a CSV export.
- **Acceptance:** the workload maths matches hand-computed synthetic cases (spans,
  missing start dates, point conversion), and reassigning by drag works with keyboard
  alternatives.

## Out of scope

Billing and invoicing. Approval of timesheets. Integrations with external time trackers.
