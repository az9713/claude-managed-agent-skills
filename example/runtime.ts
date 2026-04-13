/**
 * RUNTIME — run continuously as the Slack bot
 *
 * Listens for Slack @mentions and DMs via Socket Mode.
 * For each question, creates a Managed Agent session that:
 *   1. Mounts the GitHub repo at /workspace/repo
 *   2. Uses glob/grep/read to explore the codebase
 *   3. Posts the answer back to Slack via the Slack MCP tool
 *
 * Prerequisites: run setup.ts first, then fill AGENT_ID/ENV_ID/VAULT_ID in .env
 *
 * Usage:
 *   npx ts-node runtime.ts
 */

import Anthropic from "@anthropic-ai/sdk";
import { App, LogLevel } from "@slack/bolt";
import * as dotenv from "dotenv";

dotenv.config();

// ── Config (loaded once at startup, never recreated) ─────────────────────────
const AGENT_ID = process.env.AGENT_ID!;
const AGENT_VERSION = Number(process.env.AGENT_VERSION);
const ENV_ID = process.env.ENV_ID!;
const VAULT_ID = process.env.VAULT_ID!;
const GITHUB_REPO_URL = process.env.GITHUB_REPO_URL!;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN!;

if (!AGENT_ID || !ENV_ID || !VAULT_ID) {
  console.error("Missing AGENT_ID, ENV_ID, or VAULT_ID. Run setup.ts first.");
  process.exit(1);
}

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── Slack app (Socket Mode) ───────────────────────────────────────────────────
const slack = new App({
  token: process.env.SLACK_BOT_TOKEN,
  appToken: process.env.SLACK_APP_TOKEN,
  socketMode: true,
  logLevel: LogLevel.WARN,
});

// ── Ask the agent a question ──────────────────────────────────────────────────
async function askAgent(
  question: string,
  channelId: string,
  userId: string
): Promise<void> {
  console.log(`[session] new — user=${userId} channel=${channelId}`);

  // Create session (every run) — points at the pre-created agent
  const session = await anthropic.beta.sessions.create({
    agent: { type: "agent", id: AGENT_ID, version: AGENT_VERSION },
    environment_id: ENV_ID,
    vault_ids: [VAULT_ID], // injects Slack MCP credentials at runtime
    resources: [
      {
        type: "github_repository",
        url: GITHUB_REPO_URL,
        authorization_token: GITHUB_TOKEN,
        checkout: { type: "branch", name: "main" },
        mount_path: "/workspace/repo",
      },
    ],
    title: `Q from <@${userId}> — ${question.slice(0, 60)}`,
  });

  console.log(`[session] created ${session.id}`);

  const kickoff = `The user <@${userId}> asked in channel <#${channelId}>:

"${question}"

Please:
1. Search the codebase at /workspace/repo using glob, grep, and read
2. Answer their question, citing file paths and line numbers where relevant
3. Post your answer to Slack channel <#${channelId}> using the slack_post_message tool`;

  // CRITICAL: open stream BEFORE sending the message
  const stream = await anthropic.beta.sessions.events.stream(session.id);

  await anthropic.beta.sessions.events.send(session.id, {
    events: [
      {
        type: "user.message",
        content: [{ type: "text", text: kickoff }],
      },
    ],
  });

  // ── Event loop ──────────────────────────────────────────────────────────────
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;

  for await (const event of stream) {
    switch (event.type) {
      case "agent.message":
        // Agent text — usually empty when it uses Slack MCP to reply
        for (const block of event.content) {
          if (block.type === "text" && block.text.trim()) {
            console.log(`[agent] ${block.text.slice(0, 120)}...`);
          }
        }
        break;

      case "agent.thinking":
        // Extended thinking blocks (logged but not shown to user)
        console.log(`[thinking] ${String(event.thinking).slice(0, 80)}...`);
        break;

      case "agent.tool_use":
        console.log(`[tool] ${event.name} — ${JSON.stringify(event.input).slice(0, 80)}`);
        break;

      case "agent.mcp_tool_use":
        console.log(`[mcp:${event.mcp_server_name}] ${event.name}`);
        break;

      case "agent.mcp_tool_result":
        // Slack post confirmed
        if (event.mcp_server_name === "slack") {
          console.log(`[mcp:slack] message posted`);
        }
        break;

      case "span.model_request_end":
        inputTokens += event.model_usage?.input_tokens ?? 0;
        outputTokens += event.model_usage?.output_tokens ?? 0;
        cacheReadTokens += event.model_usage?.cache_read_input_tokens ?? 0;
        break;

      case "session.status_terminated":
        console.log(`[session] terminated ${session.id}`);
        goto_done: break;

      case "session.status_idle":
        // Only break when truly done — not when waiting on tool confirmation
        if (event.stop_reason.type !== "requires_action") {
          console.log(`[session] idle (${event.stop_reason.type}) ${session.id}`);
          break;
        }
        // requires_action = waiting on tool confirmation — don't break
        continue;

      case "session.error":
        console.error(`[session] error: ${JSON.stringify(event)}`);
        break;
    }

    // Break out of the for..of when terminated or idle+terminal
    if (
      event.type === "session.status_terminated" ||
      (event.type === "session.status_idle" &&
        event.stop_reason.type !== "requires_action")
    ) {
      break;
    }
  }

  // Token usage summary
  console.log(
    `[session] done — in=${inputTokens} out=${outputTokens} cache_read=${cacheReadTokens}`
  );

  // Clean up — poll before archive (post-idle status-write race)
  for (let i = 0; i < 10; i++) {
    const s = await anthropic.beta.sessions.retrieve(session.id);
    if (s.status !== "running") break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await anthropic.beta.sessions.archive(session.id);
}

// ── Slack event handlers ──────────────────────────────────────────────────────

// @mentions in channels
slack.event("app_mention", async ({ event, say }) => {
  const text = event.text.replace(/<@[A-Z0-9]+>/g, "").trim();
  if (!text) return;

  // Acknowledge immediately so Slack doesn't retry
  await say({ text: `On it, <@${event.user}>! Looking through the codebase...` });

  try {
    await askAgent(text, event.channel, event.user);
  } catch (err: any) {
    console.error("[error]", err.message);
    await say({ text: `Sorry <@${event.user}>, something went wrong: ${err.message}` });
  }
});

// Direct messages
slack.message(async ({ message, say }) => {
  if (message.subtype) return; // ignore bot messages, edits, etc.
  const msg = message as any;
  if (!msg.text?.trim()) return;

  await say({ text: `On it! Looking through the codebase...` });

  try {
    await askAgent(msg.text.trim(), msg.channel, msg.user);
  } catch (err: any) {
    console.error("[error]", err.message);
    await say({ text: `Something went wrong: ${err.message}` });
  }
});

// ── Start ─────────────────────────────────────────────────────────────────────
(async () => {
  await slack.start();
  console.log("✓ Codebase Q&A bot running");
  console.log(`  Agent:  ${AGENT_ID} (v${AGENT_VERSION})`);
  console.log(`  Env:    ${ENV_ID}`);
  console.log(`  Vault:  ${VAULT_ID}`);
  console.log(`  Repo:   ${GITHUB_REPO_URL}`);
  console.log("\nWaiting for @mentions and DMs...");
})();
