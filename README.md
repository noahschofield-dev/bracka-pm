# pm-app

A project management web app. React + Vite frontend, a small Node API with
email/password authentication, and Postgres running in Docker.

> **Documentation rule:** every change to this project must be documented here
> (and `CLAUDE.md` keeps assistants following that rule). If you add a feature,
> script, env var, table or route, update the relevant section below.

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, SCSS |
| UI components | Our own (see "UI components"). Syncfusion (Community License, Material 3 theme) only for the large ones: board, list and rich text editor |
| Issue board | Syncfusion Kanban (`@syncfusion/ej2-react-kanban`), restyled to match the app |
| Issue list | Syncfusion TreeGrid (`@syncfusion/ej2-react-treegrid`), restyled to match the app |
| Pickers and dates | Our own `Select`, `Combobox`, `TagInput` and `DatePicker` (`src/components/`) |
| Rich text | Syncfusion RichTextEditor (`@syncfusion/ej2-react-richtexteditor`), lazy-loaded |
| HTML sanitizing | `sanitize-html` (server only) |
| Icons | [Phosphor](https://phosphoricons.com) (`@phosphor-icons/react`) |
| API | Node 22+, [Hono](https://hono.dev), run with `tsx` |
| Auth | [Better Auth](https://better-auth.com) (email + password, cookie sessions) |
| Database | Postgres 17 in Docker, accessed with Drizzle ORM |
| Lint | ESLint (flat config, typescript-eslint) |

## Prerequisites

- Node.js 22 or newer
- Docker Desktop (running)

## First-time setup

```bash
npm install
cp .env.example .env.local        # Windows PowerShell: Copy-Item .env.example .env.local
```

Edit `.env.local`:

1. Set `POSTGRES_PASSWORD` and use the same password inside `DATABASE_URL`.
2. Set `BETTER_AUTH_SECRET` to a random string, e.g. `openssl rand -base64 32`
   (PowerShell: `[Convert]::ToBase64String((1..32 | % { Get-Random -Max 256 }))`).
3. Paste your Syncfusion Community License key into `VITE_SYNCFUSION_LICENSE_KEY`.

Then start the database, create the tables, and run the app:

```bash
npm run db:up         # starts Postgres in Docker (port 5433)
npm run db:migrate    # applies SQL migrations from server/db/migrations
npm run dev           # web (http://localhost:5173) + API (http://localhost:3001)
```

Open http://localhost:5173, click **Create one**, register, and you land on the
signed-in placeholder page.

## npm scripts

| Script | What it does |
|---|---|
| `npm run dev` | Runs the web app and the API together |
| `npm run dev:web` | Vite dev server only |
| `npm run dev:server` | API only (`tsx watch`, loads `.env.local`) |
| `npm run build` | Type-checks everything and builds the frontend into `dist/` |
| `npm run lint` | ESLint over the whole project |
| `npm test` | Runs every test once (Vitest). Server tests need Postgres running (`npm run db:up`); see "Testing" |
| `npm run test:watch` | Vitest in watch mode |
| `npm run db:up` / `db:down` | Start / stop the Postgres container (data is kept in a Docker volume) |
| `npm run db:generate` | Create a new SQL migration from changes to `server/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:studio` | Open Drizzle Studio to browse the database |
| `npm run auth:schema` | Regenerate `server/db/auth-schema.ts` from `server/auth.ts` (see "Changing auth config") |

To wipe the database completely (deletes all data in the dev database):

```bash
docker compose --env-file .env.local down -v
npm run db:up
npm run db:migrate
```

Do this whenever you change `POSTGRES_USER`, `POSTGRES_PASSWORD` or `POSTGRES_DB`
after the first start. Postgres only reads those values when it initializes an empty
volume, so otherwise the app fails with `password authentication failed for user`.

## Project structure

```
.
├── docker-compose.yml        Postgres service (host port 5433)
├── drizzle.config.ts         drizzle-kit config (schema + migrations paths)
├── shared/                   Types/constants used by BOTH the API and the frontend (issue.ts, project.ts, hierarchy.ts, workflow.ts, rank.ts, api.ts, richText.ts, dates.ts, user.ts, rollup.ts)
├── eslint.config.js          Browser rules for src/, Node rules for server/
├── vitest.config.ts          Test projects: web (jsdom), shared, server (test database)
├── CLAUDE.md                 Rules for AI assistants
├── .claude/                  Claude Code agents, /pipeline command, settings and guard hook
├── pipeline/                 Pipeline run folders (git-ignored) and requests/ (feature briefs, committed)
├── server/                   Node API (not bundled with the frontend)
│   ├── app.ts                Hono app: mounts auth, issues, projects, hierarchy schemes, workflows, health, example protected route
│   ├── index.ts              Starts the HTTP server for app.ts
│   ├── test/                 Test database setup and API test helpers
│   ├── middleware/requireAuth.ts   Rejects requests without a session (401)
│   ├── routes/issues.ts      Issues API (list, by-key lookup, create, update, bulk update, move, promote, move to project, children, ancestors, subtree)
│   ├── routes/projects.ts    Projects API (list, create, edit, archive, restore, sections, type usage, change scheme, status usage, change workflow)
│   ├── routes/workflows.ts   Workflows API (workflows and their statuses)
│   ├── routes/hierarchy-schemes.ts   Hierarchy schemes API (schemes, levels and issue types)
│   ├── routes/users.ts       GET /api/users (id, name, email for the assignee and reporter pickers)
│   ├── routes/labels.ts      GET /api/labels (every label used so far)
│   ├── issues/               description.ts (rich-text sanitizing), fields.ts (users, date order, labels, bulk label helpers)
│   ├── hierarchy/            rules.ts (the one place hierarchy rules live), schemes.ts (schemes: load, create, copy, rename, delete, type mapping), queries.ts (roll-ups, ancestors, subtrees, all read from each issue's stored `path`), tree.ts (path and depth writes), defaults.ts (default scheme and hierarchy)
│   ├── projects/             rules.ts (archived = read-only, key rules, number allocation, moving a subtree), queries.ts (projects with their sections, key lookup, extra projects of issues), sections.ts (section rules), placements.ts (which projects an issue is in, and its section in each), scheme.ts (switching a project's hierarchy scheme), defaults.ts (the default project BRK and its first section)
│   ├── workflows/            defaults.ts (the workflow "Default" and its three statuses), workflows.ts (load, create, copy, rename, delete, status rules, mapping and replacing statuses, the completed-date rule), transitions.ts (the allowed moves between statuses and the check for a status change)
│   ├── auth.ts               Better Auth configuration
│   ├── env.ts                Reads and validates server env vars
│   └── db/
│       ├── index.ts          pg Pool + Drizzle instance
│       ├── schema.ts         Schema entry point: re-exports every table file
│       ├── issue-schema.ts   The `issue`, `issue_key_alias` and `issue_project` tables
│       ├── workflow-schema.ts The `workflow`, `workflow_status` and `workflow_transition` tables and the `status_category` enum
│       ├── hierarchy-schema.ts   The `hierarchy_scheme`, `hierarchy_level` and `issue_type` tables
│       ├── project-schema.ts The `project`, `project_key_alias` and `project_section` tables
│       ├── label-schema.ts   The `label` and `issue_label` tables
│       ├── auth-schema.ts    GENERATED auth tables (user, session, account, verification)
│       └── migrations/       SQL migrations (commit these)
└── src/                      React frontend
    ├── main.tsx              Registers Syncfusion license, mounts the app
    ├── App.tsx               Routes (public, protected, inside Layout)
    ├── lib/auth-client.ts    Better Auth client (useSession, signIn, signUp, signOut)
    ├── lib/api.ts            apiRequest + ApiError (keeps the `field` and `conflicts` of an error body)
    ├── auth/ProtectedRoute.tsx   Redirects to /login when signed out
    ├── hooks/useModalFocus.ts    Focus handling for Modal and SidePanel
    ├── hooks/useNativeKeyDown.ts   A keydown listener on the element itself, so the pickers also work inside list cells
    ├── hooks/useKeyboardShortcut.ts   Single-key shortcuts that ignore typing in fields (the C shortcut)
    ├── features/issues/      api.ts, useIssues (state, optimistic updates, move, bulk, projects and sections), useIssueLookups (hierarchy schemes, people and labels for the issue pages), CreateIssueModal, IssueDetailsPanel, IssueProjects (the panel's Projects section), RichTextView, EditableText
    ├── features/issues/fields/   The issue pickers (thin wrappers around `components/Select` and `components/DatePicker`) and the Syncfusion rich text editor (the only place it's imported). `MultiOptionSelect` is the checkbox multi-select the List filters use
    ├── features/list/       The List page: listQuery (search, filters, sort and the URL), listRows (the tree rows), listDrop (what a drop means), listColumns and listPrefs (columns and expansion per user), listStore (state shared with the cells), cells/ (inline editors, row menu, quick add), ListTree (the only TreeGrid importer), ListToolbar, ColumnsMenu, BulkBar, BulkEditModal
    ├── features/projects/    Projects: api.ts, ProjectsProvider and projectsContext (the list and the current project), ProjectRoute (/p/:projectKey), LegacyProjectRedirect, ProjectSwitcher, ProjectModal, ChangeSchemeModal, SectionModal and DeleteSectionModal (the Sections page dialogs), placement.ts (an issue's rank and section in one project), projectPrefs (last-used project), useNavProject
    ├── features/users/       api.ts (GET /api/users)
    ├── features/preferences/ palettes.ts (the list of colour palettes; read, save and apply the chosen one)
    ├── features/workflows/   Workflows: api.ts, workflows.ts (look up statuses and columns), WorkflowEditor (one workflow), WorkflowModal, StatusModal, TransitionsModal (the transitions matrix), DeleteStatusModal, StatusMappingFields (choose a status in the new workflow, used when switching or moving), StatusBadge
    ├── features/hierarchy/   Hierarchy schemes: HierarchyEditor (one scheme), SchemeModal, LevelModal, IssueTypeModal, TypeMappingFields (choose a type in the new scheme, used when switching or moving), schemes.ts (find an issue's or project's scheme), IconColorFields (icon and color pickers, also used by ProjectModal), ConflictAlert, IssueTypeIcon
    ├── components/
    │   ├── Layout/           Signed-in frame: Header + SideNav + routed page
    │   ├── Header/           Top bar: menu toggle, BRACKA wordmark, user menu (preferences, sign out)
    │   ├── SideNav/          Left navigation with the project switcher (items in SideNavData.tsx)
    │   ├── PageHeader/       Page title row with optional action buttons
    │   ├── Buttons/          PageButton (primary / secondary / tertiary / danger)
    │   ├── Modal/            Centered dialog over a dimmed page
    │   ├── SidePanel/        Docked right panel that squeezes the page
    │   ├── FormField/        Label + error wrapper and the `.form-control` input style
    │   ├── Select/           Our dropdowns: Select (one or many fixed choices), Combobox (searchable), TagInput (chips)
    │   ├── DatePicker/       Date box with a calendar; dateMath.ts holds its date helpers
    │   ├── Popover/          The floating box the pickers open (placed under or above the control, on <body>)
    │   ├── UserAvatar/       Circle with a user's initials
    │   └── KanbanBoard/      Syncfusion Kanban + our style overrides, card template and SwimlaneHeader (the lane name template)
    ├── pages/                LoginPage, RegisterPage, HomePage, BoardPage, ListPage, ProjectsPage, SectionsPage, HierarchySchemesPage, IssueHierarchyPage (one scheme's editor), WorkflowsPage, WorkflowPage (one workflow's editor), PreferencesPage (colour palette)
    ├── test/setup.ts         Testing Library setup for frontend tests
    └── styles/               _tokens.scss (variables), _palettes.scss (the colours of each palette), global.scss (base styles)
```

## Environment variables

All live in `.env.local` (git-ignored). `.env.example` is the template.

| Variable | Used by | Purpose |
|---|---|---|
| `VITE_SYNCFUSION_LICENSE_KEY` | Frontend | Syncfusion Community License key |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | docker compose | Database container settings (defaults `pm` / `pm` / `pm` / `5433`) |
| `DATABASE_URL` | API, drizzle-kit | Postgres connection string. Must match the values above |
| `BETTER_AUTH_SECRET` | API | Signs/encrypts auth data. Required. Keep secret, never change it casually (it invalidates sessions) |
| `CLIENT_ORIGIN` | API | Origin the browser loads the app from (default `http://localhost:5173`). Used as the auth base URL and trusted origin |
| `SERVER_PORT` | API | API port (default `3001`) |

## How authentication works

- **Sign-up / sign-in** use email + password (minimum 8 characters). Passwords are hashed
  by Better Auth; plain passwords are never stored.
- A successful sign-in sets an **httpOnly session cookie** (`better-auth.session_token`).
  JavaScript cannot read it, and no token is kept in `localStorage`.
- The browser only talks to one origin. In development Vite proxies `/api/*` to the
  API server (`vite.config.ts`), so cookies are same-origin and CORS is not needed.
- Better Auth's endpoints are served under `/api/auth/*` (for example
  `POST /api/auth/sign-up/email`, `POST /api/auth/sign-in/email`,
  `POST /api/auth/sign-out`, `GET /api/auth/get-session`).
- **Email verification and password reset are intentionally not enabled yet.**
  `emailVerified` stays `false` and nobody is emailed.

### Protecting things

Frontend: put routes inside the `ProtectedRoute` element in `src/App.tsx`. Read the
current user with `useSession()` from `src/lib/auth-client.ts`.

API: check the session at the top of the handler (see `/api/me` in `server/index.ts`):

```ts
const session = await auth.api.getSession({ headers: c.req.raw.headers })
if (!session) return c.json({ error: 'Unauthorized' }, 401)
```

### Changing auth config

If you add Better Auth plugins or fields in `server/auth.ts`, the tables may change:

1. `npm run auth:schema` (regenerates `server/db/auth-schema.ts`; downloads the Better Auth CLI on demand)
2. `npm run db:generate`
3. `npm run db:migrate`

Do not hand-edit `auth-schema.ts`; it is overwritten. Put your own tables in new files
under `server/db/` and re-export them from `server/db/schema.ts`.

## Database workflow

1. Edit tables in `server/db/schema.ts` (or files it exports).
2. `npm run db:generate` creates a migration in `server/db/migrations/`.
3. `npm run db:migrate` applies it.
4. Commit the migration files.

`drizzle.config.ts` loads `.env.local` itself (drizzle-kit does not read env files on
its own), so `db:generate`, `db:migrate` and `db:studio` work without exporting
anything. If `DATABASE_URL` is missing it stops with a clear error.

**Custom data migrations.** drizzle-kit can't generate `INSERT` or `UPDATE` statements. To seed or
backfill data, run `npm run db:generate -- --custom --name=<name>`: it creates an empty migration
(with its journal and snapshot entries) that you fill with hand-written SQL. Use this only for
non-destructive seeding or backfilling, and only with the owner's approval. Generated DDL
(`CREATE`, `ALTER`) is still never edited by hand. Example: `0003_seed_default_hierarchy.sql`.
When a new column must be `NOT NULL` on a table that already has rows, do it in three steps:
generate the column as nullable, backfill it in a custom migration, then add `.notNull()` and
generate again. A `NOT NULL` column with a safe default (like `issue.depth` and `issue.path`) can skip the nullable step: add
it with its default, then backfill the rows where the default is wrong.

Postgres is exposed on `localhost:5433` (not 5432, to avoid clashing with a local
Postgres). Connect with any client using the credentials in `.env.local`.

## UI components

These are our own components (ported from the `relay` project), styled with the
tokens in `_tokens.scss`. Each has a plain `.scss` file next to it using BEM-style class names.

- **Layout** (`components/Layout`): wraps every signed-in page. Add a page by putting its
  `<Route>` inside the `<Route element={<Layout />}>` block in `src/App.tsx`, and add a
  nav entry in `components/SideNav/SideNavData.tsx`. The side nav collapses with the
  header's menu button.
- **Header**: shows the BRACKA wordmark and a user menu (initials button, email, Preferences, Sign out).
  Change the name/icon in `Header.tsx` and the `<title>` in `index.html`.
- **PageHeader**: `<PageHeader title="Projects" actions={<PageButton ... />} />`. Every page
  should start with one.
- **PageButton**: `<PageButton title="Save" icon={<Icon />} variant="primary|secondary|tertiary|danger" />`.
  Accepts normal button props (`onClick`, `disabled`, `type`). For an icon-only button, omit
  `title` and pass `aria-label`.
- **Modal**: a centered dialog floating over a dimmed page, like Jira's "Create issue". Use it
  for short tasks that need the person's full attention (forms, confirmations).

  ```tsx
  <Modal open={open} onClose={() => setOpen(false)} title="Create issue"
         footer={<PageButton title="Create" />}>
    ...content...
  </Modal>
  ```

  Optional props: `header` (replaces the default header), `width` (px or CSS size, default 560),
  `closeOnBackdrop` (default true), `className`. It renders into `document.body`, stays mounted
  while closed (so it can animate) and is hidden from Tab and screen readers when closed. While
  open, focus moves into it, Tab stays inside it, Escape closes it, and focus returns to the
  button that opened it (`hooks/useModalFocus.ts`).

- **SidePanel**: a panel docked on the right of the page area. It sits in the same row as the
  page and **squeezes the page narrower** instead of floating over it, and the page stays
  usable while it is open. Use it for details or editing next to a list or board.

  ```tsx
  <SidePanel open={open} onClose={() => setOpen(false)} title="Details"
             footer={<PageButton title="Save" />}>
    ...content...
  </SidePanel>
  ```

  Optional props: `header`, `width` (px, default 420; never more than 60% of the window),
  `borderColor`, `className`. How it works: `Layout` has a row with `<main>` (the page) and an
  empty "panel slot" next to it (`Layout/SidePanelSlot.ts` provides it by context). SidePanel
  renders into that slot, so **it only works on pages inside `Layout`**. The slot animates its
  width from 0, and `<main>` has `min-width: 0` so it shrinks to fit. It stays mounted while
  closed and is hidden from Tab and screen readers. It is not modal: there is no backdrop, Tab
  is not trapped, and Escape closes it only while focus is inside it.

- **FormField**: `<FormField label="Title" htmlFor="x" error={msg}><input id="x" className="form-control" /></FormField>`.
  Give inputs, textareas and selects the `form-control` class for the standard look.

- **`.visually-hidden`** (`styles/global.scss`): a class for text that screen readers should read but
  people shouldn't see (hidden labels, live-region messages).

Icons come from `@phosphor-icons/react` (import names end in `Icon`, e.g. `HouseIcon`).

## Projects

Every issue belongs to exactly one **project**. A project has a **key** (for example `BRK`) and its own
issue counter, so issues are shown as `<KEY>-<number>`. The migration creates the project **Bracka**
(`BRK`) and moves every existing issue into it with its number unchanged. Any signed-in user can see,
create, edit, archive and restore every project (there are no per-project permissions yet).

**Using it**
- **Projects page** (`/projects`, "PROJECTS" in the side nav): a table of projects with **Create project**,
  **Edit**, **Archive** (asks first) and **Restore**, and a "Show archived" checkbox. A name links to the
  project's board.
- **Project switcher** (top of the side nav): "Project: <name>" opens a list of the active projects and
  "All projects". A link keeps the page you are on (board or list) and drops the query.
- **URLs:** `/p/<KEY>/board`, `/p/<KEY>/list` and `/p/<KEY>/sections` (`/p/<KEY>` opens the board). `/boards` and `/list`
  (query kept) redirect to the last-used project, else the first active one, else `/projects`. A lower-case
  or former key redirects to the current key, keeping the page, query and hash. An unknown key shows
  "There's no project with the key XYZ."
- **Keys:** 2 to 10 characters, `A-Z` and `0-9`, starting with a letter, unique (any letter case is
  accepted and stored upper case). Changing a key renames every issue (`BRK-12` becomes `NEW-12`). The old
  key is kept as an **alias** and still resolves, and **no other project can take a retired key**; its own
  project can take it back.
- **Sections** (see "Sections and items in several projects" below): every project has ordered sections,
  managed on `/p/<KEY>/sections` (the **Sections** link on each row of the Projects page, also for archived
  projects, which show the names only).
- **Numbers** are per project (`project.next_number`, taken under a row lock) and are never reused. The
  first issue in a new project is `OPS-1` while `BRK` keeps counting.
- **Archiving** removes a project from the side nav and the switcher and makes it read-only. It can still be
  opened from the Projects page (a banner says it's archived and offers **Restore**), but the server refuses
  every edit, create, move and bulk change of its issues, and the board and list disable their controls.
  Nothing is ever deleted. A project can't be edited while archived.
- **Move to another project…** (the details panel on the board, and the row menu on the list): moves the
  issue **and all its descendants** to another active project in one transaction. Ranks don't change and the
  subtree gets new numbers (the item gets the lowest). Old keys keep working. A child is always in its
  parent's project, so an item that has a parent is cut from it (the dialog says so first) and lands at the
  top level; use "Make subtask of…" afterwards to re-parent it. Moving back to a former project gives a **new**
  number there; the earlier key stays an alias.
- The Create dialog has a **Project** field (default: the current one; locked in "Add child issue"). Picking
  another project clears Parent and offers that project's issues. After creating in another project, the
  board shows a notice with a link to that board.
- **Hierarchy scheme.** Every project uses one hierarchy scheme (`project.scheme_id`, `Project.schemeId`): the
  levels and issue types its issues use (see "Issue hierarchy"). The Create dialog has a **Hierarchy scheme**
  field (the default scheme is preselected; if the schemes can't be loaded it says so and the default is used).
  For an existing project, the **Hierarchy** button on its row of the Projects page opens a dialog that
  switches the scheme: every type the project's items use must be mapped to a type of the new scheme
  (same-named types are preselected but can be cleared or changed, the rest must be chosen). It applies in one transaction, or is refused with
  the items in the way (a parent link must fit the new scheme's mode, and trees must fit its max depth). Nothing is detached, and items'
  "Updated" dates don't change. An archived project can't switch until it is restored. Issues in an archived
  project can still block a hierarchy change; restore the project to fix them.
- **Workflow.** Every project uses one workflow (`project.workflow_id`, `Project.workflowId`): the statuses its
  issues can have (see "Workflows and statuses"). The Create dialog has a **Workflow** field (the default
  workflow is preselected; if the workflows can't be loaded it says so and the default is used). For an existing
  project, the **Workflow** button on its row of the Projects page switches the workflow: every status the
  project's items use must be mapped to a status of the new workflow (same name and category is preselected,
  else the first status of the same category; it can be changed). It applies in one transaction. An archived
  project can't switch until it is restored. Projects can share a workflow.
- **Moving between workflows.** "Move to another project…" also asks for a status mapping (for the statuses in
  the moved subtree) when the target project uses another workflow, like the type mapping above.
- **Moving between schemes.** "Move to another project…" also asks for a type mapping (for the types in the
  moved subtree) when the target project uses another scheme. An item shown in several projects keeps the
  types and rules of its **home** project everywhere, so the board and list of a project on another scheme show
  its icon and name from the home scheme, and the Type filter tells same-named types apart by scheme name.

**Sections and items in several projects** (phase 2)
- **Sections.** Every project has ordered sections and starts with one, "Untitled section". An item **without a
  parent** (a root item) is in exactly one section of its project. New items go to the project's **first**
  section, whatever it's called. A project always keeps at least one section, two sections may share a name,
  and deleting one always asks which section its work items move to (nothing is deleted; ranks and
  `updatedAt` don't change). The **Sections page** has Add section, Rename, Move up, Move down and Delete (all
  named after the section, moves are announced, delete is disabled for the last section) and an "Open board"
  link.
- **Several projects.** A root item (of any type) can also be added to **other projects** from the **Projects**
  section of the details panel (a Section select per project, **Remove** for the extra ones, and "Add to
  project"). It keeps its one key (`BRK-5` stays `BRK-5` in Operations), its sub-items appear in the other
  project with it, and it has its **own section and order** in each project. The project where it was created
  is its **home**; the home can't be removed (move the item instead). An item that has a parent can't be added
  on its own: the server says to add its root item. An item that is in other projects can't be given a parent
  until it's removed from them.
- **Moving to a project it's already in** makes that project its home: it keeps the section and place it had
  there, gets a new key as in "Move to another project…", and leaves its old home. Its memberships in other
  projects stay.
- **Archiving.** The **home** project decides whether the item itself can be edited, wherever it's viewed (the
  panel says so and disables its fields). Its section, order and membership in another project depend only on
  **that** project being active, so an item can still be removed from, reordered in, and given another section
  in an active project when its home is archived. Adding an item to a project needs both to be active.
- **Section when the parent changes.** An item that gets a parent has no section. One that loses its parent
  takes the section of the root item it was under. One that stays a root item keeps its section, also when
  it's dropped next to an item in another section. Changing an item's order, section or membership in another
  project doesn't change its `updatedAt`; changing its section in its home project does.
- Not built yet: grouping the List by section, dragging cards between section lanes, a Section field in the
  Create dialog, collapsed-lane memory, section colours.

**Saved in your browser** (`localStorage`): `bracka.project.last.<userId>` is the id of the last-used
project (the id, so a key change doesn't lose it).

**Data model**

| Table | Notes |
|---|---|
| `project` | `id`, `name`, `key` (unique), `description`, `icon`, `color`, `next_number` (the next number to hand out), `archived_at` (null while active), `created_by`, `created_at`, `updated_at` (not touched when an issue is created) |
| `project_key_alias` | `key` (primary key), `project_id`: retired project keys that still resolve |
| `issue_key_alias` | `(project_id, number)` (primary key), `issue_id`: the former key of a moved issue. Stores the project id, so it survives later key changes of that project |
| `issue.project_id` | required. `issue.number` is no longer an identity column; `(project_id, number)` is unique |
| `project_section` | `id`, `project_id` (cascade), `name`, `position` (0 to n-1), `created_at`. Index on `project_id` |
| `issue.section_id` | the root item's section in its home project (`project_section`, restrict, indexed). Null for an item with a parent. The check constraint `issue_section_root_chk` keeps it set exactly when `parent_id` is null |
| `issue_project` | one row per extra project of a root item: `issue_id` (cascade), `project_id` (cascade), `section_id` (restrict), `rank`, `created_at`. Primary key `(issue_id, project_id)`; unique index `issue_project_rank_unique_idx` on `rank` |

Invariants the server keeps (under the same advisory lock as hierarchy writes): a child is in its parent's
project; a project key is never the current or a retired key of another project; a number is never given
out twice in a project; and, for sections (I9 to I13): `issue.section_id` is set exactly when `parent_id` is
null (also a check constraint); a section id on `issue` or `issue_project` belongs to that row's project;
`issue_project` rows exist only for root items and never for the item's home project; a project has at least
one section with positions 0 to n-1; a rank is unique across `issue.rank` **and** `issue_project.rank` together.

**Migrations `0010` to `0012`.** `0010` creates the two tables and `issue.section_id`. `0011_seed_sections` is
hand-written data SQL: it adds "Untitled section" to every project and sets `section_id` on every issue that has
no parent (no other column, `updated_at` included, changes). `0012` adds the check constraint, after which an API
process still running the old code can't create root items without a section, so restart the API after migrating.

**API** (all require a signed-in user)

| Method and path | Body | Result |
|---|---|---|
| `GET /api/projects` | none | `{ projects: Project[] }`, archived ones included, ordered by name. Each has `previousKeys` |
| `POST /api/projects` | `{ name, key, description?, icon?, color?, schemeId?, workflowId? }` | `201 { project }`. `schemeId` defaults to the default scheme; unknown `400` (`field: 'schemeId'`). `workflowId` defaults to the default workflow; unknown `400` (`field: 'workflowId'`). `400 { error, field }` for a bad or taken key (`field: 'key'`) |
| `PATCH /api/projects/:id` | any of `name, key, description, icon, color` (`description: null` clears it), at least one. `schemeId` isn't accepted here | `{ project }`. `400` if the project is archived |
| `GET /api/projects/:id/type-usage` | none | `{ types: [{ typeId, name, count }] }`: the types the project's own items use (extra items from other projects aren't counted), by level then type. Works for archived projects |
| `POST /api/projects/:id/scheme` | `{ schemeId, typeMap? }` | `{ project }`. `typeMap` maps each type in use to a type of the new scheme. `400` `Choose a type in "<scheme>" for …` (`field: 'typeMap'`) when one is missing, or the refusal with `conflicts` when parent links would break. Switching to the current scheme is a no-op (200) |
| `GET /api/projects/:id/status-usage` | none | `{ statuses: [{ statusId, name, category, count }] }`: the statuses the project's own items use, by position. Works for archived projects |
| `POST /api/projects/:id/workflow` | `{ workflowId, statusMap? }` | `{ project }`. `statusMap` maps each status in use to a status of the new workflow. `400` `Choose a status in "<workflow>" for …` (`field: 'statusMap'`) when one is missing. Items whose category changes get their completed date set or cleared. Switching to the current workflow is a no-op (200). `400` when the project is archived |
| `POST /api/projects/:id/archive` | none | `{ project }`. Archiving twice is fine (200, date unchanged) |
| `POST /api/projects/:id/restore` | none | `{ project }`. Restoring an active project is fine (200, unchanged) |
| `GET /api/issues?projectId=` | none | one project's issues (see "Issues and the board") |
| `GET /api/issues/by-key/:key` | none | `{ issue }` for `BRK-12` (any letter case, current or former project key, current or former number); `404` otherwise. No page uses it yet |
| `POST /api/issues/:id/move-to-project` | `{ projectId, detach?, typeMap?, statusMap? }` | `{ issue, movedIds }` (moved ids, root first). `detach: true` is required when the issue has a parent. `typeMap` is required (for every type in the subtree) when the target project uses another scheme, and ignored otherwise. `statusMap` works the same way for statuses when the target project uses another workflow (`400` `Choose a status in "<workflow>" for …`, `field: 'statusMap'`). Moving to a project the issue is already in makes it the home project |
| `POST /api/projects/:id/sections` | `{ name }` (1 to 100 characters, trimmed) | `201 { project }`, the section added last |
| `PATCH /api/projects/:id/sections/:sectionId` | `{ name?, position? }`, at least one | `{ project }`. `400` `Position is out of range` (`field: 'position'`) beyond the last position |
| `DELETE /api/projects/:id/sections/:sectionId?moveTo=<sectionId>` | none | `{ project }`. `moveTo` is required and must be another section of the same project (`400`, `field: 'moveTo'`); the only section can't be deleted |
| `POST /api/issues/:id/projects` | `{ projectId }` | `201 { issue }`: adds a root item to another project, last in its first section. `400` if it's already there, has a parent, or either project is archived |
| `PATCH /api/issues/:id/projects/:projectId` | `{ sectionId }` | `{ issue }`: the item's section in that project (home or extra). `400` for an item with a parent or a section of another project |
| `DELETE /api/issues/:id/projects/:projectId` | none | `{ issue }`. Removing from a project it isn't in is fine; the home project can't be removed |

Section routes, project routes and the issue membership routes all answer `404` for an unknown project, section or
issue, and `400` with the archived message for an archived project. `GET /api/projects` returns each project's
`sections` in position order.

An id that isn't a uuid or isn't found gives `404 { error: 'Not found' }`.

**How it's built.** `ProjectsProvider` (mounted in `Layout`) loads the projects once for the side nav and the
pages. `ProjectRoute` (the element for `/p/:projectKey`) picks the project from the URL, redirects former
keys, shows the archived banner and provides the project through `useCurrentProject()`. `BoardPage` and
`ListPage` call `useIssues(project.id)`. The server returns each issue's `key`, so the frontend never builds
one. Key changes, project edits and archiving run in `withHierarchyLock`; moving a subtree locks its issue
rows in id order, like the bulk edit, so the two can't deadlock.

## Issues and the board

The **Board** page (`/p/<KEY>/board`, "BOARD" in the side nav) shows one project's issues as cards in three
columns: To do, In progress and Done. Issues live in Postgres; all signed-in users see the same boards.
See "Projects" for keys, URLs, archiving and moving issues between projects.

**Using it**
- **Create issue** (top right, or press **C** on the Board page when you aren't typing in a
  field; both are hidden in an archived project) opens a centered dialog with: Project (default: the
  current one), Type (grouped by level), Summary (required), Description
  (rich text), Parent (only issues that can be the chosen type's parent in the scheme's mode: the level above when strict, any level above when flexible, any issue but itself in a free scheme, leaving out its own descendants when you change an existing issue's parent, and leaving out parents that would go over the max depth), Assignee, Reporter
  (defaults to you), Priority (default Medium), Start date, Due date, Labels (type a new label and
  press Enter) and Estimate (0 to 9999). "Assign to me" sits under the Assignee and Reporter
  fields. Errors show under the field they belong to. New issues start in "To do".
  - **Create another** (checkbox in the footer) keeps the dialog open after a create and keeps the
    Project, Type, Parent and Assignee, so you can add several similar issues quickly.
  - **Ctrl/Cmd+Enter** submits from anywhere in the form.
  - Closing the dialog (Cancel, X, Escape or a click outside) after typing asks "Discard this
    issue?" first. Escape with a picker's list open only closes the list.
- **Add child issue** (in a card's details panel) opens the dialog with the parent preset and the
  Type limited to the types allowed below the parent (the level below when strict, any level below when flexible, every type in a free scheme) and the first of them preselected (a free scheme preselects its default type). It isn't offered when no type fits or when the parent is at the scheme's max depth.
- **Depth labels.** In a free scheme with depth labels, a card shows a muted "Review · Task" line (the label of its
  depth and its type) between the parent key and the title, and the details panel shows the same line above the
  summary. Other modes, depths beyond the last label and unloaded schemes look as before.
- **Click a card** to open its details in a docked `SidePanel` next to the board (the board
  squeezes to fit). Clicking another card switches it; the X or Escape closes it. **Every field
  is edited in place** and saved as soon as you change it (the new value shows at once; if the
  server refuses it, the old value comes back and the message shows under the field). The panel
  also has a breadcrumb of the issue's parents, the description (with Edit, Save and Cancel; Save
  is explicit because the editor's toolbar moves focus), and, for issues with children, a list of
  children with "<done> of <total> done", a progress bar and the estimate sum.
- **Columns** are the statuses of the open project's workflow, in order, each with its colour. Items listed
  from a project on another workflow sit in the best-matching column (same name and category, else the first
  status of the same category) and show their own status on the card.
- **Drag a card** to another column to change its status. The change is saved right away. If
  saving fails, an error banner appears and the board reloads from the server. A card from another workflow
  dropped on a column with no matching status in its own workflow is refused with a message.
- **Transitions.** When the card's own workflow limits status changes (see "Workflows and statuses"), the columns
  it can't be dropped in are dimmed and say "Not allowed" while you drag. Dropping there puts the card back, shows
  the reason in the page's alert and sends nothing. An item on another project's board follows the rule of its
  own workflow. The marks are set on the board's DOM, not through React state, and Syncfusion's `transitionColumns`
  isn't used (it is per column, and it hides the reason). The details panel lists only the statuses the item can
  move to (and says so when there are none). `PATCH /api/issues/:id` and `POST /api/issues/bulk` return `400`
  with `field: 'statusId'` and `The workflow "Default" doesn't allow moving BRK-4 (To do) to "Done".` when a
  workflow enforces transitions and the move isn't listed. Bulk names up to 5 items, then `, and N more`.
- Cards show the type icon (accessible name = the type name), the issue number
  (`<KEY>-<number>`), a **priority icon** (every card, including Medium), the **due date** when
  one is set (red, and read as "overdue", when it's in the past and the issue isn't Done), and
  the **assignee's initials** in a circle (or "Unassigned" with a profile icon). A card whose
  issue has a parent also shows the parent's key above the title. If the issue types or people
  fail to load, the board still works (cards just lose the icons or show "?" for assignees) and a
  banner says what failed.
- **Archived project:** a banner at the top says so and offers Restore; there is no Create button or **C**
  shortcut, cards can't be dragged and the details panel is read-only (the breadcrumb and child links still
  work).
- **Group by assignee** (button in the board header, `aria-pressed`) shows one swimlane per
  assignee, sorted by name, with "Unassigned" last. It's remembered in `localStorage`
  (`bracka.board.groupBy`). Dragging a card between lanes is disabled, so dragging never
  reassigns; dragging between columns inside a lane still changes status.
- **Group by section** (the second button; the two are mutually exclusive, each with `aria-pressed`, stored under
  the same key) shows one lane per section **that has cards**, in the project's section order. A card is in the
  section its item has **in this project**, and a child is in its root item's lane. A section the page doesn't
  know (added in another tab) shows as "Unknown section", last. Lanes can't receive cards and the details panel
  changes the section.
- **Projects** (details panel, above Child issues): one row per project the item is in (home first, with the
  project's icon, key and name, "Home" or "Archived" where it applies), a **Section in <project>** select, and
  **Remove** for extra projects (`aria-label="Remove BRK-5 from Operations"`). Below, **Add to project** lists the
  active projects the item isn't in. An item with a parent shows its root item's projects as text and a link to
  open the root item. Removing the item from the open project closes the panel and shows a notice with a link
  to its home board. Items listed from another project have their parent disabled ("Open BRK-5 in Bracka to
  change its parent.").
- Not built yet: deleting issues, comments, reordering cards on the board (the order comes from
  `rank`, but dragging only changes status; reordering can be done in the List, see "List view")
  and board filters.
  Double-clicking a card does nothing on purpose (Syncfusion's built-in edit dialog is disabled
  because it does not match the app). When two people edit the same field, the last write wins.

**Data model** (`server/db/issue-schema.ts`, table `issue`)

| Column | Notes |
|---|---|
| `id` | uuid, primary key |
| `project_id` | the project the issue belongs to (`project`), required. A child is always in its parent's project |
| `number` | the number inside the project, taken from `project.next_number`. Unique together with `project_id`. Shown as `<PROJECT KEY>-<number>` (the API sends it as `key`) |
| `title` | required, max 200 characters |
| `description` | optional. Plain text (max 5000 characters) or sanitized HTML (max 50,000), see `description_format` |
| `description_format` | enum `text` / `html` (default `text`): how `description` is stored |
| `status_id` | the issue's status (`workflow_status`), required. It must belong to the workflow of the issue's home project (I20) |
| `completed_at` | `timestamptz`, set when the status is in the Done category and cleared when it isn't (I22) |
| `status` | FROZEN: the old enum, no longer read or written (see "Workflows and statuses"). Dropped in a later phase |
| `type_id` | the issue's type (`issue_type`), required. Its level is the type's level |
| `parent_id` | optional parent issue, on a level that fits the scheme's mode (directly above when strict; see "Issue hierarchy") |
| `section_id` | the section in the issue's home project. Set exactly when `parent_id` is null (see "Projects") |
| `rank` | fractional string key, unique. Orders issues in their home project (see "Issue hierarchy") |
| `assignee_id` | optional user id; set to null if that user is deleted |
| `reporter_id` | user id, defaults to the creator; set to null if that user is deleted |
| `priority` | enum `highest` / `high` / `medium` / `low` / `lowest` (default `medium`) |
| `start_date`, `due_date` | optional `date` (no time zone). A check constraint keeps the due date from being before the start date |
| `estimate` | optional whole number 0 to 9999 (check constraint) |
| `created_by` | user id; set to null if that user is deleted |
| `created_at`, `updated_at` | `timestamptz` (timezone-aware, so database and server times agree) |

Labels live in two tables (`server/db/label-schema.ts`): `label` (`id`, `name` = the first spelling used,
`name_key` = lower-cased and unique, `created_at`) and `issue_label` (`issue_id`, `label_id`, both cascade,
primary key on the pair). Labels are trimmed, whitespace is collapsed, matching ignores case
("frontend" reuses "Frontend"), an issue has at most 20, and labels are never deleted (there is no
label management yet).

The `Issue` type lives in `shared/issue.ts` and the workflow types in `shared/workflow.ts`, imported by both
the API and the frontend. To add a status, open **Workflows** in the side nav, choose the workflow and use
**Add status**; it appears as a new board column straight away. No code change or migration is needed.

**API** (all require a signed-in user; otherwise `401`). JSON in and out.

| Method and path | Body | Result |
|---|---|---|
| `GET /api/issues?projectId=` | none | `{ issues: Issue[] }` for that project in its order: the issues whose home it is, plus its **extra items** (added from other projects) and all their descendants, ordered by the item's rank **in this project**. `projectId` is **required**: missing or malformed gives `400`, an unknown project `404`. An archived project's issues are still returned. Each issue has `projectId` (its home), `key`, `typeId`, `parentId`, `rank` (the home rank), `sectionId`, `extraProjects` (`[{ projectId, sectionId, rank }]`, ordered by project key), `rollup` and the fields below. The JSON of an issue is the same whichever project it was loaded through |
| `POST /api/issues` | `{ projectId, title, description?, descriptionFormat?, statusId?, typeId?, parentId?, assigneeId?, reporterId?, priority?, startDate?, dueDate?, labels?, estimate? }` | `201 { issue }`; `400 { error, field? }` if invalid, or if the project is unknown or archived (`field: 'projectId'`). `projectId` is required. Without `typeId` the default type is used (or, when only `parentId` is given, the first type on the level below the parent in a strict scheme, the first type on the nearest level below that has types in a flexible one, and the scheme's default type in a free one) |
| `PATCH /api/issues/:id` | any of the create fields (`parentId`, `assigneeId`, `startDate`, `dueDate`, `estimate` and `description` accept `null` to clear; `reporterId` can't be null; `labels: []` clears the labels). Runs in one transaction, so a refused change changes nothing | `{ issue }`; `404` if not found; `400` if empty/invalid, a hierarchy rule refuses it, the parent is in another project, or the issue's project is archived, or `statusId` is a move the workflow's transition rule doesn't allow (`field: 'statusId'`). `projectId` can't be changed here (use move to project) |
| `POST /api/issues/:id/move` | any of `{ parentId, beforeId, afterId }` (not both `beforeId` and `afterId`), plus `projectId?` or `typeId?` | `{ issue }`. Re-parents and/or places the issue next to a sibling. `typeId` also changes the type in the same step: it needs `parentId` (`400 Give parentId when changing the type`), can't be combined with `projectId` (`400 Give typeId or projectId, not both`), and must fit the new parent and the issue's children in the scheme's mode (`400` on `typeId` or `parentId`; a child conflict lists the children in `conflicts`). At the top level `projectId` names the project whose order changes (default: the home project); for an extra project only `issue_project.rank` changes. `projectId` alone is "Nothing to move" |
| `POST /api/issues/bulk` | `{ ids (1 to 500), statusId?, assigneeId?, priority?, addLabels?, removeLabels? }`, at least one change | `{ issues }`: the changed issues in rank order, each with `rollup` and `labels`. All or nothing, in one transaction. `400 { error, field? }` for: nothing to update (`Nothing to update`), a missing issue (`field: 'ids'`, "Some of the selected issues no longer exist…"), an unknown status (`statusId`, `Status not found`), a status that isn't in the workflow of every selected issue's home project (`statusId`, "This status isn't in the workflow of …", naming the issues), a status change that a workflow's transition rule doesn't allow for one of the issues (`statusId`, `The workflow "…" doesn't allow moving …`, naming up to 5 issues), an unknown user (`assigneeId`), a label both added and removed (`removeLabels`), or an issue that would end up with more than 20 labels (`addLabels`) |
| `GET /api/users` | none | `{ users: [{ id, name, email }] }` for every registered user, sorted by name. Only those three fields are returned. Registration is open, so any signed-in user can see every user's email; revisit this with organizations and roles |
| `GET /api/labels` | none | `{ labels: string[] }`, every label used so far, sorted case-insensitively |
| `GET /api/issues/:id/children` | none | `{ issues }`: direct children in rank order |
| `GET /api/issues/:id/ancestors` | none | `{ issues }`: the parent chain, root first, without the issue itself |
| `GET /api/issues/:id/subtree?depth=` | `depth` optional, a whole number from 1 to 1000 | `{ issues }`: the issue first, then its descendants down to `depth` levels below it (all of them without `depth`), parents always before their children, siblings in rank order. Every issue has its full `rollup`, so a client can tell which ones have more children to load. `404` for an unknown or malformed id; `400 Depth must be a whole number from 1 to 1000` (`field: 'depth'`) for a bad `depth`; works in archived projects. No page uses it yet: the List and Board still load a whole project (brief 06 rebuilds them) |
| `POST /api/issues/:id/promote` | `{ typeId? }` | `{ issue }`. Moves the issue one level up: under its grandparent, or to the top level (in the section of the root it was under), directly after its old parent. The server reads the grandparent under the lock. `typeId` also changes the type. `400 BRK-5 is already at the top level.` without a parent; the mode's rules and the max depth apply as for a move |

**Make subtask of…, Promote and Change type.** The details panel on the board has **Make subtask of…** and **Promote**
(before "Move to another project…"; hidden when read-only, disabled for an item from another project or when the types
aren't loaded; Promote is hidden without a parent). The Type field there already changes the type in place. Choosing a
parent that doesn't fit the issue's current type offers the types that do (the dialog says "BRK-5 will become a different
type: Sub-task."), and one request changes both. See "Path and depth" under "Issue hierarchy" for how trees are stored.

**Fields.** `descriptionFormat` is `text` (default) or `html`. `priority` defaults to `medium`.
`assigneeId` and `reporterId` must be user ids (`"User not found"` otherwise); `reporterId` defaults
to the caller. Dates are `YYYY-MM-DD`. `estimate` is a whole number 0 to 9999. `labels` is a list of
at most 20 names of 1 to 50 characters. `title` is 1 to 200 characters. `Issue` now includes
`descriptionFormat`, `assigneeId`, `reporterId`, `priority`, `startDate`, `dueDate`, `estimate` and
`labels`, and `rollup` is `{ done, total, estimate }`.

**Rich text descriptions.** With `descriptionFormat: 'html'` the server sanitizes the HTML with
`sanitize-html` (`server/issues/description.ts`) before storing it. Allowed: paragraphs, line breaks,
bold, italic, underline, strike-through, inline code, code blocks, block quotes, bulleted and
numbered lists, headings 2 to 4 (`h1` becomes `h2`, `h5` and `h6` become `h4`), links (`http`, `https`
and `mailto` only; always `target="_blank"` with `rel="noopener noreferrer nofollow"`) and horizontal
rules. Everything else (images, tables, colors, fonts, `class`, `style`, scripts, event handlers) is
removed, and scripts, styles, frames, SVG and math are removed with their content. HTML with no
visible text is stored as no description. The frontend shows HTML through `RichTextView`, which
re-builds only the allowed elements as React elements (it never uses `dangerouslySetInnerHTML`).
Descriptions written before this feature stay `text` and show as escaped plain text; nothing was
rewritten.

**Dates** are date only (`YYYY-MM-DD`, Postgres `date`). Never use `toISOString()` for them (it
shifts the day in other time zones); use `shared/dates.ts`.

Error bodies are `{ error }`, plus `field` (the request field it is about) for validation and rule
errors, plus `conflicts` (`{ count, issues: [{ id, key, number, title }] }`, at most 50 listed) when
issues are in the way of a hierarchy change.

**How the board is built** (`components/KanbanBoard`, `pages/BoardPage.tsx`)
- `BoardPage` loads the hierarchy, people and labels and uses the `useIssues` hook for the issues.
  `useIssues` applies an edit to its state at once, saves it, swaps in the server's copy, and on a
  failure puts back only the fields that edit changed (so a concurrent edit to another field
  survives) and rethrows. `KanbanBoard` just renders the issues and reports drops through
  `onMoveIssue`.
- `buildCardRecords` (`components/KanbanBoard/cardRecords.ts`) turns issues into the card records
  (assignee, priority, due date, overdue flag). The details panel's roll-ups come from
  `computeRollups` (`shared/rollup.ts`), so they update the moment something changes.
- Every issue picker and the rich text editor sits behind `src/features/issues/fields/`
  (`TypeSelect`, `ParentPicker`, `UserPicker`, `OptionSelect`, `MultiOptionSelect`, `DateInput`,
  `LabelsInput`, `DescriptionEditor`). The dialogs, panel and list import only from that folder, and page
  tests replace it with native-input fakes (`src/test/fakeFields.tsx`).
- Card contents and column headers use our own templates. All Syncfusion styling is overridden
  in `KanbanBoard.scss`, scoped under `.kanban-board`. Syncfusion's theme uses long selectors, so
  the overrides repeat that chain instead of using `!important`.
- Gotchas worth knowing:
  - The card's unique field is `id`. The issue code is called `code`, not `key`, because React
    reserves the `key` prop name and a template would receive `undefined`.
  - Syncfusion does not re-render column header templates after a drag, so `KanbanBoard`
    calls `refresh()` when the per-column counts change (and the header reads counts from a ref).
  - The board needs a fixed-height parent (the Layout's content area provides one).

**Swimlanes.** The "Group by assignee" and "Group by section" buttons set `groupBy` on `KanbanBoard`, which
then passes `swimlaneSettings` to the Syncfusion Kanban (assignee: `keyField: 'assigneeKey'`, lanes sorted by
name with Unassigned last; section: `keyField: 'sectionKey'`, lanes in section order with "Unknown section" last;
both: drag between lanes off, empty lanes hidden). The board has `key={groupBy}`, so a change of grouping
rebuilds it. When grouping is off no `swimlaneSettings` is passed.

**Never remove the swimlane `template`.** Without one, Syncfusion writes a lane's text with `innerHTML` and no
sanitizing, so a user or section name containing HTML would run as HTML. Both kinds of lane use
`SwimlaneHeader` (`components/KanbanBoard/SwimlaneHeader.tsx`), which renders the name as React text. Syncfusion
names a lane's toggle after the raw lane key, so `KanbanBoard` renames it after the lane (and sets
`aria-expanded`) when a lane is drawn and after one is expanded or collapsed.

**Note:** projects are not yet scoped to a workspace (see the roadmap below).

## Workflows and statuses

A **workflow** is an ordered list of **statuses**. Every project uses one workflow (`project.workflow_id`) and every
issue has one status (`issue.status_id`) from the workflow of its home project. Projects can share a workflow.
The migration creates the workflow **Default** with To do, In progress and Done, so nothing changes for existing data.

**Categories.** Every status has a name (max 50 characters, unique in its workflow ignoring case), a colour and a
**category**: To do, In progress or Done. The category, not the name, drives progress (roll-ups count the Done
category), "overdue" (due before today and not Done) and the completed date.

**Invariants** (checked in `server/workflows/workflows.ts`; `expectWorkflowsConsistent` in the tests):
- **I20.** An issue's status belongs to the workflow of its home project. Extra projects don't matter.
- **I21.** Exactly one workflow is the default (it can be edited and renamed, never deleted). Every workflow has
  at least one To do and one Done status. Workflow names are unique, and status names are unique per workflow, both
  ignoring case. Status positions are 0 to n-1.
- **I22.** `completed_at` is set exactly when the status is in the Done category: when an issue enters Done it
  gets `coalesce(completed_at, now())`, and when it leaves Done it is cleared. This applies to create, edit,
  bulk edit, switching a workflow, moving to another project, replacing a deleted status and changing a
  status's category.

- **I23.** A transition joins two different statuses of the same workflow, and each pair is stored once.

**Matching.** When a status has to be chosen for the user (a mapping, a card from another workflow, a drop), the
match is: the status with the same name (ignoring case) and category, else the first status of the same category
by position, else none. `matchStatus` in `shared/workflow.ts` does it on both sides.

**Rules worth knowing**
- A status that items use can't be deleted without choosing a replacement (`?replaceWith=<statusId>`); the items
  of archived projects move too. A workflow always keeps at least one To do and one Done status, so the last of those two categories can't be deleted or moved to another category; In progress can be emptied.
- Changing a status's category is allowed while items use it. The dialog warns how many items will lose or get a
  completed date, and the server applies the I22 rule to them.
- A workflow used by a project can't be deleted. A new workflow starts as a copy of another one, or with To do,
  In progress and Done.
- `completed_at` for items that were already Done at migration time is copied from `updated_at`, which is
  approximate.

**Transitions** (phase 2). A workflow can limit which status an item may move to from each status. It is off by
default (`workflow.enforce_transitions`), and then every move is allowed as before. When it is on, only the moves
saved in `workflow_transition` are allowed.
- **What is checked:** only changing the status of an existing item (details panel, list cell, board drag, bulk edit,
  `PATCH`). Keeping the same status is always fine. Not checked: creating an item directly in a status (API only),
  deleting a status with a replacement, switching a project's workflow and moving an item to a project on another
  workflow (these use a mapping the user chose).
- **The check** is `assertTransitionsAllowed` in `server/workflows/transitions.ts`, one query run under the
  hierarchy lock that workflow edits also take. A future import (brief 10) must call it too and add its own bypass.
- **Editing:** on a workflow's page, **Edit transitions** opens a matrix (rows are where an item is, columns where
  it goes) with the checkbox "Only allow the transitions ticked below", **Allow all** and **Clear all**. Nothing is
  saved until **Save**, which replaces the whole list in one `PUT`. Whenever the rule is off and no moves are saved
  (the first time, and also after saving an empty list) the dialog starts with every move ticked. Turning the rule
  off keeps the saved list: saving with the rule off sends the saved list back unchanged, so box changes made
  in that dialog are dropped. Arrow keys move between the checkboxes.
- **Statuses:** a status added later has no transitions until someone ticks them (the page names statuses nothing
  leads to or from). Deleting a status removes its transitions. Copying a workflow copies the rule and the moves.
- **Pickers:** the details panel, the list's status cell and bulk edit list only the statuses the item (or every
  selected item) can move to. Bulk edit stays all or nothing.

**Using it.** **Workflows** in the side nav (`/settings/workflows`) lists the workflows with **Create workflow**,
rename and delete. A workflow's page (`/settings/workflows/:id`) lists its statuses: add, edit (name, category,
colour), reorder (Move up and Move down) and delete. The details panel shows the statuses of the item's own workflow (its home project's, which may not be the open project's) and, for a Done
item, a read-only **Completed** date.

**API** (all require a signed-in user; otherwise `401`). Errors are `{ error, field? }`.

| Method and path | Body | Result |
|---|---|---|
| `GET /api/workflows` | none | `{ workflows }`, each with its `statuses` (each with `issueCount`), `projectCount`, `enforceTransitions` and `transitions` (`{ fromId, toId }`, ordered by position) |
| `GET /api/workflows/:id` | none | `{ workflow }`; `404` if unknown |
| `POST /api/workflows` | `{ name, copyFromId? }` | `201 { workflow }`: a copy of `copyFromId`, or with To do, In progress and Done |
| `PATCH /api/workflows/:id` | `{ name }` | `{ workflow }`; `400` for a name already used |
| `DELETE /api/workflows/:id` | none | `{ ok: true }`; `400` for the default workflow or one a project uses |
| `POST /api/workflows/:id/statuses` | `{ name, category, color, position? }` | `201 { workflow }` |
| `PATCH /api/workflows/:id/statuses/:statusId` | any of `{ name, category, color, position }` | `{ workflow }`; `400` if the category change would leave none of the old category |
| `DELETE /api/workflows/:id/statuses/:statusId?replaceWith=` | none | `{ workflow }`; `replaceWith` is required when items use the status |
| `PUT /api/workflows/:id/transitions` | `{ enforce, transitions: [{ fromId, toId }] }` | `{ workflow }`. Replaces the whole list and turns the rule on or off. `400` (`field: 'enforce'` or `'transitions'`) for a bad body, the same status twice in a pair, or a status that isn't in this workflow. Duplicates are stored once |
| `GET /api/projects/:id/status-usage`, `POST /api/projects/:id/workflow` | see "Projects" | |

**Tables** (`server/db/workflow-schema.ts`): `workflow` (`id`, `name`, `is_default`, `enforce_transitions`, `created_at`),
`workflow_status` (`id`, `workflow_id` cascade, `name`, `category` of the enum `status_category`, `color`, `position`)
and `workflow_transition` (`from_status_id`, `to_status_id`, both cascade, primary key on the pair).
`issue.status_id` and `project.workflow_id` point at them (restrict).

**Migrations.** `0019` creates the tables and the new nullable columns, `0020_seed_default_workflow` (hand-written
data migration) creates the workflow "Default" and its three statuses and fills `project.workflow_id`,
`issue.status_id` and `issue.completed_at`, and `0021` makes `project.workflow_id` and `issue.status_id` required.
`0022` (phase 2) adds `workflow.enforce_transitions` (default false) and the table `workflow_transition`; no existing
row changes. Run `npm run db:migrate`, then restart the API (until then the new code can't load workflows).
No existing column is changed. After `0021` an API process still running the old code can't create projects or
issues, so restart the API after `npm run db:migrate`.

**The frozen `issue.status` column.** The old enum column is kept so the migration can be checked, but nothing
reads or writes it any more (in the schema it is `legacyStatus`, and new rows get its default, `todo`). To verify the
migration (M1), run this right after `npm run db:migrate`, **before anyone creates an issue or changes a status**:

```sql
select i.status, s.name, count(*)
from issue i join workflow_status s on s.id = i.status_id
group by 1, 2;
```

It gives at most three rows: `todo` with "To do", `in_progress` with "In progress" and `done` with "Done". Later on
the two columns differ as issues change, which is expected and not a sign of lost data.

**Board columns.** The Kanban's column keys are status ids (`keyField="columnId"`). Every column has a template,
because without one Syncfusion writes the header text with `innerHTML`. This was read from the library source, not
checked in a browser, so check by hand: dragging cards, a refused drop, 12 statuses in a narrow window (header and
columns stay aligned while scrolling) and the screen reader names after a drag.

## List view

The **List** page (`/p/<KEY>/list`, "LIST" in the side nav; `/list` redirects to the last-used project) shows
one project's issues as an expandable tree: issues with no parent at the top, children under their parent,
siblings in rank order. It loads the project with one `GET /api/issues?projectId=` and keeps long lists
smooth with row virtualization. The row **Actions** menu has **Make subtask of…**, **Promote**, **Change type…** and then **Move to another project…**
(also for top-level issues). **Make subtask of…** replaces the old "Move to…": it picks a new parent (or none) and, when the type
must change, a type, and the issue goes last under the new parent. **Promote** moves an issue directly after its old parent, one
level up; it runs at once when the type still fits, asks for a type when it must change, and refuses with a message when no type
fits. **Change type…** lists only the types that fit the parent and the child issues. The same menu is disabled for a row from
another project ("Open it in its own project to change its parent"), and Promote also without a parent ("Already at the top level"). In an archived project the cells, checkboxes and Actions button are disabled, the
add rows are hidden and rows can't be dragged.

**Items from other projects.** The list also shows items that were added to this project from another one (with
their sub-items). Root rows are ordered by each item's rank **in this project**. For such a row "Make subtask of…" is
disabled ("Open it in its own project to change its parent"), a move or drop sends `projectId` so only this
project's order changes, and a drop that would give a parent to an item that is in other projects (or a parent
from another project) is refused with a message. Quick add under such an item creates the child in the
item's home project.

**Using it**
- **Columns.** Key, Type, Summary, Status, Assignee, Priority, Start, Due, Estimate and Progress are
  shown by default. Labels, Created and Updated can be added. The **Columns** button shows and hides
  columns (Summary can't be hidden), moves them left and right, and has **Reset columns**. You can
  also drag a header to reorder and drag a header edge to resize. The layout is saved per user. The
  checkbox column is always first and the Actions column always last.
- **Expanding.** Click the arrow, or press ArrowRight / ArrowLeft on a Summary cell. Every parent
  starts collapsed, and what you expand is remembered per user. **Expand all** and **Collapse all**
  are in the toolbar (disabled while a search or filter is active).
- **Progress** shows "3/8" and a bar for issues with children, and the estimate column adds the sum
  of the children's estimates ("Σ 13"). Both are worked out in the browser with `computeRollups`, so
  they change the moment you change a child.
- **Inline editing.** Click (or press Enter or F2 on) a cell to edit Summary, Status, Assignee,
  Priority, Start, Due, Estimate or Labels with the same pickers as the create dialog. The new value
  shows at once and is saved with `PATCH /api/issues/:id`. If the server refuses it, the old value
  comes back and a message says why. The Status cell lists only the statuses the item can move to under its
  workflow's transition rules. Escape cancels. Type, Parent and Description aren't edited here
  (use drag and drop or "Move to…" for the parent, and the board's details panel for the rest).
- **Moving issues.** Drag a row: the top third of another row puts it before that row, the bottom
  third after it, and the middle makes it a child. Drops that would break the hierarchy rules (wrong
  level for the scheme's mode, a parent under its own child, a tree over the max depth) show a red "not allowed" marker while dragging and are refused
  with a message when dropped, with no request sent. The server checks the same rules again. Dropping
  onto an "Add issue" row makes the issue the last child of that parent. Moves aren't optimistic:
  the row jumps once the server confirms. Each row's **Actions** menu (the "…" button) also has
  **Add child issue**, **Move up**, **Move down**, **Make subtask of…** (a dialog to pick a new parent, or
  none), **Promote** and **Change type…**, so moving works by keyboard. While a sort is active, dragging and Move up/down are off
  ("Clear the sort to reorder"); the other actions still work.
- **Quick add.** Every expanded parent that has children, and the end of the list, has an "Add issue"
  row. Type a summary and press Enter: the issue is created (a child of that parent, with the first
  type for a child of that parent in the scheme's mode, or the default type at the top level) and a fresh row is ready for the
  next one. Escape closes it. **Add child issue** in the Actions menu opens one under a parent that
  has no children yet.
- **Search, filters and sort.** Search matches the key (`BRK-12` or `12`) or the summary. Filter by
  type, status, assignee ("Me" and "Unassigned" included), priority, label and due date ("Overdue" =
  due before today and not in the Done category; "Due this week" = today through Sunday, weeks run Monday to Sunday).
  The Type filter lists the open project's types by name. When items from a project on another hierarchy
  scheme are listed, their types are added as "Task (<scheme name>)", so same-named types stay apart. A type id
  in the URL from a scheme that isn't listed is ignored.
  The Status filter lists the open project's statuses by name. When items from a project on another workflow
  are listed, their statuses are added as "Published (<workflow name>)". The `status` URL parameter holds
  status ids; an id that isn't listed is ignored. **Sort by status** orders by category (To do, In progress,
  Done), then by the status's position in its workflow.
  Values inside one filter are OR, different filters are AND. Matches are shown with all their
  ancestors, which appear muted ("context"); children of a match are shown only if they match too.
  While searching or filtering every shown parent is open. **Sort by** orders siblings only (children
  never leave their parent), empty values always last, with a direction button. Search, filters and
  sort are kept in the URL (`?q=login&status=<id>&status=<id>&label=Front%20end&due=week&sort=dueDate&dir=desc`),
  so a link reproduces the view.
- **Edited rows stay put.** An issue you create, edit, move or bulk-edit stays visible even if it no
  longer matches the filters, until you change the search, filters or sort.
- **Bulk edit.** Tick the checkboxes (the header checkbox selects every shown matching row, up to
  500), then **Edit issues**: change status (only when every selected issue uses the same workflow, and only to statuses that every selected issue can move to when the workflow limits transitions), assignee (empty = unassign) or priority, and add or
  remove labels, in one `POST /api/issues/bulk`. It is all or nothing, and at most 500 issues.

**Keyboard.** Arrow keys move between cells (Syncfusion's grid navigation). ArrowRight / ArrowLeft on a
Summary cell expand and collapse the row, and Ctrl+Shift+Down / Up do the same on the focused row.
Enter or F2 on a cell activates it (opens the editor or the Actions menu, starts quick add, toggles
the checkbox); Space toggles the checkbox; Escape closes an editor and returns to the grid. In the
Actions menu, Up/Down (wrapping), Home/End move between items, Enter or Space picks one, Escape closes
it and Tab leaves it.

**Saved in your browser** (`localStorage`, per user id): `bracka.list.columns.<userId>` (column order,
hidden columns, widths) and `bracka.list.expanded.<userId>.<projectId>` (the ids of expanded parents, per project). The first time
a project is opened, the older `bracka.list.expanded.<userId>` key (from before projects) is read once as a
starting point and left in place. If storage is unavailable they just aren't remembered.

**How it's built** (`src/features/list/`, `src/pages/ListPage.tsx`)
- `buildListRows` (`listRows.ts`) turns the issues, the query and the expanded and pinned ids into the
  rows: matches plus their ancestors, sorting inside each sibling group, quick-add rows, and a parent
  that sits in a cycle (bad data) shown as a root. `planDrop` (`listDrop.ts`) works out what a drop
  means and mirrors rule D1 so refusals happen before any request; `POST /api/issues/:id/move` is
  still the authority. Progress comes from `computeRollups`.
- `ListTree.tsx` is the **only** file that imports the Syncfusion TreeGrid. It turns on row
  virtualization with a fixed 40px row height, turns the grid's own sorting and filtering off (we do
  both), and **always cancels the grid's own drop**: moves go through the API and the rows re-render
  from state. A change of rows is compared with `rowsChanged`: a new shape (rows added, moved) rebuilds
  the grid's data, while a plain edit is written into the row with `setRowData`, so scroll position and
  expansion survive.
- Syncfusion renders column templates itself and may not pass React context through or re-render them
  when outer state changes, so the cells read shared state (selection, what's being edited, saves in
  flight, quick add) from a small external store (`listStore.ts`, `useSyncExternalStore`) that the
  templates capture once.
- Every column template must be **the same function on every render** (`buildTemplates`, once per store),
  including the select and actions columns and the select header. When a template changes, the Syncfusion
  wrapper removes the cells of every column and doesn't put them back, so an inline
  `template={(row) => …}` blanks the list on the next re-render.
- Cell editors listen for keys with **native** listeners (`cells/CellEditor.tsx`). React handles events at
  the root, after the grid's own native listeners, so a React `onKeyDown` couldn't keep Enter, Escape
  or the arrows from reaching the grid; a native listener on the editor stops them first.
- Web tests can't run the TreeGrid in jsdom, so they replace `ListTree` with `src/test/fakeListTree.tsx`
  (a plain table using the real cells). The real grid is checked by hand in a browser.
  `ListTree.test.tsx` replaces only the TreeGrid, to check that the templates never change.

**Gotchas**
- Row virtualization needs every row to be the same height, and Syncfusion's built-in checkbox
  selection doesn't work with it, which is why the checkbox column is our own. Long text is
  ellipsized, never wrapped.
- With virtualization, drag and drop only reaches rows that are on screen.
- A changed column order or visibility re-mounts the grid (a new React `key`); a changed width doesn't.
- There's no live sync: the Board and the List each load issues when they open, so an edit on one
  shows on the other the next time it's opened.

## Issue hierarchy

Every issue has a **type**. Types live on ordered **levels**, and each scheme has a **mode** that says
how strictly parents are checked: **strict** (the parent is on the level directly above), **flexible** (any
level above) or **free** (any item under any other). You can add as many levels and types as you like on the
**Hierarchy schemes** settings pages (`/settings/hierarchy-schemes`, "HIERARCHY" in the side nav).
Levels and types belong to a named **hierarchy scheme**, and each project uses exactly one scheme (several
projects can share one). Every signed-in user may manage schemes (like everything else today). When
workspaces arrive, `hierarchy_scheme` gets a `workspace_id`.

**Schemes**
- **The default scheme** is "Default (Jira-style)": migration `0014` turned the one global hierarchy into it, and
  every project uses it at first. It is used for new projects unless another is picked. It can be renamed and
  edited, but not deleted, and no other scheme can be made the default yet.
- **Create** a scheme empty (one level "Standard" with one default type "Task") or as a **copy** of another (same
  levels, types, icons, colors and default type, with new ids). Editing a copy never changes its source.
- **Rename** and **delete** are on the schemes page. A scheme that any project uses (archived ones count) can't
  be deleted; the message names the projects. Deleting removes its levels and types.
- **Editing a shared scheme** affects every project that uses it. A refused edit lists conflicting items from
  every project that uses the scheme.
- **Isolation.** Names, the default type and the link checks are per scheme: the same level or type name can
  exist in two schemes, "Make default" only changes the scheme it is in, and reordering levels in one scheme is
  never blocked by parent links in another.
- Invariants (kept under `withHierarchyLock`): **I14** an issue's type belongs to the scheme of its home project;
  **I15** exactly one scheme is the default and every scheme has at least one level and exactly one default type;
  **I3** level and type names are unique within a scheme (scheme names are unique too), case-insensitive.
- **Mode, max depth and depth labels** (`hierarchy_scheme.mode`, `max_depth`, `depth_labels`) are set under
  "Nesting rules" on the scheme's settings page. See "Nesting modes" below. Existing schemes stay strict.
- **Create** also offers "Free nesting (one type, Task)": an empty scheme in free mode. A copy keeps the mode,
  max depth and depth labels of its source.

**Concepts**
- **Level:** a named row in the hierarchy, top first (position 0 is the top). A level can hold
  several types, or none yet.
- **Type:** a name, an icon and a color on one level. Names are unique (case-insensitive), levels
  among the levels and types across all the levels of **one scheme**, 1 to 50 characters.
- **Default type:** exactly one type per scheme is the default (Task at first). `POST /api/issues` without a
  `typeId` uses the default type of the project's scheme, so the Create dialog keeps working. A `typeId` from
  another scheme is refused with `400 Issue type not found`. It can't be deleted; make another type the
  default first.
- **Parents:** in a strict or flexible scheme, top-level issues have no parent. Issues below the top level may
  have no parent too, but if they have one it must be on the level the mode allows (directly above when
  strict, any level above when flexible). In a free scheme any issue can have any parent.
- **Statuses and keys** don't depend on the type: every type uses the statuses of the project's workflow (see
  "Workflows and statuses") and `<KEY>-<number>`. Changing a status takes the same hierarchy lock as other
  edits, so the status can't be deleted, or the project's workflow switched, between the check and the write.
- **Several projects:** only issues without a parent can be in other projects, and an issue that is in other
  projects can't be given a parent until it's removed from them (the server refuses and names them).
- **Projects:** each project uses one scheme (see above). A parent must also be in the **same
  project** as its child (checked before the level rule); the server refuses a parent from another project.

**The default hierarchy** (seeded by migration `0003_seed_default_hierarchy`): the levels are
Epic (type Epic), then Standard (types Story, Task, Bug), then Sub-task (type Sub-task).
Existing issues became parentless Tasks, with ranks in `number` order.

**Rules.** All of them live in `server/hierarchy/rules.ts`; routes never re-implement them.
Violations return `400` with a plain message, `field` and, when issues are in the way, `conflicts`.
The server never rewrites or detaches data to make a change fit; it refuses instead.
- A parent must fit the scheme's mode (see "Nesting modes"), and nothing can be its own ancestor.
- Changing an issue's type to another level is refused if its parent or any child would no
  longer fit the mode (strict: exactly one level apart; flexible: parent above, children below). Changing to a
  type on the same level is always fine, and in a free scheme any type change is.
- Renaming a level or type, and changing icon or color, is always allowed.
- Adding a level at the very top or bottom is always allowed. Adding one in between is refused
  while issues have parents across that gap (strict schemes only: flexible and free schemes always allow it).
- Reordering levels, or moving a type to another level, is refused while it would break a link (never in a free
  scheme).
- Deleting a level is refused if it is the only level, holds the default type, or any of its
  types is in use. Deleting a type is refused if it is the default or in use.
- On the settings page a refusal shows a banner with the message and "Show me (N)", which lists
  up to 50 of the affected issues.

**Ranks.** `issue.rank` is a fractional string key (base 62, the format of the public-domain
*fractional-indexing* algorithm, ported to `shared/rank.ts` so there's no dependency).
`rankBetween(a, b)` returns a key between two others, so a reorder writes one row. There is
**one global order**: a move places the issue immediately after or before a sibling in that
order. A root item that is also in other projects has an extra rank per project in `issue_project.rank`; ranks
are unique across **both** tables (`rankForNewIssue` and the neighbour lookups read both), because a project's
list mixes the two and `rankBetween` throws on equal neighbours. Always compare ranks by plain code-unit order: SQL `COLLATE "C"` (the exported
`rankOrder`) and JS `<`, **never** `localeCompare` or the database's default collation.

**Roll-ups.** `rollup` on an issue is `{ done, total, estimate }` across all descendants at every
depth, or `null` for an issue with no children. `estimate` is the sum of the descendants' estimates
(`null` when none of them has one). `done` counts the descendants whose status is in the Done category. The issue's own status and estimate aren't counted.
`shared/rollup.ts` (`computeRollups`) applies the same rule on the client; the details panel and the
List's Progress and estimate-sum columns use it so progress updates the moment something changes.
The API's `rollup` stays authoritative.

**Nesting modes.** Level index 0 is the top. Depth 0 is an item without a parent, so an item at depth `d` is on
item level `d + 1`. The rules live once in `shared/hierarchy.ts` (`parentLevelAllowed`, `childTypes`, `parentTypes`,
`defaultChildType`, `canHaveChild`, `parentRefusal`, `depthLimitRefusal`, `depthLabelAt`) and the server and the
UI both use them.

| | Strict | Flexible | Free |
|---|---|---|---|
| Parent allowed when | parent index = child index - 1 | parent index < child index | always |
| Types on the top level | never have a parent | never have a parent | can have a parent |
| Type of a child created without `typeId` | first type on the level below | first type on the nearest level below that has types | the scheme's default type |
| Changing type | parent and children must still fit | parent and children must still fit | always allowed |
| Adding a level in between | refused if links cross the gap | always allowed | always allowed |
| Moving a level or type | refused if a link breaks | refused if a link breaks | always allowed |
| Max depth | none | none | optional |

In every mode a parent is in the same project, cycles are refused, and an item that is also in other projects
can't get a parent.
- **Max depth** (free mode only, 1 to 50): the most levels of items a tree can have, not counting the project or
  section. 1 is a flat list; 7 allows an item with six levels below it. Creating a child, or moving an item (with
  its subtree) under a parent, that would go deeper is refused: `That would make the tree 6 levels deep. This
  hierarchy allows at most 5.` (`field: 'parentId'`). Moving to the top level and reordering siblings are always
  allowed.
- **Depth labels** (free mode only, up to 50, each 1 to 50 characters): optional names for depth 1, 2, 3 and so
  on, such as "Phase" or "Review". An item at a labelled depth shows "Review · Task" above the summary on its
  board card and in the details panel. Beyond the last label, in other modes, or when the schemes couldn't be
  loaded, nothing is shown. An item follows the labels of its own scheme.
- **Changing the mode.** Loosening (strict to flexible to free) always works. Tightening is refused with the items in
  the way (`field: 'mode'`, `conflicts`: the children whose parent doesn't fit the new mode, from every project on
  the scheme, archived ones included). A new or lower max depth is refused the same way (`field: 'maxDepth'`) while
  any item is deeper. Nothing is ever detached or retyped to make a mode fit. Leaving free mode clears the max
  depth and depth labels, and the page says so before saving.
- **Switching a project to a scheme, or moving a subtree to a project on another scheme,** follows the target's
  mode and max depth (the depth counts from the moved item).
- Invariants (kept under `withHierarchyLock`): **I16** every parent link fits the mode of its project's scheme;
  **I17** in a free scheme with a max depth, no item is below that item level; **I18** `max_depth` is null and
  `depth_labels` is empty unless the mode is free; **I19** every issue's `depth` and `path` agree with its parent
  chain (see "Path and depth").

**Path and depth.** Every issue stores `depth` (the number of ancestors, 0 without a parent) and `path` (the
ancestor ids, root first, without the issue itself). **I19** (kept under `withHierarchyLock`): an issue without a parent has
`path = {}` and `depth = 0`; any other issue's path is its parent's path plus its parent's id. Two database checks catch code that
changes `parent_id` alone: `issue_path_depth_chk` (the path's length is `depth`) and `issue_path_parent_chk` (its last id is
`parent_id`). "Everything under X" is `path @> array[X]`, served by the GIN index `issue_path_idx`, so roll-ups, ancestors,
subtrees, subtree levels and "deeper than" no longer use recursive queries (`server/hierarchy/queries.ts`). Re-parenting (a move,
a promote, or a PATCH with `parentId`, all through `applyMove`/`lockForReparent`/`rebaseDescendants` in `server/hierarchy/tree.ts`)
locks the issue, its descendants and the new parent in id order, writes the moved issue, then rewrites **all** its descendants in
one `UPDATE` that leaves `updated_at` alone. Moving a subtree to another project does the same, with the moved issue at depth 0.
Code that inserts a child issue directly (tests, seeds) must set `path` and `depth` too.

Performance budgets, on a free project with 10,000 items on 10 levels (20 top-level branches of 500; `analyze issue` after
seeding; median of 5 runs after one warm-up; developer machine, `_test` database):

| # | Operation | Budget | Measured |
|---|---|---|---|
| B1 | `GET /api/issues/:id/subtree` on a 500-item branch | 200 ms | 116 ms |
| B2 | `getRollups` for 100 items | 200 ms | 11 ms |
| B3 | `POST /api/issues/:id/move` of a 500-item branch under another root | 200 ms | 39 ms |
| B4 | `GET /api/issues?projectId=` for all 10,000 | 3,000 ms | 187 ms |

**Conversions.** *Make subtask of…* is `POST /:id/move` with `{ parentId, typeId? }`; *Promote* is `POST /:id/promote`; *Change type*
is `PATCH /:id` with `{ typeId }`. `typeId` is checked against the new parent and the issue's children in every mode; children are
never retyped to make a conversion fit (it is refused instead). `shared/hierarchy.ts` `fittingTypes` lists the types that fit, and
`src/features/issues/conversions.ts` and `ConvertIssueModal.tsx` use it.

**Concurrency.** Every hierarchy edit, issue create, type/parent change and move runs in one
transaction that first takes a Postgres advisory lock (`withHierarchyLock`), so checks and writes
can't race. Status or title edits (board drags) don't take the lock.

**Hierarchy schemes API** (all require a signed-in user; level and type writes return the whole `{ hierarchy }` of that scheme). `/api/hierarchy` no longer exists.

| Method and path | Body | Result |
|---|---|---|
| `GET /api/hierarchy-schemes` | none | `{ schemes: HierarchyScheme[] }`: the default first, then by name. Each has `id`, `name`, `isDefault`, `mode`, `maxDepth`, `depthLabels`, `projectCount` (archived projects count) and `levels: [{ id, name, position, types: [...] }]`. Each type has `icon`, `color`, `position`, `isDefault` and `issueCount` |
| `GET /api/hierarchy-schemes/:id` | none | `{ scheme }` |
| `POST /api/hierarchy-schemes` | `{ name, copyFromId?, mode? }` | `201 { scheme }`. Name 1 to 50 characters, unique (`400`, `field: 'name'`). Unknown `copyFromId` is `400`. `mode` (`strict`, `flexible`, `free`) applies to an empty scheme; with `copyFromId` it is `400 A copy keeps the mode of its source.` |
| `PATCH /api/hierarchy-schemes/:id` | any of `{ name, mode, maxDepth, depthLabels }` | `{ scheme }`. `maxDepth` is null or a whole number from 1 to 50. `depthLabels` has at most 50 entries, each trimmed and 1 to 50 characters. `maxDepth` and `depthLabels` are only for free mode (`400` on that field otherwise). Tightening the mode or lowering the max depth is `400` with `conflicts`. `{}` is `400 Nothing to update`. Renaming to its own name in another letter case is fine |
| `DELETE /api/hierarchy-schemes/:id` | none | `{ ok: true }`; `400` for the default scheme or one a project uses |
| `POST /api/hierarchy-schemes/:id/levels` | `{ name, position }` | `201`. `position` 0 to the number of levels |
| `PATCH /api/hierarchy-schemes/:id/levels/:levelId` | any of `{ name, position }` | `200`; `400` if it would break a link |
| `DELETE /api/hierarchy-schemes/:id/levels/:levelId` | none | `200`; `400` if refused |
| `POST /api/hierarchy-schemes/:id/types` | `{ levelId, name, icon, color, position? }` | `201`. Icons come from `ISSUE_TYPE_ICONS`, color is `#rrggbb`. A `levelId` of another scheme is `400 Level not found` |
| `PATCH /api/hierarchy-schemes/:id/types/:typeId` | any of `{ name, icon, color, levelId, position, isDefault: true }` | `200`; `400` if refused |
| `DELETE /api/hierarchy-schemes/:id/types/:typeId` | none | `200`; `400` if refused |

An id that isn't a uuid, or a scheme, level or type that isn't found (a level or type of another scheme counts
as unknown) gives `404 { error: 'Not found' }`.

**Using the settings pages.** `/settings/hierarchy-schemes` lists the schemes (levels as "Epic > Standard > Sub-task",
how many projects use each) with **Create scheme** ("Start from" a copy of any scheme, or empty), **Rename** and
**Delete** (asks first; a refusal shows in the page's alert). The Mode column shows "Strict", "Flexible", "Free" or "Free, up to 7 levels". A name opens `/settings/hierarchy-schemes/<id>`, the
editor of that scheme ("All schemes" goes back; `/settings/issue-hierarchy` redirects to the list). In the
editor each level is a card with its types. Use the buttons (rename, move
up/down, delete, add type) or drag the handles with the mouse: drag a level to reorder, drag a
type to reorder or into another level. Buttons are the keyboard path and every move is announced
to screen readers. "Add level" (top right) adds at the bottom; the "+" buttons between cards add
above, between and below. Above the levels, **Nesting rules** has three radio cards (Strict, Flexible, Free, each
with a small diagram; the arrow keys change the choice). Choosing Free shows **Max depth** and **Depth labels**
(one input per depth, "Add depth label", and a remove button for each). **Save rules** sends only what changed;
**Discard changes** goes back to the saved values. A refusal shows in the banner with "Show me (N)" and keeps your
choices. In a free scheme the level cards stay (they group the types here and in the type picker) but don't show
"Level N", and the intro says that levels don't limit nesting.

**Database.** Tables `hierarchy_scheme` (`id`, `name`, `mode` enum `strict`/`flexible`/`free` default `strict`,
`max_depth` 1 to 50 or null, `depth_labels` jsonb, `is_default`, `created_at`), `hierarchy_level` (`id`,
`scheme_id` cascade, `name`, `position`) and `issue_type` (`id`, `level_id` cascade, `name`, `icon`, `color`,
`position`, `is_default`), plus `project.scheme_id` (restrict), `issue.type_id`, `issue.parent_id` (restrict) and
`issue.rank` (unique). Migrations `0002` to `0004` added the hierarchy, seeded it and made the new columns `NOT NULL`.

**Migrations `0013` to `0015`** (schemes). `0013` creates `hierarchy_scheme` and adds the two nullable `scheme_id`
columns. `0014_seed_hierarchy_scheme` is hand-written data SQL: it inserts "Default (Jira-style)" and sets
`scheme_id` on every existing level and project (nothing else changes, `project.updated_at` included). `0015`
makes both columns `NOT NULL`, after which an API process still running the old code can't create levels or
projects, so run `npm run db:migrate` and then restart the API.

**Migrations `0016` to `0018`** (path and depth). `0016` adds `issue.depth` (`integer NOT NULL DEFAULT 0`) and `issue.path`
(`uuid[] NOT NULL DEFAULT '{}'`). `0017_backfill_issue_paths` is hand-written data SQL: one recursive statement that sets `depth`
and `path` on every issue that has a parent and writes no other column (`updated_at` included). `0018` adds the GIN index
`issue_path_idx` and the two checks. Nothing existing changes. After `npm run db:migrate`, restart the API: the old code can no
longer create or move child issues.

**Switching a project's scheme and moving between schemes** use one type mapping (`checkTypeMapping` in
`server/hierarchy/schemes.ts`): every type in use must map to a type of the target scheme, and every parent link
among the affected items must fit the target scheme's mode after mapping (exactly one level apart when strict, a
level above when flexible, anything when free), and no tree may go deeper than the target's max depth. Otherwise nothing is written and the
refusal lists the children in the way. The types are then replaced in one `UPDATE`. See `server/projects/scheme.ts`.

## Styling

SCSS only. Put shared values in `src/styles/_tokens.scss` and use them from any
SCSS file with `@use '../styles/tokens' as *;` (adjust the relative path).
`src/styles/global.scss` holds global base styles and is imported once in `main.tsx`.

Tokens cover the neutral palette, primary color, status colors, spacing, radii, fonts and
the app layout sizes (`$header-height`, `$sidenav-width`, `$layout-gutter`). Use these
instead of hard-coded values.

### Colour palettes

People pick a palette at `/settings/preferences` (user menu > Preferences): Indigo (the default), Forest and
Terracotta are light, Midnight and Carbon are dark. The choice applies straight away and is kept in `localStorage`
(`bracka.palette`), so it belongs to the browser, not the account: it doesn't follow someone to another device, and
people sharing a browser share it.

- The colour tokens are CSS variables (`$color-primary` is `var(--color-primary)`), and `src/styles/_palettes.scss`
  gives them their values for each palette. Sass colour functions can't be used on them.
- `applyPalette()` sets `data-palette` on `<html>`, plus the class `e-dark-mode` (Syncfusion's dark mode) for dark
  palettes. `main.tsx` calls it before the first render.
- For text on a `$color-primary` or `$color-error` background use `$color-on-primary` or `$color-on-error`, not white:
  those backgrounds are light in the dark palettes.
- To add a palette, add its colours to `_palettes.scss` (the map, and its id in the `@each` lists) and an entry with
  the same id to `PALETTES` in `src/features/preferences/palettes.ts`. Keep text contrast at 4.5:1 or more.

Fonts (Poppins for text, Inter for navigation, Zen Dots for the wordmark) are loaded from
Google Fonts by the `<link>` tags in `index.html`.

## Pickers (dropdowns, labels, dates)

Small controls are our own, styled with the tokens. **Don't add Syncfusion dropdowns, date pickers or other small
controls**: Syncfusion is only for the large components (see the next section).

| Component | Use it for |
|---|---|
| `Select` | A list of fixed choices. `multiple` shows checkboxes and stays open |
| `Combobox` | One choice from a list people search by typing. `allowClear` adds an option and a button that clear it |
| `TagInput` | Names as chips. Enter adds what was typed, Backspace removes the last one |
| `DatePicker` | A date, typed (`17 Dec 2026`, `2026-12-17`, or numbers in the browser's order) or chosen in the calendar |

- They follow the ARIA combobox pattern: focus stays in the control, and the list or calendar is announced through
  `aria-activedescendant`. Give the control an `id` and a `<label htmlFor>` (or `FormField`) to name it.
- Keys: arrows, Enter, Escape (closes only the list, not the dialog around it), typing to jump or search. In the
  calendar, PageUp / PageDown change the month, with Shift the year.
- `TagInput` reports its value when focus leaves it (or on Enter in the empty box), not for every chip, so the details
  panel saves once. Ctrl/Cmd+Enter hands over a typed label or date before the dialog submits.
- The shared look of the closed control is `.picker` in `components/Select/Select.scss`.

## Syncfusion

- The license key is registered in `src/main.tsx` before anything renders.
- Used for the large components only: the Kanban (`@syncfusion/ej2-react-kanban`), the List page's TreeGrid
  (`@syncfusion/ej2-react-treegrid`) and the rich text editor (`@syncfusion/ej2-react-richtexteditor`), with
  `@syncfusion/ej2-base` and the Material 3 theme.
  Add other component packages as you need them. **Keep new Syncfusion packages on the 35.2 line
  (`~35.2.x`)** so `ej2-base` isn't installed twice (`npm ls @syncfusion/ej2-base` should show one version).
- The rich text editor is only imported in `src/features/issues/fields/DescriptionEditor.tsx`, with its theme CSS
  (`rich-text-editor`) and `cssClass="issue-field"`; `fields.scss` restyles it under that class. It's lazy-loaded
  (`lazy(() => import(...))`), so it is a separate chunk that loads when a description is first opened.
- The TreeGrid is only imported in `src/features/list/ListTree.tsx`, which imports `styles/treegrid/index.css`.
  Our overrides are in `ListTree.scss` under `.list-tree`, using tokens only.
- Use the same theme for every component and import its CSS per component from
  `@syncfusion/ej2-material3-theme`, e.g. `import '@syncfusion/ej2-material3-theme/styles/kanban/index.css'`.
- Without a license key (for example in a fresh checkout), Syncfusion shows a trial banner at
  the top of the page. It goes away once `VITE_SYNCFUSION_LICENSE_KEY` is set.

## Testing

Tests use [Vitest](https://vitest.dev). `npm test` runs three projects:

| Project | Files | Environment |
|---|---|---|
| `web` | `src/**/*.test.tsx` | jsdom, with Testing Library (`@testing-library/react`, `user-event`, `jest-dom` matchers) |
| `shared` | `shared/**/*.test.ts` | Node |
| `server` | `server/**/*.test.ts` | Node, calling the API in-process against a **separate test database** |

**The test database.** Server tests never touch your dev database. They use the same local
Postgres and credentials as `DATABASE_URL` in `.env.local`, with `_test` added to the
database name (`pm` becomes `pm_test`). Before the server tests run,
`server/test/global-setup.ts` creates that database if it's missing and applies every
migration in `server/db/migrations`. The setup refuses to run against a database whose name
doesn't end in `_test`, or against a host that isn't on your machine. Postgres has to be
running (`npm run db:up`); the web and shared tests don't need it. To run one project:
`npm test -- --project web`.

**Writing API tests.** Use the helpers in `server/test/helpers.ts`:

```ts
beforeEach(resetDatabase)        // empties every table in the test database
afterAll(closeDatabase)
const { cookie } = await signUp() // a fresh synthetic user with a session
const res = await api('/api/issues', { cookie })
```

`resetDatabase()` also re-seeds the default hierarchy (Epic > Standard > Sub-task) and the default project
`BRK`, so every test starts with them; `defaultTypeIds()` returns the seeded type ids by name and
`defaultProjectId()` the id of `BRK`, `defaultSectionId()` the id of its first section and `defaultSchemeId()` the id of the default
hierarchy scheme (`seedDefaultProject` takes the scheme id). `createScheme` and `getHierarchy(cookie, schemeId?)` (in `tree-helpers.ts`)
and `switchScheme` (in `project-helpers.ts`) call the schemes API; `hierarchyPath()` is the URL prefix of the default scheme's level and type routes. `freeScheme(cookie, settings?)` (in `scheme-helpers.ts`) creates a free scheme (optionally with a max depth and depth labels) and `updateScheme(cookie, id, changes)` sends a `PATCH` and returns the raw response. `server/test/project-helpers.ts` has
`addToProject`, `removeFromProject`, `setSection`, `createSection`, `updateSection` and `deleteSection`. Issues inserted directly
(not through the API) need a `sectionId` when they have no parent. The `createIssue` and `listIssues` helpers in `server/test/tree-helpers.ts`
use `BRK` when no `projectId` is given. `resetDatabase()` also seeds the workflow "Default"; `defaultWorkflowId()` and `defaultStatusIds()` (`todo`, `in_progress`, `done`) return its ids,
and `server/test/workflow-helpers.ts` has `createWorkflow`, `getWorkflow`, `addStatus`, `statusIdsByName`, `setTransitions` and `expectWorkflowsConsistent` (I20 to I23).
Issues inserted directly need a `statusId`. `switchWorkflow` is in `project-helpers.ts`. `server/db/migrations.test.ts`
applies the migrations to a scratch `*_migration_test` database to check data survives them.

**Tree paths in tests.** An issue inserted straight into the database with a parent must also set `path` and `depth`:
wrap the rows in `withTreePaths(rows)` (`server/test/tree-helpers.ts`). Test files that write issues call
`afterEach(expectTreeConsistent)`, which compares every issue's `path` and `depth` with a recursive walk of `parent_id` (I19).

**Pickers and Syncfusion in web tests.** Our pickers run in jsdom and are tested in
`src/features/issues/fields/fields.test.tsx`. Syncfusion components don't, so page tests mock
`src/features/issues/fields` with the native-input fakes in `src/test/fakeFields.tsx` (which also keeps them short),
and the List page's tests replace `ListTree` (the only TreeGrid importer) with `src/test/fakeListTree.tsx`.
Check the real Syncfusion components by hand in a browser.

`server/app.ts` holds the Hono app (`server/index.ts` only starts the server), so tests call
it with `app.request()` and no port is opened. See `server/routes/issues.test.ts` and
`src/components/FormField/FormField.test.tsx` for examples.

## Development pipeline

A four-agent flow for building features with Claude Code, started with one command:

```
/pipeline Add due dates to issues
```

| Stage | Agent | Model / effort | Writes |
|---|---|---|---|
| 1. Spec | `planner` | Opus, high | `pipeline/<run>/spec.md`: exact files, routes, schema changes, numbered edge cases, test plan |
| 2. Checkpoint | you | | approve, revise or stop. Nothing is built until you approve |
| 3. Build | `coder` | Sonnet, medium | app code, generated migration, README updates, `build-notes-N.md` |
| 4. Test | `tester` | Sonnet, medium | tests and `test-report-N.md`. Report-only: bugs go back to the coder |
| 5. Review | `reviewer` | Opus, high | nothing (read-only); its verdict is saved as `review-N.md` |

Failed tests or requested changes go back to the coder at most **2 times** in total. An
approved run is committed to `feature/<slug>`, pushed, and opened as a **GitHub pull
request**; you merge it on GitHub. The pipeline never touches your dev database. If a run
generated a migration, apply it after merging with `npm run db:migrate`.

Before a run, the working tree must be clean (commit or stash first). To pick up a stopped
run: `/pipeline resume pipeline/<run-id>`. Feature briefs for multi-phase work live in
`pipeline/requests/` and are committed, so they're available on every machine (run folders
stay local). The agents, command and rules live in
`.claude/` and `CLAUDE.md`.

**Guardrails.** `.claude/settings.json` denies reading or editing `.env*` files and asks
before git commit, push, merge or reset, `docker compose … down`, Docker volume commands
and `npm run db:migrate`. `.claude/hooks/guard.mjs` runs before every shell, file and search
call. For everyone it blocks naming `.env` files, git diffs that don't exclude them,
printing secret environment variables, and recursive `grep`/`rg`. For the pipeline agents it
also blocks dependency installs, network calls, dev servers, `db:migrate`, direct database
tools and git writes, and limits what each agent may write (the planner only its spec, the
tester only tests, the reviewer nothing). Run its tests with
`node --test .claude/hooks/guard.test.mjs`.

## Production notes (not set up yet)

- Serve the built frontend and the API from the same origin (reverse proxy), set
  `CLIENT_ORIGIN` to the real HTTPS URL, and use a strong `BETTER_AUTH_SECRET`.
- Run the API with `tsx` or compile it; there is no production start script yet.
- Do not reuse the development Postgres password.
- `npm audit` reports moderate advisories from an old `esbuild` inside `drizzle-kit`.
  It is a development-only tool and is not part of the running app.

## Roadmap: organizations and workspaces

Planned, **not implemented**: one organization with multiple workspaces. The intended
approach is Better Auth's `organization` plugin (members and roles) with workspaces
modeled as its teams or as our own `workspace` table referencing the organization.
When this is built, document the schema and permission rules in this section.

## Changelog

- **Preferences page with colour palettes.** Added `/settings/preferences`, opened from the user menu, with five palettes: Indigo (the default, as before), Forest, Terracotta, and the dark Midnight and Carbon. The choice is remembered per browser. The colour tokens are now CSS variables, with their values in `src/styles/_palettes.scss`. No new dependencies and no migration.
- **Transitions: review fixes.** The Transitions dialog's hint for the rule being off no longer says the ticked boxes are kept (only the saved list is, and box changes are dropped on save). The README now covers the empty saved list, the status cell and the new `400` on `PATCH` and bulk edit.
- **Statuses and workflows (phase 2): transitions.** A workflow can now limit which status an item may move to from each status (table `workflow_transition`, `workflow.enforce_transitions`), edited under Transitions on the workflow's settings page. It's off by default, so nothing changes until you turn it on. When it's on, the server refuses other moves on `PATCH` and bulk edit, the board marks refused columns while dragging, and the status pickers list only allowed statuses. Added `PUT /api/workflows/:id/transitions`. Migration `0022` only adds. No new dependencies. Run `npm run db:migrate`, then restart the API.
- **Statuses and workflows (phase 1): custom statuses.** Statuses now belong to a workflow (tables `workflow`, `workflow_status`), and each project uses one (`project.workflow_id`). Workflows are managed at `/settings/workflows`, and a project's workflow is chosen when it's created or changed from the Projects page, mapping the statuses in use. Every status has a category (To do, In progress, Done) that drives progress and overdue, and items get a completed date (`issue.completed_at`). In the API, `statusId` replaces `status` on issues. Migrations `0019` to `0021` turn the three old statuses into the workflow "Default"; the old `issue.status` column is kept but no longer updated. No new dependencies. Run `npm run db:migrate`, then restart the API.
- **Workflows phase 1: review fixes.** Board column names stay put after a redraw, long status names wrap in the column header, the list ignores a `status` filter that names a status it does not offer, a category change locks the status's items in id order, and the loading and delete messages are accurate. The README now says when to run the migration check, lists the bulk edit's status errors and explains the lock correctly. No schema or API change.
- **Fix: blank cells in the List view.** Cells could disappear after an inline edit, a window resize or the first load, until the page was reloaded. The select and actions columns created their templates on every render, which made the Syncfusion wrapper clear the whole table. All templates are now created once. No new dependencies and no migration.
- **Create dialog layout.** The create-issue dialog is wider and has two columns: project, type, summary and description on the left, the other fields on the right. They stack on narrow screens.
- **Our own pickers.** The Syncfusion dropdowns, label input and date picker are replaced by our own `Select`, `Combobox`, `TagInput` and `DatePicker` (with `Popover`), styled with the tokens, everywhere they were used: the create dialog, the details panel, the list filters and cells, bulk edit, and the move, convert and delete-section dialogs. Syncfusion is now only used for the board, the list and the rich text editor. Removed the dependencies `@syncfusion/ej2-react-dropdowns` and `@syncfusion/ej2-react-calendars`; no new ones and no migration. Run `npm install`.
- **Flexible hierarchy (phase 3): fast trees and conversions.** Every issue now stores its `depth` and `path` (ancestor ids), so roll-ups, ancestors and subtrees no longer walk the tree. Migrations `0016` to `0018` add and fill them; nothing else changes. Added `GET /api/issues/:id/subtree?depth=` and `POST /api/issues/:id/promote`, and `POST /api/issues/:id/move` accepts `typeId`. The list's Actions menu has Make subtask of… (it replaces Move to…), Promote and Change type…, and the board's details panel has the first two. No new dependencies. Run `npm run db:migrate`, then restart the API.
- **Flexible hierarchy (phase 2): flexible and free modes.** A hierarchy scheme now has a mode, set under "Nesting rules" on its settings page: strict (the parent is exactly one level up, as before), flexible (any level above) or free (any item under any other). Free schemes can have a max depth (1 to 50 levels of items) and depth labels, shown on board cards and in the details panel as "Review · Task". Loosening is always allowed; tightening is refused with the list of items in the way. `POST` and `PATCH /api/hierarchy-schemes` accept the new settings. Existing schemes stay strict. No migration and no new dependencies. Restart the API.
- **Flexible hierarchy (phase 1): schemes per project.** Levels and issue types now belong to a hierarchy scheme (table `hierarchy_scheme`), and each project uses one (`project.scheme_id`). Schemes are managed at `/settings/hierarchy-schemes` (create, copy, rename, delete, edit), and a project's scheme is chosen when it's created or changed from the Projects page, mapping the types in use. Moving an item to a project on another scheme also asks for a type mapping. `/api/hierarchy-schemes` replaces `/api/hierarchy`, which is removed. Migrations `0013` to `0015` turn the existing hierarchy into the scheme "Default (Jira-style)", used by every project; nothing else changes. No new dependencies. Run `npm run db:migrate`, then restart the API.
- **Projects (phase 2): sections and multi-homing.** Projects have ordered sections (table `project_section`, `issue.section_id`), managed at `/p/<KEY>/sections`. An item without a parent can be in several projects (table `issue_project`), with its own section and order in each, one key, and its sub-items alongside. Added Group by section on the board, a Projects section in the details panel, and the section and membership routes. `GET /api/issues?projectId=` now also returns items added from other projects. Swimlane headers are now rendered as text, so a user or section name can't inject HTML. Migrations `0010` to `0012` give every project an "Untitled section" and put every item without a parent in it. No new dependencies. Run `npm run db:migrate`, then restart the API.
- **Projects (phase 1):** every issue now belongs to a project with its own key and numbering (tables `project`, `project_key_alias`, `issue_key_alias`; `issue.project_id`). Migrations `0007` to `0009` create the project Bracka (`BRK`), move every existing issue into it with its number unchanged, and replace the global number identity with a counter per project. Added the Projects page, a project switcher, board and list at `/p/<KEY>/…`, archiving, Move to another project, `/api/projects`, and `GET /api/issues/by-key/:key`. `GET` and `POST /api/issues` now require `projectId`. No new dependencies. Run `npm run db:migrate`, then restart the API.
- **Public repo rule:** `CLAUDE.md` now states the repository is public, so no real company, customer or personal data goes into code, tests, docs, briefs, commits or PRs.
- **Pipeline briefs in git:** `pipeline/requests/` (feature briefs such as the `platform/` roadmap) is now committed so it syncs between machines; pipeline run folders stay git-ignored.
- **Issue hierarchy (phase 3): List view.** Added the List page (`/list`, LIST in the side nav), built on the Syncfusion TreeGrid: the whole hierarchy as an expandable tree (expansion remembered per user), inline editing of summary, status, assignee, priority, dates, estimate and labels, drag and drop plus Move up/down and Move to… to reorder and re-parent (D1 checked in the UI and on the server), quick-add rows, search that keeps ancestors in view, filters and sorting kept in the URL, configurable columns saved per user, multi-select bulk edit through the new transactional `POST /api/issues/bulk` (at most 500 issues), and virtual scrolling for large lists. New dependency: `@syncfusion/ej2-react-treegrid`. No migration. Run `npm install`.
- **Issue hierarchy (phase 2): Jira-style create and edit.** Added assignee, reporter, priority, start and due dates, labels (new tables `label` and `issue_label`), estimate, and rich-text descriptions sanitized on the server (`description_format`). Migrations `0005` and `0006` (`0006` sets the reporter of existing issues to their creator). Added `GET /api/users` and `GET /api/labels`, the estimate sum in roll-ups, a rebuilt create dialog (Create another, the C shortcut, Ctrl/Cmd+Enter, a discard guard, Add child issue), an editable details panel with breadcrumb and child progress, and assignee, priority and due date on board cards with optional assignee swimlanes. New dependencies: `@syncfusion/ej2-react-dropdowns`, `@syncfusion/ej2-react-calendars`, `@syncfusion/ej2-react-richtexteditor`, `sanitize-html` (and `@types/sanitize-html`). Run `npm install` and `npm run db:migrate`.
- **Issue hierarchy (phase 1):** added customizable hierarchy levels and issue types (tables `hierarchy_level`, `issue_type`), plus `type_id`, `parent_id` and `rank` on issues. Migrations `0002` to `0004` seed Epic > Standard > Sub-task and make every existing issue a Task. Added hierarchy rules enforced on the server, the `/api/hierarchy` API, issue move, children and ancestors endpoints, roll-up counts, an Issue hierarchy settings page (HIERARCHY in the side nav), and type icons and parent keys on board cards. No new dependencies. Run `npm run db:migrate`.
- **Testing and the development pipeline:** added Vitest with Testing Library (dev dependencies
  `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/dom`,
  `@testing-library/user-event`, `@testing-library/jest-dom`), `npm test` and
  `npm run test:watch`, a separate `_test` database created and migrated automatically for
  server tests, API test helpers, and first tests for issues, `FormField` and shared helpers.
  Split the Hono app into `server/app.ts` so tests can call it without starting a server.
  Added the `/pipeline` Claude Code agents, settings and guard hook, rules in `CLAUDE.md`, and
  `pipeline/` to `.gitignore`. Run `npm install`.
- **Modal and docked SidePanel:** `SidePanel` is now docked in the Layout and squeezes the page
  instead of floating over it. The old floating behavior moved to a new centered `Modal`
  (used by Create issue). Added a read-only issue details panel opened by clicking a card.
  `Layout` now wraps the page in a row with a panel slot; `useModalFocus` gained a `modal` option.
- **Issue board:** added the `issue` table (migration `0001`), issues API, `requireAuth`
  middleware, shared issue types, the Syncfusion Kanban restyled to match the app, a create-issue
  dialog, `FormField`, and a Board page and nav item. Added dependencies
  `@syncfusion/ej2-react-kanban` and `zod`. Run `npm install` and `npm run db:migrate`.
- **App shell:** ported Layout, Header (with user menu and sign out), SideNav, PageHeader,
  PageButton and SidePanel from the relay project. Updated tokens to the relay palette,
  added Poppins/Inter/Zen Dots fonts and Phosphor icons. The signed-in home page now
  renders inside the Layout; sign out moved to the header menu. Added `useModalFocus`
  (relay's version was not available, so this one was written fresh).
- **Docs:** documented the database reset command and the
  `password authentication failed` cause (changed Postgres credentials after first start).
- **Fix:** `db:migrate` failed with `url: undefined` because drizzle-kit did not load
  `.env.local`. `drizzle.config.ts` now loads it.
- **Auth scaffold:** Postgres (Docker), Hono API, Better Auth email/password,
  login/register/protected-route UI, Drizzle migrations.
- **Linting:** ESLint instead of oxlint (typescript-eslint does not support
  TypeScript 7 yet, so TypeScript is pinned to 6.0).
- **Initial scaffold:** Vite + React + TypeScript, SCSS tokens/global styles,
  Syncfusion license registration.
