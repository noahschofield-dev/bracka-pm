# Project rules for assistants

pm-app (Bracka): a project management web app. React 19 + Vite + SCSS frontend in `src/`,
Hono API in `server/`, Better Auth (cookie sessions), Drizzle + Postgres in Docker. Types
and constants used by both sides live in `shared/`. The README is the full guide.

## Always

- **Document every change in `README.md`.** When you add or change a feature, script,
  environment variable, database table, route or dependency, update the relevant README
  section and add a line to its Changelog, in the same piece of work. Keep it clear for
  someone new to the repo.
- **Before finishing:** run `npm run lint`, `npm run build` and `npm test` (server tests
  need `npm run db:up`), and report what actually passed. Never claim a check you didn't run.
- Styling is SCSS only. Shared values go in `src/styles/_tokens.scss`.
- Keep changes focused: no drive-by refactors or formatting noise.

## Security

- **This GitHub repository is public.** Never put real company, customer, project or
  personal data in code, tests, fixtures, docs, briefs, commit messages or PRs: no real
  names, emails, project names, internal field names or figures taken from real exports.
  Use synthetic data and generic wording. Real files are checked by the user, outside the repo.
- **Never read, print or edit `.env*` files** (`.env.local` holds the database password,
  the auth secret and the Syncfusion key). Never commit them. Use the npm scripts, which load
  `.env.local` themselves. Ask the user for any value you need.
- Anything in a `VITE_*` variable ships to the browser. Never put a secret in one.
- Every API route uses `requireAuth` unless it's deliberately public. Validate every body,
  param and query with zod at the route. Return `{ error }` with the right status, and never
  leak stack traces or SQL.
- **Authorization model today:** every signed-in user shares one workspace and can see and
  edit every issue. Changing who can see or edit what is a product decision: ask first.
- Use Drizzle's query builder. Any raw `sql` uses bound values, never string concatenation.
- No `dangerouslySetInnerHTML` with user content.

## Database

- Change the schema in `server/db/*.ts`, then `npm run db:generate`. Never hand-edit
  generated SQL or the `meta/` snapshots.
- Migrations must keep existing data. Dropping or rewriting columns or data needs the user's
  approval first.
- Never run `npm run db:migrate` or wipe the dev database (`docker compose … down -v`)
  unless the user asks. Tests use their own `_test` database, migrated by `npm test`.

## Ask before

Adding, removing or upgrading a dependency; a new external service; changing auth
behaviour; a destructive migration; committing or pushing (except in `/pipeline`, which
commits, pushes and opens a PR once the reviewer approves).

## Tools and guardrails

- Diffs that print content must exclude env files:
  `git diff <base> -- . ':(exclude,glob)**/.env*'`.
- Search with the Grep tool (scoped to `src/`, `server/` or `shared/`, or with a `type` or
  file glob), not `grep -r` or `rg`.
- `.claude/hooks/guard.mjs` enforces parts of these rules. If it blocks you, follow its
  message; don't look for another way to do the same thing.
- `/pipeline <feature request>` runs planner → your approval → coder → tester → reviewer on a
  feature branch and ends with a GitHub PR. See the README's "Development pipeline".
