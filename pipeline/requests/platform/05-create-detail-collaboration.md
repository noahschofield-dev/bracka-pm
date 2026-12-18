# 05: Create, detail and collaboration

Read `00-roadmap.md` first. Needs briefs 02, 03 and 04.

## Goal

Creating and working on an item should feel like the best of each tool:

- **Jira's create dialog:** type-aware, with every field, "Create another", and a parent
  picker.
- **Asana's task pane:** subtasks inline, everything editable in place, a fast keyboard
  flow.
- **monday's updates feed:** comments, @mentions, activity history and files on every
  item.

## Today (see `00-roadmap.md` §2a)

The old brief's Phase 2 built most of the dialog and panel:

- **Create dialog:** type, summary, rich description, parent filtered by level, assignee,
  reporter, priority, dates, labels, estimate, "Create another", **C**, Ctrl/Cmd+Enter, the
  discard guard, "Add child issue".
- **Details panel:** every field edited in place, a breadcrumb, a children list with
  progress.
- **Sanitizer:** `sanitize-html` and `RichTextView` already exist.

Still missing:

- project, section, workflow status and custom fields in the dialog and panel (briefs 01, 03
  and 04 add the data)
- Asana-style inline subtask editing
- a full-page item view
- comments, activity, attachments and watchers

## Decisions (proposed defaults; confirm at the checkpoint)

| # | Question | Proposed default |
|---|---|---|
| C1 | Rich text | **Reuse** `server/issues/description.ts` (sanitize-html) and `RichTextView` for comments. No new sanitizer. |
| C2 | Comments | Rich text (the same sanitizer), with @mentions of users. The author can edit (marked "edited") or delete (soft delete, "Comment deleted" kept in the thread). |
| C3 | Activity | Every change to an item is recorded: field, old → new, who, when. That covers built-in fields, custom fields, status, parent, project, section and type. It's shown in a combined "All / Comments / History" feed. Imports and automations record their source. |
| C4 | Watchers | Creator, assignee, reporter and mentioned users watch automatically, and anyone can watch or unwatch. Watchers get in-app notifications (brief 11 builds the inbox; this brief writes the notification rows). |
| C5 | Attachments | Files are stored **on local disk** in a configured folder (`UPLOAD_DIR`, git-ignored, never under `public/`), served only through an authenticated route with `Content-Disposition` and a sniffed type allowlist. Max 25 MB each. There's no cloud storage (that would be a new external service). |
| C6 | Draft safety | The create dialog asks before discarding typed input. Inline edits save on blur or Enter, and Esc cancels. Failures roll back with a message. |

## Phase 1: Finish the create dialog and detail panel

- **Create dialog** (extend `CreateIssueModal` and the `fields/` pickers; don't rebuild):
  - **Project** (defaults to the current one)
  - **Section** (top-level items)
  - **Status** from the project's workflow (default: the first to-do status)
  - **the project's custom fields** through `FieldEditor` from brief 04, required ones
    first
  - the type list and parent filter follow the project's **scheme mode** from brief 02
    (strict, flexible or free)
  - "Create another" also keeps project and section
  - **C** works on every page with a project context, not only the Board
- **Details panel:**
  - **Status** lists only the allowed transitions (brief 03)
  - custom fields edited in place
  - **Projects** membership with add and remove (brief 01)
  - convert actions (brief 02 H7)
  - scheme depth labels in the breadcrumb
- **Asana-style subtasks** in the panel's children list:
  - a status checkbox per child (done or to-do category)
  - drag and keyboard reordering (the move API)
  - quick-add rows: Enter adds the next one; Tab indents to make it a child of the row
    above, where the scheme allows; Shift+Tab outdents
- **Full-page view** at `/p/:projectKey/:issueKey`, sharing one component with the panel,
  plus a copy-link button.
- **Acceptance:**
  - Web tests (using `fakeFields`) cover project and section defaults, scheme-aware parent
    filtering, and subtask quick-add with Tab and Shift+Tab.
  - Existing dialog and panel behaviour and tests keep passing.

## Phase 2: Comments, activity, watchers and attachments

- **Schema:** `comment`, `activity`, `watcher`, `notification` (rows only), `attachment`.
- **API:**
  - comments CRUD, with mentions parsed on the server and the body sanitized with the
    existing description sanitizer
  - a combined feed endpoint, paginated
  - watch and unwatch
  - attachment upload (multipart, size and type checked), download (authenticated, with
    `Content-Disposition: attachment` for anything not an image), and delete
- **Activity hooks:** every route that changes an item writes activity in the same
  transaction (C3), with one helper so later briefs reuse it.
- **UI:**
  - a feed tab in the detail panel: comment composer (RichTextEditor with @mention
    suggestions), activity entries ("Sam changed Due from Feb 2 to Feb 9"), files with
    drag-and-drop upload and previews for images
- **Acceptance:**
  - Activity is complete for every field type and path (`PATCH`, move, bulk, board drag).
  - Mentions create watchers and notification rows.
  - Download is refused without a session.
  - Upload refuses oversized files and disallowed types.
  - The README documents `UPLOAD_DIR` and backups.

## Out of scope

Real-time presence and collaborative editing. Emoji reactions. Email notifications (that
would be a new external service).
