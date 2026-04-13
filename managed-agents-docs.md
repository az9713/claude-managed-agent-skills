# The `/claude-api` Skill: Comprehensive Guide to Claude Managed Agents

## Table of Contents

1. [Overview](#overview)
2. [What is the `/claude-api` Skill?](#what-is-the-claude-api-skill)
3. [Managed Agents: Deep Dive](#managed-agents-deep-dive)
4. [Code Examples](#code-examples)
5. [Decision Guide](#decision-guide)
6. [Limitations](#limitations)
7. [Invoking the Skill](#invoking-the-skill)

---

## Overview

The `/claude-api` skill in Claude Code enables you to **build, debug, and optimize Claude API / Anthropic SDK applications**. With a specific focus on **Managed Agents**, this skill provides guidance for creating autonomous agents that run in Anthropic's cloud infrastructure, complete with tool execution, custom integrations, and persistent state.

**Key trigger conditions:**
- Code imports `anthropic` or `@anthropic-ai/sdk`
- You ask to use the Claude API, Anthropic SDKs, or Managed Agents (`/v1/agents`, `/v1/sessions`)
- You ask to add, modify, debug, optimize, or improve Claude features (prompt caching, adaptive thinking, compaction, batch, files API, etc.)

---

## What is the `/claude-api` Skill?

The `/claude-api` skill is a **Claude Code custom skill** that assists with building applications using the Claude API and its SDKs. It helps with:

- **Setup and authentication** — Getting API keys, installing SDKs
- **Model selection** — Choosing between Claude Opus, Sonnet, Haiku, and understanding capabilities
- **Managed Agents development** — Creating agents, managing sessions, streaming events
- **Tool integration** — Using built-in tools, custom tools, MCP servers
- **Prompt optimization** — Improving prompts, implementing prompt caching, cache strategies
- **Advanced features** — Extended thinking, structured outputs, vision, citations, PDF support
- **SDK debugging** — Fixing SDK-related issues, understanding error codes
- **Cost optimization** — Cache hit rates, token efficiency, batch processing

### When to Use It

```bash
# Invoke directly
/claude-api

# Or mention in your prompt
"I'm building a Managed Agent that needs bash and file tools"
"Help me debug this cache miss in my Anthropic SDK code"

# Auto-triggers when your code imports the SDK
import anthropic  # Python — triggers the skill
```

---

## Managed Agents: Deep Dive

### What Are Managed Agents?

**Managed Agents** are autonomous AI systems that run in Anthropic's cloud infrastructure. Unlike raw Claude API calls, Managed Agents:

- **Persist** — An agent is created once with a versioned configuration, then referenced by ID
- **Run autonomously** — The agent loop (Claude model + tool execution) runs on Anthropic's servers
- **Execute tools** — Built-in tools (bash, file operations, web search) execute in isolated containers
- **Integrate custom tools** — Your application handles custom tool calls via events
- **Maintain state** — Sessions provide stateful interactions; context compaction is automatic
- **Stream events** — Real-time SSE events for agent decisions, tool calls, and results

**Architecture:**
```
Your Application
    ↓
Session (stateful interaction)
    ↓
Anthropic's Managed Agent Loop
    ├── Claude Model (inference)
    └── Tool Executor (isolated container)
        ├── Built-in tools (bash, read, write, etc.)
        ├── MCP servers (GitHub, Linear, etc.)
        └── Custom tools (your app responds via events)
```

### Agent vs Session vs Environment

Understanding these three primitives is essential.

#### 1. Agent (Persistent Configuration)

An **agent** is a persisted, versioned object at `/v1/agents` that defines **what your agent is**.

**Immutable properties per version:**
- `model` — Which Claude model to use (e.g., `claude-opus-4-6`)
- `system` — The agent's system prompt and persona
- `tools` — Capability declarations (built-in toolset, MCP servers, custom tools)
- `mcp_servers` — Third-party integrations (GitHub, Linear, Asana, etc.)
- `skills` — Domain-specific knowledge packages (prebuilt or custom)
- `name`, `description`, `metadata` — Descriptive fields

**Versioning:**
- Every `POST /v1/agents/{id}` update creates a new immutable version
- Versions are numeric timestamps: `1772585501101368014`
- Sessions can pin to a specific version or use the latest version
- Enables reproducibility and safe iteration

**Create once:**
```python
agent = client.beta.agents.create(
    name="Code Reviewer",
    model="claude-opus-4-6",
    system="You are a senior engineer. Review code for correctness and security.",
    tools=[
        {"type": "agent_toolset_20260401", "default_config": {"enabled": True}},
    ],
)
# Save: agent.id, agent.version
```

**Never do this in your request path:**
```python
# WRONG: creates orphaned agents on every run
for user_input in user_inputs:
    agent = client.beta.agents.create(...)  # DON'T
```

#### 2. Session (Stateful Interaction)

A **session** is a stateful interaction between your app and an agent inside an environment. It:

- References a pre-created agent by ID (with optional version pinning)
- Provisions an isolated container using the environment template
- Maintains the agent's conversational state
- Produces a real-time SSE event stream
- Can attach resources (files, GitHub repos)
- Has a lifecycle: `idle` → `running` → `idle` → `terminated`

**Create per invocation:**
```python
session = client.beta.sessions.create(
    agent={"type": "agent", "id": "agent_abc123", "version": 1772585501101368014},
    environment_id="env_xyz789",
    title="Code review session",
    resources=[...],  # optional: files, repos
    vault_ids=[...],  # optional: MCP credentials
)
```

**Configuration fields:**
- `agent` — Agent reference (string ID or `{type, id, version}` object)
- `environment_id` — Environment that provides the container
- `title` — Human-readable name
- `resources` — Files and GitHub repos to mount
- `vault_ids` — Vault IDs for MCP credentials
- `metadata` — Key-value pairs (max 8)

#### 3. Environment (Container Template)

An **environment** is a reusable template for provisioning containers. It defines:

- **Networking** — What the container can reach
  - `unrestricted` — Full internet (except legal blocklist)
  - `package_managers_and_custom` — Package managers + explicit allowlist
- **Compute resources** — CPU, memory, disk (managed by Anthropic)

**Create once per environment tier:**
```python
env = client.beta.environments.create(
    name="production",
    config={
        "type": "cloud",
        "networking": {
            "type": "package_managers_and_custom",
            "allowed_hosts": ["api.example.com", "mcp.linear.app"],
        },
    },
)
# Save: env.id
```

### The Mandatory Agent → Session Flow

```
SETUP (once, before shipping):
  1. client.beta.agents.create(...) → save agent.id, agent.version
  2. client.beta.environments.create(...) → save env.id

RUNTIME (every invocation):
  1. client.beta.sessions.create(agent=agent_id, environment_id=env_id)
  2. Open stream: client.beta.sessions.stream(session_id)
  3. Send message: client.beta.sessions.events.send(...)
  4. Process events from the stream
  5. Break when session.status_terminated or session.status_idle (with correct gate)
```

**Correct pattern — load IDs from config:**
```python
AGENT_ID = os.environ["AGENT_ID"]
AGENT_VERSION = int(os.environ["AGENT_VERSION"])
for user_input in user_inputs:
    session = client.beta.sessions.create(
        agent={"type": "agent", "id": AGENT_ID, "version": AGENT_VERSION},
        environment_id=ENV_ID,
    )
```

### Agent Configuration Deep Dive

#### Model Selection

The default model for Managed Agents is `claude-opus-4-6`.

**Supported models:**
- `claude-opus-4-6` — Most capable, recommended for Managed Agents
- `claude-sonnet-4-6` — Balanced performance/cost
- `claude-haiku-4-5` — Fast, lightweight

#### System Prompt

```python
agent = client.beta.agents.create(
    name="Code Reviewer",
    system="""You are a senior software engineer with 15 years of experience.

Your responsibilities:
1. Review code for correctness, performance, and security
2. Explain issues clearly with line references
3. Suggest actionable fixes, not vague criticisms
4. Consider the broader codebase context

Tools at your disposal:
- bash: run tests, linters, build commands
- read: examine source files and documentation
- grep: search for patterns across the codebase
- web_search: research solutions and best practices

Always prioritize security vulnerabilities and correctness issues.
Format findings as a structured report.""",
    ...
)
```

#### Tools Declaration

Agents can use three types of tools:

**1. Agent Toolset (Built-in)**

The `agent_toolset_20260401` includes 8 built-in tools that execute in the container:

```python
tools=[{
    "type": "agent_toolset_20260401",
    "default_config": {"enabled": True},
}]
```

**Available tools:**
- `bash` — Execute shell commands (bash, Python, npm, etc.)
- `read` — Read files (text, images, PDFs, Jupyter notebooks)
- `write` — Write files
- `edit` — String replacement in files
- `glob` — File pattern matching
- `grep` — Regex text search
- `web_fetch` — Fetch content from URLs (respects robots.txt)
- `web_search` — Search the web (Bing backend)

**Selective enablement:**
```python
tools=[{
    "type": "agent_toolset_20260401",
    "default_config": {
        "enabled": True,
        "permission_policy": {"type": "always_allow"},
    },
    "configs": [
        {"name": "bash", "enabled": False},  # disable bash entirely
        {
            "name": "web_search",
            "permission_policy": {"type": "always_ask"},  # require approval
        },
    ],
}]
```

**2. MCP Tools**

MCP (Model Context Protocol) servers expose standardized capabilities. Declare them on the agent:

```python
agent = client.beta.agents.create(
    name="GitHub Agent",
    mcp_servers=[
        {
            "type": "url",
            "name": "github",
            "url": "https://api.githubcopilot.com/mcp/",
        }
    ],
    tools=[
        {"type": "agent_toolset_20260401"},
        {"type": "mcp_toolset", "mcp_server_name": "github"},
    ],
    ...
)
```

Credentials are attached at **session creation** via vaults (see Vault Credentials section below).

**3. Custom Tools**

Custom tools are handled by your application. When the agent calls one, the session goes idle and waits for your result:

```python
tools=[
    {"type": "agent_toolset_20260401"},
    {
        "type": "custom",
        "name": "query_database",
        "description": "Run a SQL query and return results as JSON",
        "input_schema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "SQL SELECT query"},
                "limit": {"type": "integer", "description": "Max rows (default 100)"},
            },
            "required": ["query"],
        },
    },
]
```

In your event loop, handle `agent.custom_tool_use` events:

```python
for event in stream:
    if event.type == "agent.custom_tool_use":
        result = execute_tool_in_your_app(event.tool_name, event.input)
        client.beta.sessions.events.send(
            session_id=session.id,
            events=[{
                "type": "user.custom_tool_result",
                "custom_tool_use_id": event.id,
                "content": [{"type": "text", "text": result}],
            }],
        )
```

**Keep credentials host-side:**
Custom tools let you keep secrets out of the container. Your app handles the call with its own API keys:

```python
# Agent declares tool (no credentials exposed to container)
{"type": "custom", "name": "create_linear_issue", ...}

# Your app handles with host-side key
if event.tool_name == "create_linear_issue":
    issue = linear_client.create_issue(...)  # YOUR API key stays in your app
    result = f"Created issue: {issue.url}"
```

### Session Configuration: Resources, Vaults, and MCP

#### File and Repository Mounts

**Upload and mount a file:**
```python
# 1. Upload
with open("data.csv", "rb") as f:
    file = client.beta.files.upload(file=f)

# 2. Attach to session
session = client.beta.sessions.create(
    agent=agent_id,
    environment_id=env_id,
    resources=[{
        "type": "file",
        "file_id": file.id,
        "mount_path": "/workspace/data.csv",  # absolute path in container
    }],
)
```

**Mount a GitHub repository:**
```python
session = client.beta.sessions.create(
    agent=agent_id,
    environment_id=env_id,
    resources=[{
        "type": "github_repository",
        "url": "https://github.com/owner/repo",
        "authorization_token": os.environ["GITHUB_TOKEN"],
        "checkout": {"type": "branch", "name": "main"},
        "mount_path": "/workspace/repo",
    }],
)
```

#### Vault Credentials for MCP

Vaults store credentials securely. Credentials are decrypted at session runtime and injected into the MCP server.

**Create a vault:**
```python
vault = client.beta.vaults.create(name="my-mcp-credentials")
```

**Add an OAuth credential:**
```python
credential = client.beta.vaults.credentials.create(
    vault_id=vault.id,
    display_name="GitHub MCP",
    auth={
        "type": "mcp_oauth",
        "mcp_server_url": "https://api.githubcopilot.com/mcp/",
        "access_token": "ghu_...",
        "expires_at": "2026-06-01T00:00:00Z",
        "refresh": {
            "refresh_token": "ghr_...",
            "client_id": "your-github-app-client-id",
            "token_endpoint": "https://github.com/login/oauth/access_token",
            "token_endpoint_auth": {"type": "none"},
        },
    },
)
```

**Attach vault to session:**
```python
session = client.beta.sessions.create(
    agent=agent_id,
    environment_id=env_id,
    vault_ids=[vault.id],  # Anthropic auto-refreshes OAuth tokens
)
```

**Vault credential auth types:**

| Type | Use when |
|------|---------|
| `none` | Public OAuth client (no secret) |
| `client_secret_basic` | Secret via HTTP Basic auth |
| `client_secret_post` | Secret in request body |

### The Agent Toolset: Detailed Reference

The `agent_toolset_20260401` provides 8 capabilities:

| Tool | Description | Common uses |
|------|-------------|-------------|
| `bash` | Execute shell commands | Run tests, build, data processing |
| `read` | Read files (text, images, PDFs, Jupyter) | Examine source, inspect data |
| `write` | Write/overwrite files | Generate output files |
| `edit` | String replacement in files | Targeted code edits |
| `glob` | File pattern matching | Find files: `**/*.py` |
| `grep` | Regex text search | Search patterns across codebase |
| `web_fetch` | Fetch URL content as markdown | Fetch docs, respects robots.txt |
| `web_search` | Web search (Bing) | Research solutions, latest info |

**Output files:** Files written to `/mnt/session/outputs/` are downloadable after the session ends.

### Skills: Prebuilt and Custom

Skills are reusable domain-specific knowledge packages that Claude loads automatically.

#### Prebuilt Anthropic Skills

| Skill ID | Description |
|----------|-------------|
| `xlsx` | Excel file handling (read, write, formulas) |
| `docx` | Word document handling |
| `pptx` | PowerPoint presentation handling |
| `pdf` | PDF document parsing and extraction |

**Attach to agent:**
```python
agent = client.beta.agents.create(
    name="Document Analyst",
    skills=[
        {"type": "anthropic", "skill_id": "xlsx"},
        {"type": "anthropic", "skill_id": "pdf"},
    ],
    ...
)
```

#### Custom Skills

Upload via the Skills API (uses `skills-2025-10-02` beta header), then reference:

```python
skill = client.beta.skills.create(
    name="my-domain-knowledge",
    description="Custom knowledge about our product",
    definition={...}
)

agent = client.beta.agents.create(
    skills=[
        {"type": "custom", "skill_id": skill.id, "version": "latest"},
    ],
    ...
)
```

### Event Streaming and the SSE Flow

Sessions produce a real-time SSE (Server-Sent Events) stream.

#### Key Rule: Stream-First Ordering

**Always open the stream BEFORE sending the message.** The SSE stream only delivers events that occur after it opens.

**Python — correct:**
```python
with client.beta.sessions.stream(session_id=session.id) as stream:
    # Stream is open now — then send the message
    client.beta.sessions.events.send(
        session_id=session.id,
        events=[{"type": "user.message", "content": [{"type": "text", "text": "Go"}]}],
    )
    for event in stream:
        ...
```

**TypeScript — correct:**
```typescript
const stream = await client.beta.sessions.stream(session_id);
// Stream opened, now send message
await client.beta.sessions.events.send(session_id, {
    events: [{ type: "user.message", content: [{ type: "text", text: "Go" }] }],
});
for await (const event of stream) { ... }
```

#### Event Types

| Event Type | When | Key fields |
|-----------|------|-----------|
| `user.message` | You sent a message | `content`, `processed_at` |
| `agent.message` | Agent responded | `content` (text blocks) |
| `agent.thinking` | Extended thinking | `thinking` block |
| `agent.tool_use` | Agent called built-in tool | `name`, `input`, `id`, `evaluated_permission` |
| `agent.tool_result` | Built-in tool completed | `content`, tool name |
| `agent.mcp_tool_use` | Agent called MCP tool | `mcp_server_name`, `name`, `input`, `id` |
| `agent.mcp_tool_result` | MCP tool completed | `content`, server name |
| `agent.custom_tool_use` | Agent called your custom tool | `tool_name`, `input`, `id` — session goes idle |
| `session.status_running` | Agent started working | (status update) |
| `session.status_idle` | Agent finished or waiting | `stop_reason` — **check this!** |
| `session.status_terminated` | Session ended (final) | (terminal state) |
| `session.error` | Error occurred | `error` details |
| `span.model_request_end` | Inference completed | `model_usage` (token counts, cache info) |

#### The Correct Idle-Break Gate

**Critical:** `session.status_idle` fires transiently. The session goes idle while waiting for tool confirmations or custom tool results. Breaking unconditionally on idle leaves those calls hanging.

**Check `stop_reason.type` before breaking:**

```python
for event in stream:
    if event.type == "session.status_terminated":
        break  # always safe to break

    if event.type == "session.status_idle":
        if event.stop_reason.type == "requires_action":
            # Waiting on tool confirmation or custom tool result
            # DON'T break — your event handler should send the result
            continue
        # "end_turn" or "retries_exhausted" — agent is done
        break
```

**`stop_reason.type` values:**

| Value | Meaning | Action |
|-------|---------|--------|
| `end_turn` | Agent finished naturally | Break (done) |
| `retries_exhausted` | Fatal failure after retries | Break (done), check error |
| `requires_action` | Waiting for tool confirmation or custom tool result | Don't break; handle pending tool call |

#### Processing `processed_at`

Every user-sent event appears **twice** on the stream:

1. `processed_at: null` — Event is queued, not yet processed by agent
2. `processed_at: "2026-..."` — Agent processed it

Use this to drive optimistic UI:

```python
for event in stream:
    if event.type == "user.message":
        if event.processed_at is None:
            print(f"Queued: {event.id}")
        else:
            print(f"Acknowledged by agent: {event.id}")
```

#### Token Usage Tracking

```python
for event in stream:
    if event.type == "span.model_request_end":
        u = event.model_usage
        print(f"Input: {u.input_tokens}, Output: {u.output_tokens}")
        print(f"Cache read: {u.cache_read_input_tokens}")
        print(f"Cache write: {u.cache_creation_input_tokens}")
```

### Permission Policies

Control whether tools execute automatically or require approval.

| Policy | Behavior |
|--------|----------|
| `always_allow` | Tool executes automatically (default) |
| `always_ask` | Session goes idle, fires event with `evaluated_permission: "ask"` |

#### Handling Tool Confirmations

```python
for event in stream:
    if event.type == "agent.tool_use" and event.evaluated_permission == "ask":
        print(f"Tool: {event.name}")
        print(f"Input: {event.input}")
        decision = "allow"  # or "deny"
        client.beta.sessions.events.send(
            session_id=session.id,
            events=[{
                "type": "user.tool_confirmation",
                "tool_use_id": event.id,  # use event.id, NOT a toolu_ ID
                "result": decision,
                "deny_message": "Use a safer approach",  # optional, for deny
            }],
        )
```

---

## Code Examples

### Python: Complete Agent Setup and Runtime

**setup.py** (run once):

```python
#!/usr/bin/env python3
import anthropic

client = anthropic.Anthropic()

# Create environment (persistent)
env = client.beta.environments.create(
    name="production",
    config={
        "type": "cloud",
        "networking": {"type": "unrestricted"},
    },
)

# Create agent (persistent)
agent = client.beta.agents.create(
    name="Code Reviewer",
    model="claude-opus-4-6",
    system="""You are a senior code reviewer.

- Review for correctness, security, performance
- Explain issues clearly with line references
- Suggest actionable fixes
- Consider context from related files""",
    tools=[
        {
            "type": "agent_toolset_20260401",
            "default_config": {"enabled": True},
            "configs": [
                {"name": "bash", "permission_policy": {"type": "always_ask"}},
            ],
        },
    ],
)

# Save to .env
with open(".env", "w") as f:
    f.write(f"AGENT_ID={agent.id}\n")
    f.write(f"AGENT_VERSION={agent.version}\n")
    f.write(f"ENV_ID={env.id}\n")

print(f"Agent: {agent.id} (v{agent.version})")
print(f"Environment: {env.id}")
```

**run.py** (run per invocation):

```python
#!/usr/bin/env python3
import os
import anthropic
from dotenv import load_dotenv

load_dotenv()
client = anthropic.Anthropic()

AGENT_ID = os.environ["AGENT_ID"]
AGENT_VERSION = int(os.environ["AGENT_VERSION"])
ENV_ID = os.environ["ENV_ID"]

def review_file(file_path: str):
    session = client.beta.sessions.create(
        agent={"type": "agent", "id": AGENT_ID, "version": AGENT_VERSION},
        environment_id=ENV_ID,
    )

    # CRITICAL: Open stream FIRST
    with client.beta.sessions.stream(session_id=session.id) as stream:
        # Then send the message
        client.beta.sessions.events.send(
            session_id=session.id,
            events=[{
                "type": "user.message",
                "content": [{"type": "text", "text": f"Please review {file_path}"}],
            }],
        )

        for event in stream:
            if event.type == "agent.message":
                for block in event.content:
                    if block.type == "text":
                        print(block.text, end="", flush=True)

            elif event.type == "agent.tool_use" and event.evaluated_permission == "ask":
                print(f"\n[Tool approval requested: {event.name}]")
                client.beta.sessions.events.send(
                    session_id=session.id,
                    events=[{
                        "type": "user.tool_confirmation",
                        "tool_use_id": event.id,
                        "result": "allow",
                    }],
                )

            elif event.type == "session.status_terminated":
                break

            elif event.type == "session.status_idle":
                if event.stop_reason.type != "requires_action":
                    break

    client.beta.sessions.archive(session_id=session.id)

if __name__ == "__main__":
    review_file("src/auth.py")
```

### TypeScript: Complete Agent Setup and Runtime

**setup.ts** (run once):

```typescript
import Anthropic from "@anthropic-ai/sdk";
import * as fs from "fs";

const client = new Anthropic();

async function setupAgent() {
    const env = await client.beta.environments.create({
        name: "production",
        config: {
            type: "cloud",
            networking: { type: "unrestricted" },
        },
    });

    const agent = await client.beta.agents.create({
        name: "Code Reviewer",
        model: "claude-opus-4-6",
        system: `You are a senior code reviewer.

- Review for correctness, security, performance
- Explain issues clearly with line references
- Suggest actionable fixes`,
        tools: [
            {
                type: "agent_toolset_20260401",
                default_config: { enabled: true },
                configs: [
                    { name: "bash", permission_policy: { type: "always_ask" } },
                ],
            },
        ],
    });

    fs.writeFileSync(
        ".env",
        `AGENT_ID=${agent.id}\nAGENT_VERSION=${agent.version}\nENV_ID=${env.id}\n`
    );
    console.log(`Agent: ${agent.id} (v${agent.version})`);
    console.log(`Environment: ${env.id}`);
}

setupAgent().catch(console.error);
```

**run.ts** (run per invocation):

```typescript
import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";

dotenv.config();
const client = new Anthropic();

const AGENT_ID = process.env.AGENT_ID!;
const AGENT_VERSION = Number(process.env.AGENT_VERSION);
const ENV_ID = process.env.ENV_ID!;

async function reviewFile(filePath: string) {
    const session = await client.beta.sessions.create({
        agent: { type: "agent", id: AGENT_ID, version: AGENT_VERSION },
        environment_id: ENV_ID,
    });

    // CRITICAL: Open stream first
    const stream = await client.beta.sessions.stream(session.id);

    // Then send message
    await client.beta.sessions.events.send(session.id, {
        events: [
            {
                type: "user.message",
                content: [{ type: "text", text: `Please review ${filePath}` }],
            },
        ],
    });

    for await (const event of stream) {
        if (event.type === "agent.message") {
            for (const block of event.content) {
                if (block.type === "text") process.stdout.write(block.text);
            }
        } else if (
            event.type === "agent.tool_use" &&
            event.evaluated_permission === "ask"
        ) {
            console.log(`\n[Tool approval: ${event.name}]`);
            await client.beta.sessions.events.send(session.id, {
                events: [
                    {
                        type: "user.tool_confirmation",
                        tool_use_id: event.id,
                        result: "allow",
                    },
                ],
            });
        } else if (event.type === "session.status_terminated") {
            break;
        } else if (event.type === "session.status_idle") {
            if (event.stop_reason.type !== "requires_action") break;
        }
    }

    await client.beta.sessions.archive(session.id);
}

reviewFile("src/auth.ts").catch(console.error);
```

### Python: Custom Tools with Full Event Loop

```python
#!/usr/bin/env python3
import os
import json
import anthropic
from dotenv import load_dotenv

load_dotenv()
client = anthropic.Anthropic()

AGENT_ID = os.environ["AGENT_ID"]
AGENT_VERSION = int(os.environ["AGENT_VERSION"])
ENV_ID = os.environ["ENV_ID"]

def execute_tool(name: str, input_data: dict) -> str:
    """Execute custom tools on behalf of the agent."""
    if name == "query_database":
        query = input_data.get("query")
        limit = input_data.get("limit", 100)
        # results = db.execute(query, limit)
        results = [{"id": 1, "name": "Example"}]
        return json.dumps(results)
    elif name == "create_ticket":
        ticket_id = f"PROJ-{abs(hash(input_data['title'])) % 10000}"
        return f"Created ticket {ticket_id}: {input_data['title']}"
    else:
        return f"Unknown tool: {name}"


def run_session(user_message: str):
    session = client.beta.sessions.create(
        agent={"type": "agent", "id": AGENT_ID, "version": AGENT_VERSION},
        environment_id=ENV_ID,
    )

    # Send initial message before starting event loop
    client.beta.sessions.events.send(
        session_id=session.id,
        events=[{
            "type": "user.message",
            "content": [{"type": "text", "text": user_message}],
        }],
    )

    # Outer loop for custom tool round-trips
    while True:
        tool_calls = []

        with client.beta.sessions.stream(session_id=session.id) as stream:
            for event in stream:
                if event.type == "agent.message":
                    for block in event.content:
                        if block.type == "text":
                            print(block.text, end="", flush=True)

                elif event.type == "agent.custom_tool_use":
                    tool_calls.append(event)

                elif event.type == "session.status_terminated":
                    return

                elif event.type == "session.status_idle":
                    if event.stop_reason.type != "requires_action":
                        return
                    break  # Break inner loop to handle tool calls

        if not tool_calls:
            break

        # Execute tools and send results
        results = []
        for call in tool_calls:
            output = execute_tool(call.tool_name, call.input)
            results.append({
                "type": "user.custom_tool_result",
                "custom_tool_use_id": call.id,
                "content": [{"type": "text", "text": output}],
            })

        client.beta.sessions.events.send(
            session_id=session.id,
            events=results,
        )


if __name__ == "__main__":
    run_session("Find documentation about authentication and create a ticket to improve it.")
```

---

## Decision Guide: When to Use Each Approach

| Scenario | Use | Why |
|----------|-----|-----|
| Agent needs tools (bash, file I/O, web search) | Managed Agents | Isolated tool execution, automatic context compaction |
| Agent handles custom tools (your database, APIs) | Managed Agents + custom tools | Event-driven architecture, your app controls credentials |
| One-off analysis (classify text, summarize) | Claude API messages | Simple, no overhead |
| Long-running agentic loop (code review, data analysis) | Managed Agents | Persistent state, versioning, auto reconnection |
| Multi-turn conversation with tool use | Managed Agents | Streaming events, idle-break gate, permission policies |
| Batch processing (analyze 1000 documents) | Batch API | Cost-effective, async |
| Real-time web app (chatbot, copilot) | Claude API with tool_use | Lower latency, real-time control |
| Deploying on Bedrock/Vertex/Foundry | Claude API + tool use | Managed Agents is first-party only |

### When NOT to Use Managed Agents

- **Latency-critical paths** — Sessions have ~200-500ms overhead from container provisioning
- **Simple completions** — Just call the messages API directly
- **C# environments** — No SDK support for Managed Agents
- **Third-party cloud** — Bedrock, Vertex AI, Foundry don't support Managed Agents

---

## Limitations and Known Constraints

### Platform Availability

**Managed Agents is first-party only:**
- ✅ Direct Anthropic API (`platform.claude.com`)
- ❌ Amazon Bedrock
- ❌ Google Vertex AI
- ❌ Microsoft Azure Foundry

### SDK Support

| Language | Managed Agents Support |
|----------|----------------------|
| Python | Full |
| TypeScript / JavaScript | Full |
| Go | Full |
| Java / Kotlin / Scala | Full |
| Ruby | Full |
| PHP | Full |
| C# | **Not available** |
| cURL / raw HTTP | Full (manual implementation) |

### API Status

Managed Agents is in **beta**. Required beta header: `managed-agents-2026-04-01`

The SDK sets this automatically for all `client.beta.{agents,environments,sessions,vaults}.*` calls.

Other beta headers:
- `skills-2025-10-02` — Skills API (`/v1/skills`)
- `files-api-2025-04-14` — Files API (`/v1/files`)

### Known Gotchas

1. **Agent creation overhead** — Creating an agent takes 2-3 seconds. Do it once, not per invocation.

2. **Stream-first ordering** — SSE doesn't replay. Open stream before sending messages.

3. **Idle-break gate** — Breaking on raw `session.status_idle` loses custom tool calls. Always check `stop_reason.type != "requires_action"`.

4. **File mount path** — `mount_path` must be an absolute path inside the container (e.g., `/workspace/data.csv`).

5. **Networking and MCP** — If using restricted networking, add MCP server domains to `allowed_hosts`, or tool calls silently fail.

6. **Context window** — Opus 4.6 has 200K tokens. Context compaction is automatic for long sessions.

7. **Session cleanup** — Always call `client.beta.sessions.archive(session_id)` when done to release resources.

---

## Invoking the Skill

### From Claude Code CLI

```bash
# Invoke directly
/claude-api

# With the managed agents onboarding subcommand
/claude-api managed-agents-onboard
```

### The `/claude-api managed-agents-onboard` Subcommand

This subcommand runs an interactive guided interview that helps you configure a Managed Agent from scratch. It walks through:

1. **Mental model check** — Do you know what you want to build, or explore patterns?
2. **Language detection** — Python, TypeScript, or cURL/raw HTTP?
3. **Round A: Tools** — Which built-in tools does your agent need?
4. **Round B: Skills, files, repos** — Prebuilt skills, file mounts, GitHub repos?
5. **Round C: Environment and identity** — Networking requirements, system prompt?
6. **Session setup** — Vault credentials (if using MCP), kickoff message?

At the end, it emits two code blocks:
- **Setup block** — Run once to create agent and environment, save IDs
- **Runtime block** — Run per invocation to create session and process events

---

## Summary: Key Takeaways

| Concept | Key Point |
|---------|-----------|
| **Agents are persistent** | Create once with `agents.create()`, reference by ID forever |
| **Sessions are per-invocation** | Create per run, reference agent by ID + version |
| **Stream-first ordering** | Open stream before sending messages — SSE doesn't replay |
| **Idle-break gate** | Check `stop_reason.type` before breaking on idle — don't lose tool calls |
| **Tools have three types** | Built-in (bash, file I/O, web), MCP (GitHub, Linear), custom (your app) |
| **Credentials are in vaults** | Store in vaults, attach at session creation, Anthropic auto-refreshes OAuth |
| **Beta header required** | `managed-agents-2026-04-01` — SDK sets it automatically |
| **Managed Agents are first-party** | Not available on Bedrock, Vertex, or Foundry |
| **Versions enable reproducibility** | Pin sessions to specific agent versions for consistent behavior |
| **Custom tools keep credentials host-side** | Agent never sees your API keys — you handle the call |
| **Never create agent in request path** | Create once in setup, load ID from environment variable at runtime |
