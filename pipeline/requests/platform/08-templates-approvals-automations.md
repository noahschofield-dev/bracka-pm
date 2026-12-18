# 08: Templates, approvals and automations

Read `00-roadmap.md` first. Needs brief 05.

## Goal

Stop rebuilding the same structures by hand. Deep plans repeat the same shape
dozens of times, for example a review item with one approval subtask per reviewer. That's three features:

- **Templates:** an item, or a whole project, with its subtree, fields and relative dates,
  reusable in one click (as in Asana and monday).
- **Approvals:** a real approval item type with Approve, Request changes and Reject per
  reviewer, as Asana does it, in place of "a subtask named after a person".
- **Automations:** "when X happens, do Y" rules per project, as in monday and Jira
  Automation.

## Today

Nothing reusable. Status changes, assignments and creation happen by hand. Brief 05
writes activity and notification rows, and these features reuse both.

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| A1 | Template scope | **Item templates** (an item plus its subtree) and **project templates** (sections, items, fields, workflow and scheme references, saved views). Stored as JSON snapshots, so later edits to the source don't change the template. |
| A2 | Dates in templates | Stored **relative**: each item's start and due are an offset in days from the template's anchor date. Applying asks for the anchor date (default today) and shifts everything. |
| A3 | People in templates | Assignees are kept, or replaced by **roles** ("Reviewer 1", "Designer") that you fill in when applying. |
| A4 | Approval model | A built-in **Approval** behaviour you can switch on for any type (default type "Approval" added to every scheme as an opt-in). An approval item has **reviewers** (people), and each gives a **decision**: pending, approved, changes requested or rejected, with an optional comment. Overall status: rejected if anyone rejected; changes requested if anyone asked for changes; approved when **all** approved (or **any one**, a per-item option); otherwise pending. It maps to the workflow's categories: approved = done. |
| A5 | Automation triggers | Item created; status changed (to or from a given status or category); a field changed (to a value); assigned; due date approaching (N days, checked by an in-process scheduler); all children done; approval decided; moved to a section. |
| A6 | Automation actions | Set a field, status, assignee or priority; move to a section or project; create an item or a subtask from a template; add a comment; notify people or watchers (in-app); add or remove watchers. Conditions can filter on any field (using the brief 06 filter model). |
| A7 | Safety | Automations run on the server inside the triggering transaction, or straight after it, for the scheduler. Each rule run is recorded (an audit log per rule). A run depth limit of 5 stops loops (rule A triggers rule B triggers rule A). Automation changes write activity as "Automation: <rule name>". A failing rule never blocks the user's change: the failure is logged and shown on the rule. |
| A8 | Recurring items | A "Repeat" setting on an item (daily, weekly on chosen days, monthly on a day, every N days after completion) creates the next occurrence when the current one is done, or on schedule. |

## Phase 1: Templates

- **Schema:** a `template` table (kind item or project, name, description, snapshot JSON,
  roles).
- **API:**
  - save an item (with its subtree) or a project as a template
  - list templates
  - preview: counts and depth
  - apply, with anchor date, role mapping, target project, parent and section; all in one
    transaction under `withHierarchyLock`
  - the scheme rules are checked against the target, and refusals come back with
    conflicts (for example a type missing from the target scheme), offering a type mapping
- **UI:**
  - "Save as template" on items and projects
  - "Create from template" in the create dialog and the list view's quick add
  - "New project from template"
  - a template gallery under settings
- **Acceptance:**
  - Applying a synthetic 4-level template with 20 items and relative dates reproduces the
    structure exactly with shifted dates.
  - A template applies across schemes after mapping.
- **Recurring items** (A8): `repeat_rule` on the item, plus creation on completion, with
  tests.

## Phase 2: Approvals

- **Schema:** an "approval" behaviour flag on `issue_type`, plus `approval_reviewer`
  (item, user, decision, comment, decided at).
- **Rules:** A4 status computation on the server. Only the reviewer can record their own
  decision. Changing the reviewers resets pending decisions only.
- **UI:**
  - approval items show reviewer chips with their decisions
  - the reviewer sees Approve, Request changes and Reject buttons (with an optional
    comment) in the details panel
  - the list and board show the overall approval state
  - "Request approval" quick action on any item creates an approval child, from a template
    if one is chosen
- **Notifications** (rows from brief 05) go to reviewers when requested and to the
  requester when decided.
- **Acceptance:**
  - Every combination of decisions gives the right overall status under both the "all" and
    "any" options.
  - A decision writes activity and moves the status category correctly.

## Phase 3: Automations

- **Schema:** `automation_rule` (project, name, enabled, trigger JSON, conditions JSON,
  actions JSON), plus `automation_run` (rule, item, result, error, timestamp).
- **Engine:** a server module with triggers wired into the shared activity helper (brief
  05), so every write path fires them. The A7 safety rules apply. An in-process daily and
  hourly scheduler handles "due approaching" and recurring items: no external service, and
  it survives restarts by checking persisted next-run times.
- **UI:**
  - a rule builder per project: "When [trigger] and [conditions] then [actions]", using
    plain-language sentences and Syncfusion Dropdowns
  - ready-made recipes ("When status is Done, move to section Completed"; "When all
    subtasks are done, set parent to In review"; "When due in 2 days, notify the
    assignee")
  - a run log, plus enable and disable
- **Acceptance:**
  - Every trigger and action has a server test.
  - A loop between two rules stops at depth 5 with a logged error.
  - A failing action doesn't block the user's write.

## Out of scope

Webhooks or integrations with outside services (each would be a new external service).
Email actions. Scripted (code) automations.
