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

## End-to-End Prompts for `/claude-api managed-agents-onboard`

Use these prompts in sequence when Claude asks each question during the onboarding interview.

### Step 1 — Invoke the skill

```
/claude-api managed-agents-onboard
```

### Step 2 — Know or explore?

```
I know what I want. I want a Slack bot that answers developer questions
about a private GitHub repository. The agent should read files from the
repo using glob, grep, and read tools, then send the answer back to the
user via Slack. No write, edit, or bash — the repo is read-only.
```

### Step 3 — Round A: Tools

When asked about tools:

```
Built-in tools: enable read, glob, grep only. Disable write, edit, bash,
web_fetch, web_search — the agent only needs to read the codebase.

MCP servers: Slack. I'll provide the Slack MCP URL.

No custom tools needed.
```

When asked for the Slack MCP URL:

```
Slack MCP URL: https://mcp.slack.com/
I have a Slack OAuth token. I'll provide it as a vault credential.
```

### Step 4 — Round B: Skills, files, repos

```
No prebuilt skills needed.

GitHub repo: https://github.com/<your-org>/<your-repo>
I have a GitHub PAT with repo read access.
Mount at: /workspace/repo
Branch: main

No files to upload.
```

### Step 5 — Round C: Environment and identity

```
Networking: package_managers_and_custom
Allowed hosts: mcp.slack.com, api.slack.com

Agent name: Codebase Assistant

System prompt:
You are an expert software engineer with deep knowledge of this codebase.
When a developer asks a question, use glob, grep, and read to navigate
the repository at /workspace/repo and find the relevant code.
Always cite the file path and line numbers when referencing code.
Keep answers concise and technical. After answering, send your response
to Slack using the Slack MCP tool — send it to the same channel the
question came from.

Model: claude-sonnet-4-6
```

### Step 6 — Session setup

```
Vault: create a new vault called "slack-credentials"
Credential: Slack OAuth token (mcp_oauth type) for https://mcp.slack.com/

Kickoff message (sent per session, varies — see runtime.ts):
The user <@UXXXXXXX> asked in channel <#CXXXXXXX>: "<their question>"
Please answer their question using the codebase at /workspace/repo,
then send your answer to channel <#CXXXXXXX>.
```

---

## Files

| File | When to run |
|------|-------------|
| `setup.ts` | Once — creates environment + agent, prints IDs |
| `runtime.ts` | Always running — Slack bot, creates sessions per question |
| `.env.example` | Copy to `.env`, fill in credentials |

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
# fill in .env

# Run once — creates agent + environment, saves IDs
npx ts-node setup.ts

# Copy printed AGENT_ID, AGENT_VERSION, ENV_ID, VAULT_ID into .env

# Start the bot (runs forever)
npx ts-node runtime.ts
```

---

## How it works

```
Slack message → runtime.ts receives event
                    ↓
             sessions.create() with:
               - agent ID (from setup)
               - environment ID (from setup)
               - vault ID (Slack credentials)
               - GitHub repo resource
                    ↓
             Open SSE stream
                    ↓
             Send kickoff message (question + channel + user)
                    ↓
             Agent: glob/grep/read the codebase
             Agent: Slack MCP → post answer to channel
                    ↓
             session.status_idle (end_turn) → archive session
```
