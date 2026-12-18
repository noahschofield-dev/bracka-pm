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
| UI components | Syncfusion (Community License), Material 3 theme; own app shell components (see "UI components") |
| Issue board | Syncfusion Kanban (`@syncfusion/ej2-react-kanban`), restyled to match the app |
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
├── shared/                   Types/constants used by BOTH the API and the frontend (issue.ts, hierarchy.ts, rank.ts, api.ts)
├── eslint.config.js          Browser rules for src/, Node rules for server/
├── vitest.config.ts          Test projects: web (jsdom), shared, server (test database)
├── CLAUDE.md                 Rules for AI assistants
├── .claude/                  Claude Code agents, /pipeline command, settings and guard hook
├── pipeline/                 Pipeline run folders (git-ignored)
├── server/                   Node API (not bundled with the frontend)
│   ├── app.ts                Hono app: mounts auth, issues, hierarchy, health, example protected route
│   ├── index.ts              Starts the HTTP server for app.ts
│   ├── test/                 Test database setup and API test helpers
│   ├── middleware/requireAuth.ts   Rejects requests without a session (401)
│   ├── routes/issues.ts      Issues API (list, create, update, move, children, ancestors)
│   ├── routes/hierarchy.ts   Issue hierarchy API (levels and issue types)
│   ├── hierarchy/            rules.ts (the one place hierarchy rules live), queries.ts (roll-ups, ancestors), defaults.ts (default hierarchy)
│   ├── auth.ts               Better Auth configuration
│   ├── env.ts                Reads and validates server env vars
│   └── db/
│       ├── index.ts          pg Pool + Drizzle instance
│       ├── schema.ts         Schema entry point: re-exports every table file
│       ├── issue-schema.ts   The `issue` table
│       ├── hierarchy-schema.ts   The `hierarchy_level` and `issue_type` tables
│       ├── auth-schema.ts    GENERATED auth tables (user, session, account, verification)
│       └── migrations/       SQL migrations (commit these)
└── src/                      React frontend
    ├── main.tsx              Registers Syncfusion license, mounts the app
    ├── App.tsx               Routes (public, protected, inside Layout)
    ├── lib/auth-client.ts    Better Auth client (useSession, signIn, signUp, signOut)
    ├── lib/api.ts            apiRequest + ApiError (keeps the `field` and `conflicts` of an error body)
    ├── auth/ProtectedRoute.tsx   Redirects to /login when signed out
    ├── hooks/useModalFocus.ts    Focus handling for Modal and SidePanel
    ├── features/issues/      api.ts (fetch helpers), CreateIssueModal (create form), IssueDetailsPanel
    ├── features/hierarchy/   Issue hierarchy settings: HierarchyEditor, LevelModal, IssueTypeModal, ConflictAlert, IssueTypeIcon
    ├── components/
    │   ├── Layout/           Signed-in frame: Header + SideNav + routed page
    │   ├── Header/           Top bar: menu toggle, BRACKA wordmark, user menu (sign out)
    │   ├── SideNav/          Left navigation (items in SideNavData.tsx)
    │   ├── PageHeader/       Page title row with optional action buttons
    │   ├── Buttons/          PageButton (primary / secondary / tertiary / danger)
    │   ├── Modal/            Centered dialog over a dimmed page
    │   ├── SidePanel/        Docked right panel that squeezes the page
    │   ├── FormField/        Label + error wrapper and the `.form-control` input style
    │   └── KanbanBoard/      Syncfusion Kanban + our style overrides and card template
    ├── pages/                LoginPage, RegisterPage, HomePage, BoardPage, IssueHierarchyPage
    ├── test/setup.ts         Testing Library setup for frontend tests
    └── styles/               _tokens.scss (variables), global.scss (base styles)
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
generate again.

Postgres is exposed on `localhost:5433` (not 5432, to avoid clashing with a local
Postgres). Connect with any client using the credentials in `.env.local`.

## UI components

These are our own components (ported from the `relay` project), styled with the
tokens in `_tokens.scss`. Each has a plain `.scss` file next to it using BEM-style class names.

- **Layout** (`components/Layout`): wraps every signed-in page. Add a page by putting its
  `<Route>` inside the `<Route element={<Layout />}>` block in `src/App.tsx`, and add a
  nav entry in `components/SideNav/SideNavData.tsx`. The side nav collapses with the
  header's menu button.
- **Header**: shows the BRACKA wordmark and a user menu (initials button, email, Sign out).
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

Icons come from `@phosphor-icons/react` (import names end in `Icon`, e.g. `HouseIcon`).

## Issues and the board

The **Board** page (`/boards`, "BOARDS" in the side nav) shows issues as cards in three columns:
To do, In progress and Done. Issues live in Postgres; all signed-in users see the same board.

**Using it**
- **Create issue** (top right) opens a centered dialog (`Modal`): title (required), description,
  status. The new card appears in its column immediately.
- **Click a card** to open its details in a docked `SidePanel` next to the board (the board
  squeezes to fit). Clicking another card switches it; the X or Escape closes it. Read-only for now.
- **Drag a card** to another column to change its status. The change is saved right away. If
  saving fails, an error banner appears and the board reloads from the server.
- Cards show the issue number (`BRK-<number>`) and "Unassigned" with a profile icon. There are
  no assignees yet. Each card also shows its **type icon** (accessible name = the type name)
  before the key, and, when the issue has a parent, the parent's key (for example `BRK-3`) above
  the title. If the issue types fail to load, the board still works, cards just show no icon, and
  a banner says "Could not load issue types".
- Not built yet: editing or deleting issues, reordering cards on the board (the order comes from
  `rank`, but dragging only changes status), assignees, choosing a type or parent in the Create
  dialog (new issues get the default type; use the API for now).
  Double-clicking a card does nothing on purpose (Syncfusion's built-in edit dialog is disabled
  because it does not match the app).

**Data model** (`server/db/issue-schema.ts`, table `issue`)

| Column | Notes |
|---|---|
| `id` | uuid, primary key |
| `number` | auto-incrementing, unique. Shown as `BRK-<number>` |
| `title` | required, max 200 characters |
| `description` | optional, max 5000 characters |
| `status` | enum `todo` / `in_progress` / `done` (default `todo`) |
| `type_id` | the issue's type (`issue_type`), required. Its level is the type's level |
| `parent_id` | optional parent issue, on the level directly above (see "Issue hierarchy") |
| `rank` | fractional string key, unique. Orders issues (see "Issue hierarchy") |
| `created_by` | user id; set to null if that user is deleted |
| `created_at`, `updated_at` | `timestamptz` (timezone-aware, so database and server times agree) |

Statuses and the `Issue` type live in `shared/issue.ts`, imported by both the API and the
frontend. To add a status, add it there, run `npm run db:generate` + `npm run db:migrate`,
and it appears as a new column automatically.

**API** (all require a signed-in user; otherwise `401`). JSON in and out.

| Method and path | Body | Result |
|---|---|---|
| `GET /api/issues` | none | `{ issues: Issue[] }` in rank order (the same as oldest first until something is moved). Each issue has `typeId`, `parentId`, `rank` and `rollup` |
| `POST /api/issues` | `{ title, description?, status?, typeId?, parentId? }` | `201 { issue }`; `400 { error, field? }` if invalid. Without `typeId` the default type is used (or the first type on the level below the parent, when only `parentId` is given) |
| `PATCH /api/issues/:id` | any of `{ title, description, status, typeId, parentId }` (`parentId: null` removes the parent) | `{ issue }`; `404` if not found; `400` if empty/invalid or a hierarchy rule refuses it |
| `POST /api/issues/:id/move` | any of `{ parentId, beforeId, afterId }` (not both `beforeId` and `afterId`) | `{ issue }`. Re-parents and/or places the issue next to a sibling |
| `GET /api/issues/:id/children` | none | `{ issues }`: direct children in rank order |
| `GET /api/issues/:id/ancestors` | none | `{ issues }`: the parent chain, root first, without the issue itself |

Error bodies are `{ error }`, plus `field` (the request field it is about) for validation and rule
errors, plus `conflicts` (`{ count, issues: [{ id, number, title }] }`, at most 50 listed) when
issues are in the way of a hierarchy change.

**How the board is built** (`components/KanbanBoard`, `pages/BoardPage.tsx`)
- `BoardPage` loads issues and owns the state; `KanbanBoard` just renders them and reports
  drops through `onMoveIssue`.
- Card contents and column headers use our own templates. All Syncfusion styling is overridden
  in `KanbanBoard.scss`, scoped under `.kanban-board`. Syncfusion's theme uses long selectors, so
  the overrides repeat that chain instead of using `!important`.
- Gotchas worth knowing:
  - The card's unique field is `id`. The issue code is called `code`, not `key`, because React
    reserves the `key` prop name and a template would receive `undefined`.
  - Syncfusion does not re-render column header templates after a drag, so `KanbanBoard`
    calls `refresh()` when the per-column counts change (and the header reads counts from a ref).
  - The board needs a fixed-height parent (the Layout's content area provides one).

**Adding swimlanes later:** once issues have an assignee (or other grouping field), add
`swimlaneSettings={{ keyField: 'assignee' }}` to `KanbanComponent` and include that field in the
card records. Not enabled now because every issue is "Unassigned".

**Note:** issues are not yet scoped to a workspace (see the roadmap below).

## Issue hierarchy

Every issue has a **type**. Types live on ordered **levels**, and an issue's parent must be on
the level **directly above** its own. You can add as many levels and types as you like on the
**Issue hierarchy** settings page (`/settings/issue-hierarchy`, "HIERARCHY" in the side nav).
The hierarchy is global: every signed-in user shares it and may edit it (like everything else
today). When workspaces arrive, `hierarchy_level` gets a `workspace_id`.

**Concepts**
- **Level:** a named row in the hierarchy, top first (position 0 is the top). A level can hold
  several types, or none yet.
- **Type:** a name, an icon and a color on one level. Names are unique (case-insensitive), levels
  among levels and types across the whole hierarchy, 1 to 50 characters.
- **Default type:** exactly one type is the default (Task at first). `POST /api/issues` without a
  `typeId` uses it, so the Create dialog keeps working. It can't be deleted; make another type the
  default first.
- **Parents:** top-level issues have no parent. Issues below the top level may have no parent
  too, but if they have one it must be on the level directly above.
- **Statuses and keys** don't depend on the type: every type uses To do / In progress / Done and
  `BRK-<number>`.

**The default hierarchy** (seeded by migration `0003_seed_default_hierarchy`): the levels are
Epic (type Epic), then Standard (types Story, Task, Bug), then Sub-task (type Sub-task).
Existing issues became parentless Tasks, with ranks in `number` order.

**Rules.** All of them live in `server/hierarchy/rules.ts`; routes never re-implement them.
Violations return `400` with a plain message, `field` and, when issues are in the way, `conflicts`.
The server never rewrites or detaches data to make a change fit; it refuses instead.
- A parent must be one level above the child, and nothing can be its own ancestor.
- Changing an issue's type to another level is refused if its parent or any child would no
  longer be exactly one level apart. Changing to a type on the same level is always fine.
- Renaming a level or type, and changing icon or color, is always allowed.
- Adding a level at the very top or bottom is always allowed. Adding one in between is refused
  while issues have parents across that gap.
- Reordering levels, or moving a type to another level, is refused while it would break a link.
- Deleting a level is refused if it is the only level, holds the default type, or any of its
  types is in use. Deleting a type is refused if it is the default or in use.
- On the settings page a refusal shows a banner with the message and "Show me (N)", which lists
  up to 50 of the affected issues.

**Ranks.** `issue.rank` is a fractional string key (base 62, the format of the public-domain
*fractional-indexing* algorithm, ported to `shared/rank.ts` so there's no dependency).
`rankBetween(a, b)` returns a key between two others, so a reorder writes one row. There is
**one global order**: a move places the issue immediately after or before a sibling in that
order. Always compare ranks by plain code-unit order: SQL `COLLATE "C"` (the exported
`rankOrder`) and JS `<`, **never** `localeCompare` or the database's default collation.

**Roll-ups.** `rollup` on an issue is `{ done, total }` across all descendants at every depth,
or `null` for an issue with no children. The issue's own status isn't counted. There is no
estimate sum yet.

**Concurrency.** Every hierarchy edit, issue create, type/parent change and move runs in one
transaction that first takes a Postgres advisory lock (`withHierarchyLock`), so checks and writes
can't race. Status or title edits (board drags) don't take the lock.

**Hierarchy API** (all require a signed-in user; every mutation returns the whole `{ hierarchy }`)

| Method and path | Body | Result |
|---|---|---|
| `GET /api/hierarchy` | none | `{ hierarchy: { levels: [{ id, name, position, types: [...] }] } }`. Each type has `icon`, `color`, `position`, `isDefault` and `issueCount` |
| `POST /api/hierarchy/levels` | `{ name, position }` | `201`. `position` 0 to the number of levels |
| `PATCH /api/hierarchy/levels/:id` | any of `{ name, position }` | `200`; `400` if it would break a link |
| `DELETE /api/hierarchy/levels/:id` | none | `200`; `400` if refused |
| `POST /api/hierarchy/types` | `{ levelId, name, icon, color, position? }` | `201`. Icons come from `ISSUE_TYPE_ICONS`, color is `#rrggbb` |
| `PATCH /api/hierarchy/types/:id` | any of `{ name, icon, color, levelId, position, isDefault: true }` | `200`; `400` if refused |
| `DELETE /api/hierarchy/types/:id` | none | `200`; `400` if refused |

**Using the settings page.** Each level is a card with its types. Use the buttons (rename, move
up/down, delete, add type) or drag the handles with the mouse: drag a level to reorder, drag a
type to reorder or into another level. Buttons are the keyboard path and every move is announced
to screen readers. "Add level" (top right) adds at the bottom; the "+" buttons between cards add
above, between and below.

**Database.** Tables `hierarchy_level` (`id`, `name`, `position`) and `issue_type` (`id`,
`level_id` cascade, `name`, `icon`, `color`, `position`, `is_default`), plus `issue.type_id`,
`issue.parent_id` (restrict) and `issue.rank` (unique). Migrations `0002` to `0004` add them,
seed the default hierarchy and make the new columns `NOT NULL`.

## Styling

SCSS only. Put shared values in `src/styles/_tokens.scss` and use them from any
SCSS file with `@use '../styles/tokens' as *;` (adjust the relative path).
`src/styles/global.scss` holds global base styles and is imported once in `main.tsx`.

Tokens cover the neutral palette, primary color, status colors, spacing, radii, fonts and
the app layout sizes (`$header-height`, `$sidenav-width`, `$layout-gutter`). Use these
instead of hard-coded values.

Fonts (Poppins for text, Inter for navigation, Zen Dots for the wordmark) are loaded from
Google Fonts by the `<link>` tags in `index.html`.

## Syncfusion

- The license key is registered in `src/main.tsx` before anything renders.
- Installed: `@syncfusion/ej2-base`, the Material 3 theme and the Kanban
  (`@syncfusion/ej2-react-kanban`). Add other component packages as you need them.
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

`resetDatabase()` also re-seeds the default hierarchy (Epic > Standard > Sub-task), so every test
starts with it; `defaultTypeIds()` returns the seeded type ids by name. `server/db/migrations.test.ts`
applies the migrations to a scratch `*_migration_test` database to check data survives them.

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
run: `/pipeline resume pipeline/<run-id>`. The agents, command and rules live in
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
