#!/usr/bin/env node
// Find, or create, the local work folder for one SwayCue workspace.
//
//   node workdir.mjs --workspace <workspaceId> [--name "<workspace name>"] [--create]
//
// Order: $SWAYCUE_WORK if set; otherwise a `swaycue-work` folder in the current
// folder or a parent, up to the project root (the git root, or the current
// folder when there is no git repo). Nothing is created outside the project
// unless $SWAYCUE_WORK points there.
//
// Prints JSON { path, projectRoot, source, status, created, workspaceId, labelledWorkspaceId }.
// status: "ok" (labelled for this workspace), "missing" (no folder; run again with
// --create after asking the user), "unlabelled" (a folder from before labels; run
// again with --create to label it), "other_workspace" (labelled for another brand:
// ask the user, never relabel it).
//
// Every folder it touches gets a .gitignore of "*": reference Reels are other
// creators' videos, and committing them to a pushed repo would publish them.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FOLDER = "swaycue-work";
export const LABEL = "swaycue.json";
const GITIGNORE = "# Private SwayCue study material and renders. Never commit: reference Reels belong to other creators.\n*\n";

export function projectRoot(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || cwd;
  } catch {
    return cwd;
  }
}

const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** The nearest swaycue-work from cwd up to root, or null. */
export function findFolder(cwd, root) {
  let dir = resolve(cwd);
  const stop = resolve(root);
  if (relative(stop, dir).startsWith("..")) return isDir(join(dir, FOLDER)) ? join(dir, FOLDER) : null;
  for (;;) {
    if (isDir(join(dir, FOLDER))) return join(dir, FOLDER);
    if (dir === stop || dirname(dir) === dir) return null;
    dir = dirname(dir);
  }
}

function readLabel(path) {
  try { return JSON.parse(readFileSync(join(path, LABEL), "utf8")); } catch { return null; }
}

function protect(path) {
  const file = join(path, ".gitignore");
  if (!existsSync(file)) writeFileSync(file, GITIGNORE);
}

export function workdir({ workspaceId, name, create = false, cwd = process.cwd(), env = process.env }) {
  if (!workspaceId) throw new Error("--workspace <workspaceId> is required");
  const root = projectRoot(cwd);
  let path, source;
  if (env.SWAYCUE_WORK) {
    if (!isAbsolute(env.SWAYCUE_WORK)) throw new Error("SWAYCUE_WORK must be an absolute path");
    path = env.SWAYCUE_WORK; source = "SWAYCUE_WORK";
  } else {
    path = findFolder(cwd, root); source = "found";
    if (!path) { path = join(root, FOLDER); source = "project"; }
  }
  const out = { path, projectRoot: root, source, status: "ok", created: false, workspaceId, labelledWorkspaceId: null };
  if (!isDir(path)) {
    if (!create) return { ...out, status: "missing" };
    mkdirSync(path, { recursive: true });
    out.created = true;
  }
  protect(path);
  const label = readLabel(path);
  if (label?.workspaceId && label.workspaceId !== workspaceId) return { ...out, status: "other_workspace", labelledWorkspaceId: label.workspaceId };
  if (!label?.workspaceId) {
    if (!create) return { ...out, status: "unlabelled" };
    writeFileSync(join(path, LABEL), JSON.stringify({ workspaceId, ...(name ? { workspaceName: name } : {}), labelledAt: new Date().toISOString() }, null, 2) + "\n");
  }
  return { ...out, labelledWorkspaceId: workspaceId };
}

function arg(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  try {
    console.log(JSON.stringify(workdir({ workspaceId: arg(argv, "--workspace"), name: arg(argv, "--name"), create: argv.includes("--create") }), null, 2));
  } catch (error) {
    console.error(`workdir: ${error.message}`);
    process.exit(2);
  }
}
