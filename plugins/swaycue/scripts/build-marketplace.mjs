#!/usr/bin/env node
// Builds the public plugin marketplace: the folder that becomes the public
// GitHub repo users install SwayCue from.
//
//   node plugin/scripts/build-marketplace.mjs [--connector-url URL] [--repo owner/name] [--out DIR]
//
// The source plugin keeps the local connector address for development; the
// built copy gets the hosted one (or the URL given), written in literally.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_CONNECTOR_URL = "https://app.swaycue.com/api/connector";
export const DEFAULT_REPO = "swaycue/claude-plugin";
const SKIP = new Set(["node_modules", "out", "test", ".DS_Store"]);

/** https only, except a local address for trying the build on this computer. */
export function checkConnectorUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`Not a URL: ${value}`); }
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("The connector address must use https (http only for localhost).");
  if (url.pathname.replace(/\/$/, "") !== "/api/connector") throw new Error("The connector address must end in /api/connector.");
  if (url.search || url.hash || url.username || url.password) throw new Error("The connector address cannot carry a query, fragment or credentials.");
  return url.href.replace(/\/$/, "");
}

export function checkRepo(value) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) throw new Error(`The repo must look like owner/name: ${value}`);
  return value;
}

export function readme({ repo, version }) {
  return `# SwayCue for Claude Code

Run your Instagram brand from Claude: positioning, references, ideas, scripts, video, posts with DM automation and guides, comment replies and results. Nothing goes live until you allow it in Claude.

## Install

You need Claude Code and a SwayCue account (sign up free at https://app.swaycue.com).

In Claude Code, run:

\`\`\`
/plugin install swaycue --marketplace ${repo}
\`\`\`

On older Claude Code versions, use two steps:

\`\`\`
/plugin marketplace add ${repo}
/plugin install swaycue@swaycue
\`\`\`

Then type \`/mcp\`, choose **swaycue** and sign in with your SwayCue account. Ask Claude to **start with SwayCue**.

## How approval works

Claude prepares a post, DM rule, guide or comment reply and shows it to you in the chat. To make it happen Claude calls \`swaycue_release\`, and Claude Code asks you to allow it. Your answer there is the approval. Keep the default permission mode while you use SwayCue: auto-accept and bypass-permissions modes, or an allow rule for the release tool, remove that question.

## Links

- Privacy: https://swaycue.com/privacy
- Terms: https://swaycue.com/terms
- Help: https://app.swaycue.com/docs/claude

Version ${version}.
`;
}

export function buildMarketplace({ out, connectorUrl = DEFAULT_CONNECTOR_URL, repo = DEFAULT_REPO, pluginRoot } = {}) {
  const root = pluginRoot ?? fileURLToPath(new URL("..", import.meta.url));
  const url = checkConnectorUrl(connectorUrl);
  checkRepo(repo);
  const manifest = JSON.parse(readFileSync(join(root, ".claude-plugin/plugin.json"), "utf8"));
  const target = resolve(out);
  if (relative(root, target) === "" || !relative(root, target).startsWith("..")) throw new Error("Build outside the plugin folder.");
  rmSync(target, { recursive: true, force: true });
  const pluginOut = join(target, "plugins", manifest.name);
  mkdirSync(dirname(pluginOut), { recursive: true });
  cpSync(root, pluginOut, { recursive: true, filter: (src) => !relative(root, src).split(/[\\/]/).some((part) => SKIP.has(part)) });
  writeFileSync(join(pluginOut, ".mcp.json"), `${JSON.stringify({ mcpServers: { [manifest.name]: { type: "http", url } } }, null, 2)}\n`);
  mkdirSync(join(target, ".claude-plugin"), { recursive: true });
  const marketplace = {
    name: manifest.name,
    owner: { name: manifest.author?.name ?? "SwayCue", url: manifest.author?.url },
    description: "The SwayCue plugin for Claude Code.",
    plugins: [{ name: manifest.name, source: `./plugins/${manifest.name}`, description: manifest.description, version: manifest.version, homepage: manifest.homepage }],
  };
  writeFileSync(join(target, ".claude-plugin/marketplace.json"), `${JSON.stringify(marketplace, null, 2)}\n`);
  writeFileSync(join(target, "README.md"), readme({ repo, version: manifest.version }));
  return { out: target, connectorUrl: url, repo, version: manifest.version };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
  try {
    const result = buildMarketplace({ out: arg("--out") ?? join(repoRoot, "dist/claude-plugin"), connectorUrl: arg("--connector-url"), repo: arg("--repo") });
    console.log(`Built SwayCue ${result.version} for ${result.repo} at ${result.out}\nConnector: ${result.connectorUrl}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
