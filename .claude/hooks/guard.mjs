#!/usr/bin/env node
/**
 * pm-app guard: a PreToolUse hook for every Claude Code session in this repo,
 * including the pipeline subagents (planner, coder, tester, reviewer).
 *
 * It backs up the rules in CLAUDE.md. It isn't the only line of defence:
 * the deny rules in .claude/settings.json and each agent's tool list come
 * first. It matches command text, so it stops the mistakes an agent makes
 * in normal use. It isn't a sandbox against a determined adversary.
 *
 * Exit 0 lets the tool call run. Exit 2 blocks it and sends stderr back to
 * Claude. Any unexpected error also blocks (fail closed).
 *
 * Plain Node, no dependencies. Tests: node --test .claude/hooks/guard.test.mjs
 * See README.md → "Development pipeline".
 */
import { readFileSync } from "node:fs";

const PIPELINE = new Set(["planner", "coder", "tester", "reviewer"]);
const READ_ONLY = new Set(["planner", "reviewer"]);

/** The one spelling of "exclude every .env file" that git commands may use. */
const ENV_PATHSPEC = /(["']):\(exclude,glob\)\*\*\/\.env\*\1/g;
const ENV_PATHSPEC_TEXT = `':(exclude,glob)**/.env*'`;
const EXCLUDED = "__ENV_EXCLUDED__";

const ENV_FILE = /(^|\/)\.env(\.[^/]*)?$/i;
/** Variables in .env.local that hold secrets. */
const SECRET_VARS = "DATABASE_URL|BETTER_AUTH_SECRET|POSTGRES_PASSWORD|VITE_SYNCFUSION_LICENSE_KEY";

function block(reason) {
  process.stderr.write(`Blocked by the pm-app guard (.claude/hooks/guard.mjs): ${reason}\n`);
  process.exit(2);
}

// ---------------------------------------------------------------- paths

const slash = (p) => String(p ?? "").replace(/\\/g, "/");
/** Git Bash writes C:\x as /c/x. */
const fromGitBash = (p) => p.replace(/^\/([a-zA-Z])(\/|$)/, "$1:/");

/** Path relative to the project root, "" for the root, null if outside it. */
function relPath(p, root) {
  const a = fromGitBash(slash(p));
  const r = fromGitBash(slash(root)).replace(/\/+$/, "");
  if (!/^([a-zA-Z]:)?\//.test(a)) return a.replace(/^(\.\/)+/, "");
  const windows = /^[a-zA-Z]:/.test(r);
  const A = windows ? a.toLowerCase() : a;
  const R = windows ? r.toLowerCase() : r;
  if (A === R) return "";
  if (A.startsWith(R + "/")) return a.slice(r.length + 1);
  return null;
}

function checkSensitivePath(p) {
  if (ENV_FILE.test(slash(p))) {
    block(".env files (.env.local, .env.example and the rest) are off limits. Ask the user for any non-secret value you need.");
  }
}

// ---------------------------------------------------------------- file tools

const TEST_FILE = /(^|\/)[^/]+\.test\.(ts|tsx)$/i;

const WRITE_SCOPE = {
  planner: (r) => /^pipeline\/[^/]+\/spec\.md$/i.test(r),
  reviewer: () => false,
  tester: (r) =>
    TEST_FILE.test(r) ||
    /^(src|server)\/test\//i.test(r) ||
    /(^|\/)(__fixtures__|fixtures)\//i.test(r) ||
    /^pipeline\/[^/]+\/test-report-\d+\.md$/i.test(r),
  coder: (r) => !/^pipeline\//i.test(r) || /^pipeline\/[^/]+\/build-notes-\d+\.md$/i.test(r),
};

const SCOPE_HELP = {
  planner: "The planner writes only pipeline/<run>/spec.md.",
  reviewer: "The reviewer is read-only. Put the review in your final message and the /pipeline command saves it.",
  tester:
    "The tester writes tests (*.test.ts, *.test.tsx, src/test/, server/test/, fixtures) and pipeline/<run>/test-report-N.md. Report app bugs; don't fix them.",
  coder: "Inside pipeline/, the coder writes only build-notes-N.md.",
};

function checkFile(tool, file, ctx) {
  checkSensitivePath(file);
  if (!ctx.pipeline || tool === "Read") return;
  const rel = relPath(file, ctx.root);
  if (rel === null) block(`${ctx.agent} may only write inside the project folder.`);
  if (/^(\.claude(\/|$)|CLAUDE\.md$)/i.test(rel)) block("pipeline agents can't change .claude/ or CLAUDE.md.");
  if (!WRITE_SCOPE[ctx.agent](rel)) block(`${ctx.agent} can't write ${rel}. ${SCOPE_HELP[ctx.agent]}`);
}

// ---------------------------------------------------------------- Grep tool

const SAFE_GREP_ROOT = /^(src|server|shared|pipeline|\.claude|public)(\/|$)/i;

function checkGrep(args, ctx) {
  const path = String(args.path ?? "");
  const glob = String(args.glob ?? "").trim();
  const type = String(args.type ?? "").trim();
  if (path) checkSensitivePath(path);
  if (/\.env/i.test(glob) && !glob.startsWith("!")) block("don't search .env files.");
  const rel = path ? relPath(path, ctx.root) : "";
  if (rel === null) {
    if (ctx.pipeline) block("search inside the project folder only.");
    return;
  }
  if (rel && SAFE_GREP_ROOT.test(rel)) return;
  if (type) return;
  if (glob.startsWith("!**/.env")) return;
  if (glob && /\*\.[\w{]/.test(glob)) return; // *.ts, **/*.{ts,tsx}
  block(
    "a search from the repo root can reach .env.example. Narrow `path` to src/, server/ or shared/, or set `type` (e.g. \"ts\") or a file glob such as \"*.tsx\".",
  );
}

// ---------------------------------------------------------------- shell

/** Split on ; && || | & and newlines, outside quotes. */
function splitSegments(text) {
  const out = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      cur += c;
      if (c === "\\" && quote === '"' && i + 1 < text.length) cur += text[++i];
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
      continue;
    }
    if (c === ";" || c === "\n" || c === "|" || c === "&") {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function tokenize(segment) {
  const tokens = segment.match(/"(?:\\.|[^"\\])*"|'[^']*'|\S+/g) ?? [];
  let i = 0;
  // Leading VAR=value assignments and grouping characters.
  while (i < tokens.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]) || /^[({]+$/.test(tokens[i]))) i++;
  return tokens.slice(i).map((t) => t.replace(/^[({]+/, "").replace(/^["']|["']$/g, ""));
}

/** git's subcommand and the arguments after it, skipping global options. */
function gitParts(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C" || args[i] === "-c") i += 2;
    else i += 1;
  }
  return { sub: args[i] ?? "", rest: args.slice(i + 1) };
}

const NAMES_ONLY = /^--(stat|name-only|name-status|numstat|shortstat|dirstat|summary|no-patch)\b|^-s$/;

function gitNeedsEnvExclusion(sub, rest, excluded) {
  if (excluded) return false;
  if (rest.some((t) => NAMES_ONLY.test(t))) return false;
  if (["diff", "difftool", "format-patch", "range-diff"].includes(sub)) return true;
  if (sub === "show") return !rest.some((t) => /^[^-][^:]*:.+/.test(t)); // git show <rev>:<path> names its file
  if (sub === "log" || sub === "whatchanged") return rest.some((t) => /^(-p|-u|--patch|--cc)$/.test(t));
  if (sub === "stash") return rest[0] === "show" && rest.some((t) => /^(-p|--patch)$/.test(t));
  return false;
}

const GIT_READ_ONLY = new Set([
  "status", "diff", "log", "show", "rev-parse", "merge-base", "ls-files", "describe",
  "blame", "shortlog", "whatchanged", "rev-list", "--version", "version", "help",
]);
const GIT_BRANCH_LIST_FLAGS = new Set(["--show-current", "-a", "--all", "-r", "--remotes", "-v", "-vv", "--list"]);

function gitIsReadOnly(sub, rest) {
  if (GIT_READ_ONLY.has(sub)) return true;
  if (sub === "branch") return rest.every((t) => GIT_BRANCH_LIST_FLAGS.has(t));
  if (sub === "stash") return rest[0] === "list" || rest[0] === "show";
  if (sub === "remote") return rest.length === 0 || (rest.length === 1 && rest[0] === "-v");
  return false;
}

const GIT_WRITE = new Set([
  "commit", "push", "pull", "fetch", "merge", "rebase", "reset", "checkout", "switch", "restore",
  "stash", "clean", "tag", "cherry-pick", "revert", "am", "apply", "rm", "mv", "add", "worktree",
  "remote", "config", "gc", "update-ref", "filter-branch", "filter-repo", "notes", "submodule",
  "init", "clone", "bisect", "branch", "update-index", "replace", "prune",
]);

const PKG_WRITE = new Set([
  "install", "i", "ci", "add", "uninstall", "remove", "rm", "un", "update", "up", "upgrade",
  "link", "exec", "x", "dlx", "create", "init", "publish", "audit", "dedupe", "prune",
]);

/** npm scripts the pipeline agents may not run. */
const BLOCKED_SCRIPTS = {
  dev: "starts long-running servers with the real .env.local",
  "dev:web": "starts a long-running server",
  "dev:server": "starts a long-running server with the real .env.local",
  preview: "starts a long-running server",
  "db:migrate": "changes the dev database. Generate the migration with `npm run db:generate`; the test database is migrated automatically by `npm test`, and the user applies it to dev",
  "db:studio": "opens the dev database",
  "db:down": "stops the user's database",
  "auth:schema": "downloads and runs the Better Auth CLI. Report it as BLOCKED so the user can approve and run it",
};

/** npm scripts the read-only agents may run. */
const READ_ONLY_SCRIPTS = new Set(["test", "lint", "build", "db:up"]);

function npmScript(rest) {
  if (rest[0] === "test" || rest[0] === "t") return "test";
  if (rest[0] === "run" || rest[0] === "run-script") return rest[1] ?? "";
  return null;
}

function readOnlyCommandAllowed(head, rest) {
  const [a1, a2] = rest;
  switch (head) {
    case "cd": case "pwd": case "ls": case "dir": case "wc": case "cat": case "head": case "tail":
    case "echo": case "date": case "sort": case "uniq": case "tree": case "true": case "test":
    case "which": case "where": case "grep": case "egrep": case "fgrep":
    case "Get-ChildItem": case "gci": case "Get-Content": case "gc": case "Get-Location":
    case "Select-String": case "sls": case "Measure-Object":
      return true;
    case "find":
      return !rest.some((t) => /^-(exec|execdir|delete|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(t));
    case "git": {
      const { sub, rest: r } = gitParts(rest);
      return gitIsReadOnly(sub, r);
    }
    case "npm": {
      const script = npmScript(rest);
      return (script !== null && READ_ONLY_SCRIPTS.has(script)) || a1 === "ls" || a1 === "--version" || a1 === "-v";
    }
    case "docker":
      return a1 === "ps" || (a1 === "compose" && a2 === "ps");
    case "node": case "tsc":
      return rest.length === 1 && /^(--version|-v|-V)$/.test(a1);
    default:
      return false;
  }
}

function checkShell(cmd, ctx) {
  // The approved .env exclusion pathspec and code-level env references are fine.
  const text = cmd.replace(ENV_PATHSPEC, EXCLUDED).replace(/\b(process|import\.meta)\.env\b/g, "$1_ENV");
  const noSingleQuoted = text.replace(/'[^']*'/g, "''");
  const unquoted = noSingleQuoted.replace(/"(?:\\.|[^"\\])*"/g, '""');

  // ---- rules for every session, including your own main conversation
  if (/\.env(?![a-z0-9_])/i.test(text)) {
    block(
      `commands may not name .env files. Use the npm scripts, which load .env.local themselves. For git diffs, exclude .env files with ${ENV_PATHSPEC_TEXT}, e.g. git diff <base> -- . ${ENV_PATHSPEC_TEXT}`,
    );
  }
  if (/(^|[\s/\\"'=])\.[a-z]{0,3}[*?[]/i.test(unquoted)) {
    block("wildcards that start with a dot (.*, .e*) can expand to .env files. Name the files you need.");
  }
  if (new RegExp(`\\$\\{?(env:)?(${SECRET_VARS})\\b`, "i").test(text) || /\benv:/i.test(unquoted)) {
    block("don't print environment variables; they hold the database password and the auth secret.");
  }
  if (/(^|[\s;&|(])(rg|ag|ack)\s/.test(unquoted) || /\bgit\s+grep\b/.test(unquoted)) {
    block("recursive content search from the shell can print .env files. Use the Grep tool with a narrowed path, `type` or file glob.");
  }
  if (/(^|[\s;&|(])[ef]?grep\s+(?:[^|;&]*\s)?(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive|--dereference-recursive|-d\s*recurse)(\s|$)/.test(unquoted)) {
    block("grep -r can print .env files. Use the Grep tool with a narrowed path, `type` or file glob.");
  }
  if (
    /\bxargs\b[^|;&]*\b(cat|grep|head|tail|less|more|type)\b/.test(unquoted) ||
    /-exec(dir)?\s+(cat|grep|head|tail|less|more)\b/.test(unquoted) ||
    /\bfindstr\b[^|;&]*\/s\b/i.test(unquoted) ||
    /\bSelect-String\b[^|;&]*-Recurse/i.test(unquoted) ||
    /-Recurse[^|;&]*\|\s*(Select-String|sls|Get-Content|gc|cat|type)\b/i.test(unquoted)
  ) {
    block("bulk file dumps can print .env files. Use the Grep or Read tool.");
  }

  const segments = splitSegments(text.replace(/\d?>&\d/g, " "));
  for (const seg of segments) {
    const tokens = tokenize(seg);
    const [head, ...rest] = tokens;
    if (!head) continue;
    if (head === "printenv" || (["env", "set"].includes(head) && rest.length === 0) || (head === "export" && rest[0] === "-p")) {
      block(`${head} prints environment variables, which may hold the database password and the auth secret.`);
    }
    if (head === "git") {
      const { sub, rest: r } = gitParts(rest);
      if (gitNeedsEnvExclusion(sub, r, seg.includes(EXCLUDED))) {
        block(`git ${sub} prints file contents, so it must exclude .env files: git ${sub} <args> -- . ${ENV_PATHSPEC_TEXT}`);
      }
    }
  }

  if (!ctx.pipeline) return;

  // ---- rules for the pipeline agents
  if (/\.claude[/\\](hooks|settings|agents|skills)|CLAUDE\.md/i.test(text) && !ctx.readOnly) {
    block("pipeline agents can't touch .claude/ or CLAUDE.md from the shell.");
  }

  for (const seg of segments) {
    const [head, ...rest] = tokenize(seg);
    if (!head) continue;
    if (/^(curl|wget|Invoke-WebRequest|iwr|Invoke-RestMethod|irm|ssh|scp|sftp|nc|ncat|telnet|ftp)$/i.test(head)) {
      block("pipeline agents don't make network calls from the shell. Tests call the API in-process (server/test/helpers.ts).");
    }
    if (/^(npx|pnpx|bunx|pip|pip3|winget|choco|scoop|brew|apt|apt-get)$/i.test(head)) {
      block(`${head} installs or runs downloaded packages. Use the npm scripts (npm test, npm run lint, npm run build, npm run db:generate).`);
    }
    if (/^(npm|pnpm|yarn|bun)$/i.test(head) && PKG_WRITE.has(rest[0] ?? "")) {
      block("dependency changes need the user's approval. Report it as BLOCKED in your notes instead.");
    }
    if (/^npm$/i.test(head)) {
      const script = npmScript(rest);
      if (script && BLOCKED_SCRIPTS[script]) block(`npm run ${script} ${BLOCKED_SCRIPTS[script]}.`);
    }
    if (/^(tsx|vite|drizzle-kit|psql|pg_dump|pg_restore|dropdb|createdb)$/i.test(head)) {
      block(`run ${head} through the npm scripts only (npm test, npm run build, npm run db:generate). Agents don't use database tools directly.`);
    }
    if (/^docker(-compose)?$/i.test(head) && !readOnlyCommandAllowed("docker", rest)) {
      block("agents may only check Docker (docker ps, docker compose ps). Start the database with `npm run db:up`.");
    }
  }

  if (ctx.readOnly) {
    if (/\$\(|`|<\(|>\(/.test(noSingleQuoted)) block(`${ctx.agent} can't use command substitution.`);
    const redirects = unquoted
      .replace(/\d?>&\d/g, " ")
      .replace(/\d?>\s*\/dev\/null/g, " ")
      .replace(/\d?>\s*nul\b/gi, " ");
    if (/(^|[^-=<])>/.test(redirects) || /\b(tee|Out-File|Set-Content|Add-Content|New-Item|Remove-Item|Move-Item|Copy-Item)\b/i.test(unquoted) || /\b(sed|perl)\s+(-[a-zA-Z]*\s+)*-i/.test(unquoted)) {
      block(`${ctx.agent} is read-only: no redirects or file-writing commands.`);
    }
    for (const seg of segments) {
      const [head, ...rest] = tokenize(seg);
      if (!head) continue;
      if (!readOnlyCommandAllowed(head, rest)) {
        block(
          `${ctx.agent} is read-only. Allowed: git status/diff/log/show/rev-parse/merge-base/ls-files, ls, cat, head, tail, wc, find, grep (not recursive), npm test, npm run lint/build/db:up, docker ps. Rejected: "${seg}"`,
        );
      }
    }
    return;
  }

  // coder and tester
  for (const seg of segments) {
    const [head, ...rest] = tokenize(seg);
    if (!head) continue;
    if (head === "git") {
      const { sub, rest: r } = gitParts(rest);
      if (GIT_WRITE.has(sub) && !gitIsReadOnly(sub, r)) {
        block(`only the /pipeline command changes git state (branches, staging, commits). ${ctx.agent} can't run git ${sub}.`);
      }
    }
    if (head === "rm" && rest.some((t) => /^-[a-zA-Z]*[rR]/.test(t) || t === "--recursive" || /[*?]/.test(t))) {
      block("no recursive or wildcard deletes. Delete specific files by name, and list them in your notes.");
    }
    if (/^(rmdir|rd|del|erase)$/i.test(head) || (/^Remove-Item$/i.test(head) && rest.some((t) => /^-Recurse$/i.test(t)))) {
      block("no directory deletes from the pipeline. Delete specific files by name, and list them in your notes.");
    }
  }
}

// ---------------------------------------------------------------- main

function main() {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const tool = String(input.tool_name ?? "");
  const args = input.tool_input ?? {};
  const agent = String(input.agent_type ?? "");
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const ctx = { agent, root, pipeline: PIPELINE.has(agent), readOnly: READ_ONLY.has(agent) };

  switch (tool) {
    case "Bash":
    case "PowerShell":
      return checkShell(String(args.command ?? ""), ctx);
    case "Read":
    case "Edit":
    case "Write":
    case "MultiEdit":
    case "NotebookEdit":
      return checkFile(tool, String(args.file_path ?? args.notebook_path ?? ""), ctx);
    case "Grep":
      return checkGrep(args, ctx);
    default:
      return undefined;
  }
}

try {
  main();
  process.exit(0);
} catch (err) {
  block(`guard error (${err instanceof Error ? err.message : String(err)}), so the call is blocked to be safe.`);
}
