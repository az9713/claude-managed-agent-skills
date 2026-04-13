# How to Invoke `/claude-api` in Claude Code: Managed Agents Guide

## What is `/claude-api`?

`/claude-api` is a bundled skill built into Claude Code. For Managed Agents, it is backed by **8 source files** in `shared/` on the skills repo. Each file covers a distinct area. When you describe what you need in natural language, the skill reads the relevant file(s) and gives you SDK-correct guidance.

---

## The 8 Managed Agents Source Files

| File | What it covers |
|---|---|
| `managed-agents-overview.md` | Architecture, mandatory flow, beta headers, reading guide, common pitfalls |
| `managed-agents-core.md` | Agents, Sessions, Environments, Container — full field reference + versioning |
| `managed-agents-environments.md` | Environments (networking config), file uploads, GitHub repo mounts |
| `managed-agents-tools.md` | Built-in toolset, MCP servers, custom tools, skills, vaults/credentials |
| `managed-agents-events.md` | Sending events, receiving via SSE or polling, all event types, reconnect |
| `managed-agents-client-patterns.md` | 9 concrete client patterns: reconnect, idle-break, interrupt, file gotchas, etc. |
| `managed-agents-api-reference.md` | Full endpoint + SDK method reference for all resources |
| `managed-agents-onboarding.md` | The interview script used by `/claude-api managed-agents-onboard` |

---

## How to Invoke: Slash Command vs Natural Language

### The one explicit subcommand

```
/claude-api managed-agents-onboard
```

This is the only explicit Managed Agents subcommand. It runs the full guided interview from `managed-agents-onboarding.md` and emits two code blocks at the end.

### Everything else: natural language

All other Managed Agents guidance is accessed conversationally. The skill reads the right source file based on what you describe.

---

## Natural Language Triggers — What Each File Handles

### `managed-agents-overview.md` — Architecture & Starting Point

Use when you want to understand the big picture or are hitting a confusing error.

```
"How does Managed Agents work?"
"What's the difference between an agent, a session, and an environment?"
"What beta headers do I need?"
"Why do I keep getting errors about agent not found on my session?"
```

**Key content it unlocks:**
- The mandatory `agents.create()` → `sessions.create()` flow
- Why agents are separate from sessions (versioning)
- Beta headers: `managed-agents-2026-04-01`, `skills-2025-10-02`, `files-api-2025-04-14`
- Common pitfalls (MCP auth in vaults, SSE no-replay, don't call `agents.create()` per run)

---

### `managed-agents-core.md` — Agents, Sessions, Environments

Use when creating or updating agents and sessions, or when you need field-level reference.

```
"How do I create an agent?"
"What fields go on agents.create vs sessions.create?"
"How does agent versioning work?"
"I want to pin my session to a specific agent version"
"How do I update my agent without breaking running sessions?"
"Walk me through session lifecycle states"
```

**Key content:**
- Agent fields: `model`, `system`, `tools`, `mcp_servers`, `skills`, `name`
- Session fields: `agent`, `environment_id`, `resources`, `vault_ids`, `title`, `metadata`
- Agent versioning: each `POST /v1/agents/{id}` bumps version; sessions pin at creation
- Session lifecycle: `rescheduling → running ↔ idle → terminated`
- Model shorthand: bare string (`"claude-opus-4-6"`) vs full config object with `speed: "fast"`

---

### `managed-agents-environments.md` — Environments, Files, Repos

Use when configuring the container or mounting data.

```
"How do I create an environment?"
"I need unrestricted internet access from the container"
"I want to restrict egress to specific hosts"
"How do I upload a file and make it available to the agent?"
"I want to clone a GitHub repo into the agent's workspace"
"The agent needs access to my private repo"
```

**Key content:**
- Networking: `unrestricted` vs `package_managers_and_custom` with `allowed_hosts`
- MCP caveat: if using restricted networking, MCP server domains must be in `allowed_hosts` or tool calls silently fail
- File uploads: `files.upload()` → `resources: [{type: "file", file_id, mount_path}]`
- GitHub repos: `resources: [{type: "github_repository", url, authorization_token, checkout, mount_path}]`
- `mount_path` must be absolute (e.g. `/workspace/data.csv`); parents auto-created; files mount read-only
- PR creation via GitHub MCP server requires both the repo resource (filesystem) AND the GitHub MCP server (API) — one without the other is incomplete

---

### `managed-agents-tools.md` — Tools, MCP, Custom Tools, Skills, Vaults

Use when configuring what capabilities your agent has.

```
"What built-in tools does the agent have?"
"How do I enable bash and web search?"
"I want to connect my agent to GitHub / Linear / Asana"
"How do I add my own custom tool that calls my database?"
"I want the agent to handle Excel and PDF files"
"How do I store OAuth credentials for MCP servers?"
"I want to require approval before the agent runs bash"
```

**Key content:**

**Built-in toolset** (`agent_toolset_20260401`): 8 tools — `bash`, `read`, `write`, `edit`, `glob`, `grep`, `web_fetch`, `web_search`. Enable all at once or selectively with `enabled: true/false`.

**Permission policies:**
- `always_allow` — runs automatically (default)
- `always_ask` — fires `agent.tool_use` with `evaluated_permission: "ask"`, session goes idle waiting for `user.tool_confirmation`

**MCP tools** (`mcp_toolset`): third-party integrations. Declare server URL on the agent; credentials go in vaults, not inline.

**Custom tools**: agent fires `agent.custom_tool_use` event → your app handles it → sends `user.custom_tool_result`. Use this to keep host-side secrets (API keys, database creds) out of the container.

**Skills** (prebuilt): `xlsx`, `docx`, `pptx`, `pdf` — referenced by name, Claude auto-uses them when relevant.

**Vaults**: `vaults.create()` + `vaults.credentials.create()` with `mcp_oauth` auth type. Attach to sessions via `vault_ids`. Anthropic auto-refreshes OAuth tokens.

---

### `managed-agents-events.md` — Streaming, Polling, All Event Types

Use when building the event loop or debugging event handling.

```
"How do I receive agent output in real time?"
"What are all the event types I can receive?"
"What's the difference between SSE streaming and polling?"
"How do I handle a dropped SSE connection?"
"Why does my session seem stuck after a tool call?"
"How do I send a message to the agent?"
"How do I interrupt the agent mid-run?"
```

**Key content:**

**Sending events** (`POST /v1/sessions/{id}/events`):

| Event type | When to send |
|---|---|
| `user.message` | Send a message to the agent |
| `user.interrupt` | Stop the agent at the next safe boundary |
| `user.tool_confirmation` | Allow or deny a tool call (`always_ask` policy) |
| `user.custom_tool_result` | Provide the result for a custom tool call |

**Receiving events** — two methods:
- **SSE stream** (`GET /v1/sessions/{id}/events/stream`) — real-time, long-lived connection with heartbeats
- **Polling** (`GET /v1/sessions/{id}/events`) — paginated list, returns immediately

**All received event types:**

| Event type | Description |
|---|---|
| `agent.message` | Agent text output |
| `agent.thinking` | Extended thinking blocks |
| `agent.tool_use` | Agent used a built-in tool |
| `agent.tool_result` | Result from a built-in tool |
| `agent.mcp_tool_use` | Agent used an MCP tool |
| `agent.mcp_tool_result` | Result from an MCP tool |
| `agent.custom_tool_use` | Agent called your custom tool (session goes idle) |
| `session.status_running` | Agent started working |
| `session.status_idle` | Agent finished or waiting — check `stop_reason.type` |
| `session.status_terminated` | Session ended permanently |
| `session.error` | Error occurred |
| `span.model_request_end` | Inference completed — contains token usage + cache stats |

**Warning on raw HTTP timeouts**: `requests` and `httpx` timeouts are per-chunk, not wall-clock. A trickling connection (heartbeats, proxy issues) can block indefinitely. Prefer the SDK's `sessions.events.stream()`.

---

### `managed-agents-client-patterns.md` — 9 Client Patterns

Use when you need concrete, working code for common scenarios. The skill reads this when you describe specific implementation problems.

```
"My SSE connection keeps dropping — how do I reconnect without missing events?"
"How do I know when the agent is done vs just paused?"
"How do I interrupt a running session?"
"How do I approve tool calls programmatically?"
"How do I handle custom tool results in a loop?"
"I'm getting a 400 error when I try to archive the session"
"I want to show pending/acknowledged state in my UI"
"I don't want my API keys going into the container"
```

**The 9 patterns:**

| # | Pattern | Problem it solves |
|---|---|---|
| 1 | **Lossless stream reconnect** | SSE has no replay — reconnect without missing events by fetching history first, then deduping on event ID |
| 2 | **`processed_at` — queued vs processed** | Every client-sent event appears twice on stream (`null` then timestamp) — use to drive pending → acknowledged UI |
| 3 | **Interrupt a running session** | Send `user.interrupt`, drain to idle with the correct idle-break gate |
| 4 | **`tool_confirmation` round-trip** | When `always_ask` policy fires, respond with `user.tool_confirmation` using `event.id` (not `toolu_...`) |
| 5 | **Correct idle-break gate** | Don't break on bare `session.status_idle` — check `stop_reason.type !== "requires_action"` |
| 6 | **Post-idle status-write race** | `session.status_idle` event arrives before queryable status updates — poll before `archive()`/`delete()` |
| 7 | **Stream-first, then send** | Open the SSE stream before sending the kickoff message or you'll miss early events |
| 8 | **File-mount gotchas** | Mounted `file_id` ≠ uploaded `file_id` — they're different IDs; delete the original after mounting |
| 9 | **Keep credentials host-side via custom tools** | Expose operations as custom tools so the container never sees your API keys |

**Pattern 5 in full** (the most commonly needed):
```typescript
for await (const event of stream) {
  handle(event)
  if (event.type === 'session.status_terminated') break
  if (event.type === 'session.status_idle') {
    if (event.stop_reason.type === 'requires_action') continue // waiting on you
    break // end_turn or retries_exhausted — both terminal
  }
}
```

`stop_reason.type` values:
- `requires_action` — waiting for `user.tool_confirmation` or `user.custom_tool_result` — **do not break**
- `end_turn` — normal completion — break
- `retries_exhausted` — fatal failure — break, then check `sessions.retrieve()` for error state

---

### `managed-agents-api-reference.md` — Full Endpoint + SDK Reference

Use when you need exact method names, field names, or to look up what operations are available.

```
"What SDK methods are available for sessions?"
"How do I list all my agents?"
"What's the Go SDK equivalent of agents.create?"
"Can I delete an agent or only archive it?"
"What's the method name for adding resources to a session?"
```

**SDK method reference:**

| Resource | Python / TypeScript | Go |
|---|---|---|
| Agents | `agents.create` / `retrieve` / `update` / `list` / `archive` | `Agents.New` / `Get` / `Update` / `List` / `Archive` |
| Agent Versions | `agents.versions.list` | `Agents.Versions.List` |
| Environments | `environments.create` / `retrieve` / `update` / `list` / `delete` / `archive` | `Environments.New` / ... |
| Sessions | `sessions.create` / `retrieve` / `update` / `list` / `delete` / `archive` | `Sessions.New` / ... |
| Session Events | `sessions.events.list` / `send` / `stream` | `Sessions.Events.List` / `Send` / `StreamEvents` |
| Session Resources | `sessions.resources.add` / `retrieve` / `update` / `list` / `delete` | `Sessions.Resources.Add` / ... |
| Vaults | `vaults.create` / `retrieve` / `update` / `list` / `delete` / `archive` | `Vaults.New` / ... |
| Credentials | `vaults.credentials.create` / `retrieve` / `update` / `list` / `delete` / `archive` | `Vaults.Credentials.New` / ... |

**Naming quirks:**
- Agents have **no delete** — only `archive`
- Session resources use `add` (not `create`)
- Go's event stream method is `StreamEvents` (not `Stream`)
- `agent` on session create accepts bare string (latest version) or `{type, id, version}` object

---

### `managed-agents-onboarding.md` — The Interview Script

This is what runs when you type `/claude-api managed-agents-onboard`. It is an interview, not a reference doc.

**Interview structure:**

```
1. Know or Explore?
   └── Explore: shows 4 agent patterns (event-triggered, scheduled, fire-and-forget, research+dashboard)
   └── Know: continues to Round A

2. Round A — Tools
   • Which built-in tools? (list of 8)
   • Any MCP servers? → which services?
   • Any custom tools? → name, description, input schema

3. Round B — Skills, Files, Repos
   • Prebuilt skills? (xlsx, docx, pptx, pdf)
   • Custom skills?
   • GitHub repos to mount? (URL, token, branch, mount_path)
   • Files to upload? (file_id, mount_path)

4. Round C — Environment + Identity
   • Networking: unrestricted or allowed_hosts?
   • Agent name?
   • System prompt (job description)?
   • Model? (default: claude-opus-4-6)

5. Session Setup
   • Existing vault or create one? (if MCP servers declared)
   • First message to send?
```

**Output:** two code blocks labeled clearly:
- `# ONE-TIME SETUP — run once, save the IDs to config/.env`
- Runtime block: loads IDs, creates session, opens stream, sends kickoff, event loop with correct idle-break gate

---

## Quick Reference: What to Say for Each Area

| You want to... | Say something like... |
|---|---|
| Start from scratch with guided setup | `/claude-api managed-agents-onboard` |
| Understand the architecture | `"How does Managed Agents work?"` |
| Create your first agent | `"How do I create an agent with bash and web search tools?"` |
| Mount a GitHub repo | `"How do I clone a private GitHub repo into my agent session?"` |
| Add MCP server (e.g. GitHub, Linear) | `"I want my agent to use the GitHub MCP server"` |
| Add a custom tool | `"I want a custom tool that queries my database"` |
| Store MCP OAuth credentials | `"How do I store GitHub OAuth tokens for MCP?"` |
| Build the event loop | `"Show me how to stream agent events and handle tool calls"` |
| Fix the idle-break | `"My session breaks too early after tool calls"` |
| Reconnect after dropped SSE | `"How do I reconnect to SSE without missing events?"` |
| Interrupt a running agent | `"How do I stop the agent mid-run?"` |
| Handle tool approval | `"I want to approve/deny bash commands before they run"` |
| Look up SDK methods | `"What methods are available for vaults in Go?"` |
| Handle agent versioning | `"How do I update my agent without breaking existing sessions?"` |
