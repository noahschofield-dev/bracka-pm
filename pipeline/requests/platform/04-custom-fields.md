# 04: Custom fields

Read `00-roadmap.md` first. Needs briefs 01 and 03.

## Goal

monday.com's columns, Jira's custom fields and Asana's fields in one model. Teams add the
fields they track, and every view can show, edit, filter, sort, group and summarise them.
A deep Asana-style plan alone needs:

- **single-selects** for stages and approval state
- **multi-selects** for audiences or segments
- a **number** for hours
- a **duration** for logged time

The built-in fields (assignee, reporter, priority, start and due dates, labels, estimate)
already exist. This brief adds everything custom on top, plus the small gaps around the
built-in ones.

## Today (see `00-roadmap.md` §2a)

- **Built-in fields exist:** assignee, reporter, priority, start and due date (with a due ≥
  start check constraint), estimate (0–9999, no unit), and labels (`label` and
  `issue_label`, with no rename, recolour or delete).
- **Pickers:** `src/features/issues/fields/`.
- **Roll-ups:** `computeRollups` and `getRollups` already sum estimates.
- There are no custom fields.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| F1 | Gaps in built-in fields | **Estimate unit** per project (points or hours, default points). **Label management:** rename, recolour, merge two labels, delete (removes it from items after confirmation). The due ≥ start constraint stays. |
| F2 | Custom field types | Text, long text, number (with decimals 0–4 and an optional unit), currency (integer minor units plus a currency code), single-select, multi-select, date, person (one or many), checkbox, URL, email, duration (stored in minutes, shown as `h:mm`), rating (1–5), and formula (phase 3). |
| F3 | Where fields apply | Fields are defined once (globally, ready for workspaces later) and **added to projects**. A field can be required per project, and can be limited to certain types (for example an approval-state field only on Approval items). |
| F4 | Storage | `custom_field` (key, name, type, config JSON), `custom_field_option` (for selects: label, colour, position), `project_field` (project, field, required, type filter, position), and `issue_field_value` (issue, field, typed value columns: `text`, `number`, `date`, `bool`, `json`, plus a join table for multi-select and people). Values are indexed so filters stay fast at 10,000 items. |
| F5 | Validation | The server validates every value against the field's type and config. Option ids must belong to the field, and required fields are enforced on create and edit. Values of a field removed from a project are **kept but hidden**, and come back if the field is re-added. Nothing is deleted. |
| F6 | Roll-ups and summaries | Number, currency, duration and estimate fields can **roll up** to parents (sum) and **summarise** in views (sum, average, min, max, count). Selects summarise as a distribution bar, as monday does. |

## Phase 1: Custom fields, label management and estimate units

- **Built-in gaps** (F1): estimate unit, plus label management in settings, with server
  tests.
- **Schema** (F2–F5), apart from formulas.
- **API:**
  - `/api/fields`: CRUD, plus options CRUD and reordering
  - `/api/projects/:id/fields`: add, remove, require, type filter, reorder
  - issue create, `PATCH` and list include `fields: { [fieldKey]: value }`
  - validation per F5, returning `400 { error, field }`
- **UI:**
  - "Fields" settings: create and edit fields and their options, with colours
  - project settings: choose fields, required, and which types each applies to
  - a generic `FieldEditor` and `FieldValue` component pair per type, living next to the
    existing pickers in `src/features/issues/fields/` and built from them where they fit, with
    matching fakes in `src/test/fakeFields.tsx`
  - the create dialog, the details panel and the list's inline editing all show the
    project's custom fields
  - the list's column chooser offers custom fields as columns
- **Acceptance:**
  - A synthetic project can define a stage (single-select), an approval state
    (single-select), audiences (multi-select), hours (number) and time spent (duration),
    and set them on items.
  - Invalid values are refused.
  - A field removed from a project and re-added gets its values back.

## Phase 2: Formulas, roll-ups and summaries

- **Formula fields:** a small, safe expression language (no `eval`), evaluated on the
  server:
  - arithmetic and comparisons
  - `IF`, `ROUND`, `DAYS(due, today)`, `CONCAT`
  - references to built-in and custom fields of the same item

  Results are typed (number, text, date). Errors show as a value with a reason.
- **Roll-ups** (F6): parents show summed estimates and number, currency and duration fields
  across descendants, using the path columns from brief 02.
- **View summaries endpoint:** `GET /api/projects/:id/summary?fields=…&filter=…` returns
  aggregates for the views in brief 06.
- **Acceptance:**
  - Formula tests cover each function, division by zero, missing values and type errors.
  - Roll-ups match a hand-computed synthetic tree.

## Out of scope

Field-level permissions. Formulas that cross items, other than roll-ups.
