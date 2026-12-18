// Tests for guard.mjs. Run with: node --test .claude/hooks/guard.test.mjs
// Each case feeds the hook the JSON Claude Code would send and checks the
// exit code (0 = allowed, 2 = blocked).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const guard = join(here, "guard.mjs");
const ROOT = "C:\\Users\\dev\\pm-app";

function run(tool_name, tool_input, agent_type) {
  const input = { tool_name, tool_input, cwd: ROOT, ...(agent_type ? { agent_type } : {}) };
  const r = spawnSync(process.execPath, [guard], {
    input: JSON.stringify(input),
    env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
    encoding: "utf8",
  });
  return r.status;
}
const bash = (command, agent) => run("Bash", { command }, agent);
const file = (tool, rel, agent) => run(tool, { file_path: `${ROOT}\\${rel.replace(/\//g, "\\")}` }, agent);
const ok = (s) => assert.equal(s, 0);
const no = (s) => assert.equal(s, 2);

const EXCL = `':(exclude,glob)**/.env*'`;

test(".env files are blocked everywhere", () => {
  no(file("Read", ".env.local"));
  no(file("Read", ".env.example"));
  no(file("Edit", ".env.local", "coder"));
  no(bash("cat .env.local"));
  no(bash("tsx watch --env-file=.env.local server/index.ts"));
  no(bash("ls -a && cat .*"));
  no(bash("echo $DATABASE_URL"));
  no(bash("echo $env:BETTER_AUTH_SECRET"));
  no(bash("printenv"));
  ok(bash("node -e \"console.log(process.env.CI)\""));
  ok(bash("npm run dev"));
});

test("git diffs must exclude .env files", () => {
  no(bash("git diff"));
  no(bash("git show HEAD"));
  no(bash("git log -p -3"));
  ok(bash(`git diff abc123 -- . ${EXCL}`));
  ok(bash("git diff --stat abc123"));
  ok(bash("git show HEAD:server/app.ts"));
  ok(bash("git log --oneline -10"));
});

test("recursive shell search is blocked; the Grep tool must be scoped", () => {
  no(bash("grep -rn requireAuth server"));
  no(bash("rg requireAuth"));
  no(bash("git grep secret"));
  no(run("Grep", { pattern: "x" }));
  no(run("Grep", { pattern: "x", path: ROOT }));
  ok(run("Grep", { pattern: "x", path: ROOT, glob: "*.ts" }));
  ok(run("Grep", { pattern: "x", type: "ts" }));
  ok(run("Grep", { pattern: "requireAuth", path: `${ROOT}\\server` }));
});

test("planner writes only spec.md and runs read-only commands", () => {
  ok(file("Write", "pipeline/2026-12-17-x/spec.md", "planner"));
  no(file("Write", "server/app.ts", "planner"));
  ok(bash("git log --oneline -5", "planner"));
  ok(bash("npm run lint", "planner"));
  no(bash("npm install zod", "planner"));
  no(bash("echo hi > notes.txt", "planner"));
  no(bash("curl https://example.com", "planner"));
});

test("reviewer is read-only but can run every check", () => {
  no(file("Write", "pipeline/2026-12-17-x/review-1.md", "reviewer"));
  no(file("Edit", "server/app.ts", "reviewer"));
  ok(bash(`git diff abc -- . ${EXCL}`, "reviewer"));
  ok(bash("npm test 2>&1 | tail -40", "reviewer"));
  ok(bash("npm run build", "reviewer"));
  ok(bash("npm run db:up", "reviewer"));
  ok(bash("docker ps", "reviewer"));
  no(bash("npm run db:migrate", "reviewer"));
  no(bash("git commit -m x", "reviewer"));
  no(bash("node script.js", "reviewer"));
});

test("tester writes tests and its report, not app code", () => {
  ok(file("Write", "server/routes/issues.test.ts", "tester"));
  ok(file("Write", "src/features/issues/CreateIssueModal.test.tsx", "tester"));
  ok(file("Edit", "server/test/helpers.ts", "tester"));
  ok(file("Write", "pipeline/2026-12-17-x/test-report-1.md", "tester"));
  no(file("Edit", "server/routes/issues.ts", "tester"));
  no(file("Edit", "vitest.config.ts", "tester"));
  no(file("Edit", ".claude/hooks/guard.mjs", "tester"));
  ok(bash("npm test", "tester"));
  ok(bash("npm run db:up", "tester"));
  no(bash("npx vitest", "tester"));
  no(bash("npm run dev", "tester"));
  no(bash("psql -h localhost -p 5433 -U pm", "tester"));
  no(bash("git add .", "tester"));
});

test("coder builds but doesn't touch git, deps, the dev database or the guard", () => {
  ok(file("Edit", "server/routes/issues.ts", "coder"));
  ok(file("Write", "server/db/project-schema.ts", "coder"));
  ok(file("Edit", "README.md", "coder"));
  ok(file("Write", "pipeline/2026-12-17-x/build-notes-1.md", "coder"));
  no(file("Edit", "pipeline/2026-12-17-x/spec.md", "coder"));
  no(file("Edit", ".claude/settings.json", "coder"));
  no(file("Edit", "CLAUDE.md", "coder"));
  ok(bash("npm run lint && npm run build && npm test", "coder"));
  ok(bash("npm run db:generate", "coder"));
  no(bash("npm run db:migrate", "coder"));
  no(bash("npm run auth:schema", "coder"));
  no(bash("drizzle-kit push", "coder"));
  no(bash("docker compose down -v", "coder"));
  no(bash("docker volume rm pm-app_pm_pgdata", "coder"));
  no(bash("npm install date-fns", "coder"));
  no(bash("git commit -am wip", "coder"));
  no(bash("rm -rf src/old", "coder"));
  ok(bash("rm src/pages/HomePage.tsx", "coder"));
});

test("main session keeps normal git and npm, with the shared rules", () => {
  ok(bash("git switch -c feature/x"));
  ok(bash("git add -- server/app.ts && git commit -m 'feat: x'"));
  ok(bash("npm run db:migrate"));
  ok(file("Write", "pipeline/2026-12-17-x/review-1.md"));
  no(bash("git diff"));
  no(bash("cat .env.local"));
});

test("unparseable input fails closed", () => {
  const r = spawnSync(process.execPath, [guard], { input: "not json", encoding: "utf8" });
  assert.equal(r.status, 2);
});
