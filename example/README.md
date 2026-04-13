# Example: GitHub Codebase Q&A Slack Bot

A Managed Agent that reads from a private GitHub repository and answers developer questions via Slack. Ask it anything about the codebase — architecture, where a function is defined, what a file does — and it responds in your Slack channel.

Matches the pattern from the transcript: private GitHub repo → Claude Managed Agent → Slack.

---

## What it does

- Slack bot listens for `@mention` or DM
- Creates a Managed Agent session per question
- Agent mounts the GitHub repo, uses `glob`/`grep`/`read` to navigate it
- Sends the answer back to Slack via the Slack MCP tool
- Sessions visible in the Claude Console with full event history

**Tools used:** `read`, `glob`, `grep` (no `write`/`edit`/`bash` — read-only codebase access)
**MCP:** Slack (for sending replies)
**Resources:** GitHub repository (mounted read-only at `/workspace/repo`)

---

## Full Onboarding Conversation

The complete back-and-forth with `/claude-api managed-agents-onboard`. Each block shows what you type and what Claude Code responds.

---

### Step 1 — Invoke the skill

**You type:**
```
/claude-api managed-agents-onboard
```

**Claude Code responds:**
```
Claude Managed Agents is a hosted agent platform: Anthropic runs the agent
loop on its orchestration layer and provisions a sandboxed container per
session where the agent's tools execute. You supply the agent config and the
environment config; the harness — event streaming, prompt caching, context
compaction — is handled for you.

What you supply:
  • An agent config — tools, skills, model, system prompt. Reusable and versioned.
  • An environment config — the sandbox your agent's tools run in. Reusable across agents.

Each run of the agent is a session.

─────────────────────────────────────────────
Do you already know the agent you want to build, or would you like to
explore some common patterns first?

Also: which language are you working in — TypeScript, Python, or cURL?
```

---

### Step 2 — Know or explore?

**You type:**
```
I know what I want. I want a Slack bot that answers developer questions
about a private GitHub repository. The agent should read files from the
repo using glob, grep, and read tools, then send the answer back to the
user via Slack. No write, edit, or bash — the repo is read-only.

TypeScript.
```

**Claude Code responds:**
```
Got it — a read-only codebase Q&A agent with Slack output. TypeScript.

Let me collect the details across three rounds.

─────────────────────────────────────────────
Round A — Tools

Three types available: built-in toolset, MCP servers, custom tools.

Built-in toolset (agent_toolset_20260401) includes:
  bash, read, write, edit, glob, grep, web_fetch, web_search

You mentioned read, glob, grep only — I'll disable the rest.

For Slack: which MCP server URL? Standard is https://mcp.slack.com/
Do you have an OAuth token for it, or will you be setting up credentials
fresh?

Any custom tools (operations your own app handles)?
```

---

### Step 3 — Round A: Tools

**You type:**
```
Built-in: enable read, glob, grep. Disable everything else.

Slack MCP URL: https://mcp.slack.com/
I have a Slack OAuth access token. I'll store it as a vault credential.

No custom tools.
```

**Claude Code responds:**
```
✓ Built-in: read, glob, grep enabled; bash, write, edit, web_fetch,
  web_search disabled.
✓ MCP: Slack at https://mcp.slack.com/ — credentials via vault (noted,
  will add vault creation to setup block).
✓ No custom tools.

─────────────────────────────────────────────
Round B — Skills, files, and repos

Prebuilt skills available: xlsx, docx, pptx, pdf.
Any of these, or custom skills?

GitHub repos to mount into the session container?
  → Repo URL, branch or SHA, mount path (default: /workspace/<repo-name>),
    GitHub PAT or App token.

Any files to upload and seed the session with?
```

---

### Step 4 — Round B: Skills, files, repos

**You type:**
```
No skills needed.

GitHub repo: https://github.com/my-org/my-repo
Branch: main
Mount at: /workspace/repo
I have a GitHub PAT with repo read scope.

No files to upload.
```

**Claude Code responds:**
```
✓ No skills.
✓ GitHub repo: https://github.com/my-org/my-repo @ main → /workspace/repo
  PAT will go in the runtime.ts resources block (not stored in vault —
  passed directly at session creation).
✓ No file uploads.

─────────────────────────────────────────────
Round C — Environment and identity

Networking: unrestricted internet from the container, or lock egress?
  (If using Slack MCP, mcp.slack.com needs to be reachable.)

Agent name?

What's the agent's job — one or two sentences that will become the
system prompt?

Model? Default is claude-opus-4-6. claude-sonnet-4-6 is a good
cost-saving choice for high-volume Q&A.
```

---

### Step 5 — Round C: Environment and identity

**You type:**
```
Networking: restricted. Allowed hosts: mcp.slack.com, api.slack.com
That's all the agent needs to reach.

Agent name: Codebase Assistant

Job: Answer developer questions about the codebase at /workspace/repo.
Use glob, grep, and read to find relevant code. Always cite file paths
and line numbers. Keep answers concise and technical. After answering,
post the response to the Slack channel the question came from using the
Slack MCP tool.

Model: claude-sonnet-4-6
```

**Claude Code responds:**
```
✓ Networking: package_managers_and_custom — allowed_hosts: mcp.slack.com,
  api.slack.com
✓ Agent name: Codebase Assistant
✓ System prompt drafted (will include below in generated code)
✓ Model: claude-sonnet-4-6

─────────────────────────────────────────────
Session setup

Since you're using the Slack MCP server, the session needs a vault with
an OAuth credential for https://mcp.slack.com/.

Existing vault, or create a new one?
  → If new: I'll add vaults.create() + vaults.credentials.create() to
    the setup block.

What's the kickoff message — the first thing sent to the agent each
session? (In your runtime.ts this will be templated with the Slack
user ID, channel, and their question.)
```

---

### Step 6 — Session setup

**You type:**
```
Create a new vault called "slack-credentials".
Credential type: mcp_oauth for https://mcp.slack.com/
I'll fill in the access token from my .env.

Kickoff message template:
The user <@{userId}> asked in channel <#{channelId}>:

"{question}"

Please search the codebase at /workspace/repo using glob, grep, and read,
then post your answer to channel <#{channelId}> using the Slack MCP tool.
```

**Claude Code responds:**
```
Got everything. Generating two TypeScript files.

─────────────────────────────────────────────
```

Then emits the two code blocks — `setup.ts` and `runtime.ts` — which are the files in this directory.

---

## Files

| File | When to run |
|------|-------------|
| `setup.ts` | Once — creates environment + agent + vault, prints IDs |
| `runtime.ts` | Always running — Slack bot, creates sessions per question |
| `.env.example` | Copy to `.env`, fill in credentials |
| `package.json` | `npm install` to get dependencies |

---

## Prerequisites

- Anthropic API key
- GitHub PAT with `repo` read scope on your target repo
- Slack app with:
  - `app_mentions:read`, `chat:write`, `channels:history` scopes
  - Socket Mode enabled (for receiving events)
  - Bot installed to your workspace
- Slack MCP OAuth token (from Slack's MCP integration)

---

## Setup

```bash
npm install
cp .env.example .env
# fill in ANTHROPIC_API_KEY, GITHUB_TOKEN, GITHUB_REPO_URL,
# SLACK_BOT_TOKEN, SLACK_APP_TOKEN, SLACK_MCP_ACCESS_TOKEN

# Run once — creates agent + environment + vault, prints IDs
npm run setup

# Copy printed AGENT_ID, AGENT_VERSION, ENV_ID, VAULT_ID into .env

# Start the Slack bot (runs continuously)
npm start
```

---

## How it works

```
Slack @mention or DM
        ↓
runtime.ts (Slack Socket Mode)
        ↓
sessions.create() with:
  - agent_id + agent_version  (from setup, pre-created)
  - environment_id            (from setup, pre-created)
  - vault_ids: [vault_id]     (injects Slack OAuth at runtime)
  - resources: [github_repo]  (mounts repo at /workspace/repo)
        ↓
Open SSE stream FIRST, then send kickoff message
        ↓
Agent loop (Anthropic infrastructure):
  → glob /workspace/repo/**   (find relevant files)
  → grep "search term"        (locate specific code)
  → read /workspace/repo/...  (read file content)
  → slack_post_message        (Slack MCP → post answer)
        ↓
session.status_idle (stop_reason: end_turn)
        ↓
poll → archive session
```
