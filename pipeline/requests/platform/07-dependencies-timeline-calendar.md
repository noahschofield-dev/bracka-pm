# 07: Dependencies, timeline and calendar

Read `00-roadmap.md` first. Needs brief 06.

## Goal

Plan work over time:

- **Dependencies** between items: blocks, relates to, duplicates. Asana exports carry these
  as "Blocked by" and "Blocking" columns.
- **Timeline:** a Gantt view, like Jira Plans or monday's timeline. Bars from start to due
  date, hierarchy rows, dependency arrows, and drag to reschedule.
- **Calendar:** items on their due dates, or as spans from start to due, with drag to
  reschedule.

## Today

There are no links between items. Start and due dates exist (date-only; helpers in
`shared/dates.ts`, with a due ≥ start check). Syncfusion Calendars is installed, but Gantt and
Schedule aren't.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| T1 | Link types | **Blocks / is blocked by** (directed), **relates to**, and **duplicates / is duplicated by**. Links can cross projects. Each pair is stored once with a direction, plus a uniqueness constraint. |
| T2 | Cycles | Refused for "blocks" (a blocking cycle is an error, returned with the chain in the message). Allowed for the other types. |
| T3 | Scheduling | **Warn, don't auto-move.** An item that starts before a blocker is due is flagged in the timeline, list and details. There's no automatic rescheduling, although an optional "shift dependents" prompt appears when you drag a blocker later. Applying it is the user's choice, in one transaction. |
| T4 | Undated items in the timeline | Listed in an "Unscheduled" group, and dragging one onto the chart sets its dates. Items with only a due date show as a milestone diamond, or a one-day bar where the type is a task. |
| T5 | Parent bars | A parent's bar can be **its own dates** or **rolled up** from its children (the earliest start to the latest due), as a per-view toggle. Rolled-up bars are read-only. |
| T6 | New dependencies | `@syncfusion/ej2-react-gantt` and `ej2-react-schedule`, pinned to `^35.2`. Approved here. |
| T7 | Dates | Date-only everywhere (no time zones). Weekends are shaded, but working days aren't modelled in this brief. |

## Phase 1: Dependencies

- **Schema:** `issue_link` (source, target, type), per T1.
- **Rules:** server checks for self-links, duplicates and blocking cycles (T2, with a
  recursive check or the path columns), with `ApiErrorBody` messages.
- **API:** link create and delete, list links for an item, and `blocked` / `blocking`
  counts in item payloads.
- **UI:**
  - a details panel "Links" section: add a link (type plus searchable item picker),
    remove, grouped by type, with status shown
  - a blocked indicator (icon plus text) in the list, board and table, with a filter for
    "Is blocked"
- **Activity:** link changes recorded on both items.
- **Acceptance:** cycles are refused with the chain, links show on both ends, and the
  filters work in every view.

## Phase 2: Timeline (Gantt)

- **Timeline view type** in the brief 06 view bar, using Syncfusion Gantt:
  - hierarchy rows (sections and the item tree)
  - zoom by day, week, month or quarter
  - a today line
  - bars coloured by status category or by any select field
  - dependency arrows for "blocks"
  - T3 warnings
  - the T4 "Unscheduled" group
  - the T5 parent-bar toggle
- **Editing:** drag or resize bars to change dates, drag to create a "blocks" link between
  bars, and an inline editor on double-click or Enter. Saves through the existing APIs,
  with activity written.
- **Keyboard:** row navigation, and Alt+arrow to shift a selected item's dates by a day or a
  week.
- Uses the shared query engine (filters, saved views).
- **Acceptance:**
  - A synthetic 500-item plan renders and scrolls smoothly.
  - Date changes made in the Gantt show up in every view.
  - Blocking warnings match the server's flags.

## Phase 3: Calendar

- **Calendar view type**, using Syncfusion Schedule: month, week and agenda layouts.
  - Items appear on their due date, or span start to due (a toggle), coloured like the
    timeline.
  - Drag to move dates, resize spans, and click an empty day to quick-create with that due
    date.
  - Uses the shared filters and saved views.
- **"My calendar":** a cross-project personal calendar of assigned items. Brief 11's home
  page links to it.
- **Acceptance:** dates round-trip without day shifts in UTC−5 and UTC+10, and keyboard
  navigation works between days and items.

## Out of scope

Working-day calendars and holidays. Auto-scheduling and critical-path analysis.
Baselines. Sprints (a possible future brief).
