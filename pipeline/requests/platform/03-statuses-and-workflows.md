# 03: Statuses and workflows

Read `00-roadmap.md` first. Needs brief 01.

## Goal

Every project gets its own statuses, like Jira workflows and monday status columns:
"Backlog, Ready, In review, Blocked, Done" for one team, "Draft, In review,
Approved, Published" for another. Each status has a **category** (To do, In progress, Done),
so roll-ups, progress and "completed" mean the same thing everywhere. Optional **transition
rules** cover teams that want Jira-style control. Completion is time-stamped, because imported
plans carry completion dates.

## Today

`issue.status` is a Postgres enum (`todo`, `in_progress`, `done`) from `shared/issue.ts`.
The board builds one column per status. Roll-ups count `done`. There's no completed-at
timestamp.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| S1 | Where statuses live | A **workflow** (a list of statuses plus optional transitions) is assigned to each project, and workflows can be shared, mirroring hierarchy schemes. The migration creates a workflow "Default" with To do, In progress and Done, mapped from the enum, and assigns it to every project. Then it moves `issue.status` to a `status_id` foreign key. The old enum column is kept until the data is verified, and dropped in a later migration only with approval. |
| S2 | Categories | Exactly three: **to do**, **in progress**, **done**. A workflow needs at least one status in each of to do and done. Each status has a name, a category, a colour and a position. |
| S3 | Transitions | Off by default ("any status to any status"). When on, only listed transitions are allowed. The server enforces them on `PATCH`, board drags, bulk edits and imports (imports may bypass them with an explicit flag, recorded in activity). |
| S4 | Completed at | Set when an item enters a done-category status, and cleared when it leaves one. The migration backfills `updated_at` for items already done. Imports can set it explicitly (brief 10). |
| S5 | Roll-ups and progress | Count by **category**: done ÷ total descendants. This replaces the literal `done` status everywhere. |
| S6 | Deleting a status | Refused while items use it, unless a replacement status in the same workflow is chosen, in which case items move in one transaction. |
| S7 | Per type | Out of scope. One workflow per project, as in Jira's simplified workflows. |

## Phase 1: Workflows and custom statuses

- **Schema:**
  - `workflow`
  - `workflow_status` (workflow, name, category, colour, position)
  - `project.workflow_id`
  - `issue.status_id`
  - `issue.completed_at`
  - the migration follows S1 and S4
- **API:**
  - `/api/workflows`: CRUD, plus statuses (create, rename, recolour, recategorise, reorder,
    delete-with-replacement per S6)
  - issue routes accept `statusId`, and validate it against the item's project workflow
  - `shared/` gets status types, and `ISSUE_STATUSES` is retired (with every use updated)
- **UI:**
  - workflow settings (with the same editor patterns and `ConflictAlert` as the hierarchy
    page)
  - a project settings workflow picker, with a status-mapping wizard when switching a
    project that has items
  - board columns come from the project's workflow, in its order, with colour plus name
- **Acceptance:**
  - Existing items keep their status.
  - Board drags write `status_id`.
  - Roll-ups count by category.
  - `completed_at` is set and cleared correctly, including through the move and bulk paths.

## Phase 2: Transitions

- **Schema:** `workflow_transition` (from status, to status), plus an "enforce
  transitions" flag on the workflow.
- **Rules:** a server check used by every path that changes status (S3). The board shows
  which columns are allowed while dragging, and refuses others with the reason.
- **UI:** a transition matrix editor (a table of from × to checkboxes) that works by
  keyboard. The details panel's status picker only lists allowed targets.
- **Acceptance:** with enforcement on, forbidden moves are refused on every path. With it
  off, anything goes. Tests cover the board, `PATCH`, bulk and import paths.

## Out of scope

Different workflows per type. Conditions, validators and post-functions on transitions
(automations in brief 08 cover "when status changes, do X").
