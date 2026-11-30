# SwayCue for Claude Code

Run your Instagram brand from Claude: positioning, references, ideas, scripts, video, posts with DM automation and guides, comment replies and results. Nothing goes live until you allow it in Claude.

## Install

You need Claude Code and a SwayCue account (sign up free at https://app.swaycue.com).

In Claude Code, run:

```
/plugin install swaycue --marketplace swaycue/claude-plugin
```

On older Claude Code versions, use two steps:

```
/plugin marketplace add swaycue/claude-plugin
/plugin install swaycue@swaycue
```

Then type `/mcp`, choose **swaycue** and sign in with your SwayCue account. Ask Claude to **start with SwayCue**.

## How approval works

Claude prepares a post, DM rule, guide or comment reply and shows it to you in the chat. To make it happen Claude calls `swaycue_release`, and Claude Code asks you to allow it. Your answer there is the approval. Keep the default permission mode while you use SwayCue: auto-accept and bypass-permissions modes, or an allow rule for the release tool, remove that question.

## Links

- Privacy: https://swaycue.com/privacy
- Terms: https://swaycue.com/terms
- Help: https://app.swaycue.com/docs/claude

Version 0.1.0.
