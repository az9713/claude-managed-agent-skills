/**
 * ONE-TIME SETUP — run once, save the printed IDs to .env
 *
 * Creates:
 *   1. Environment (restricted networking — only Slack MCP domains)
 *   2. Agent (codebase Q&A, read-only tools + Slack MCP)
 *   3. Vault + Slack OAuth credential
 *
 * Usage:
 *   npx ts-node setup.ts
 */

import Anthropic from "@anthropic-ai/sdk";
import * as dotenv from "dotenv";

dotenv.config();

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function setup() {
  // ── 1. Environment ────────────────────────────────────────────────────────
  console.log("Creating environment...");
  const env = await client.beta.environments.create({
    name: "codebase-qa-env",
    config: {
      type: "cloud",
      networking: {
        type: "package_managers_and_custom",
        // Allow only Slack MCP — agent has no reason to reach the internet
        allowed_hosts: ["mcp.slack.com", "api.slack.com"],
      },
    },
  });
  console.log(`  ENV_ID=${env.id}`);

  // ── 2. Agent ──────────────────────────────────────────────────────────────
  console.log("Creating agent...");
  const agent = await client.beta.agents.create({
    name: "Codebase Assistant",
    model: "claude-sonnet-4-6",
    system: `You are an expert software engineer with deep knowledge of this codebase.

When a developer asks a question:
1. Use glob, grep, and read to navigate the repository at /workspace/repo
2. Find the relevant code, files, or documentation
3. Formulate a concise, technical answer — cite file paths and line numbers
4. Send your answer to Slack using the slack_post_message tool, posting to the channel specified in the user message

Guidelines:
- Always look before you answer — don't guess file locations
- Keep answers focused and actionable
- If the answer spans multiple files, summarise the key parts
- If you can't find relevant code, say so clearly`,

    tools: [
      {
        // Enable only read-only tools — no write, edit, bash, web access
        type: "agent_toolset_20260401",
        default_config: { enabled: false }, // disable all by default
        configs: [
          { name: "read", enabled: true },
          { name: "glob", enabled: true },
          { name: "grep", enabled: true },
        ],
      },
      // Slack MCP for sending replies
      { type: "mcp_toolset", mcp_server_name: "slack" },
    ],

    mcp_servers: [
      {
        type: "url",
        name: "slack",
        url: "https://mcp.slack.com/",
      },
    ],
  });
  console.log(`  AGENT_ID=${agent.id}`);
  console.log(`  AGENT_VERSION=${agent.version}`);

  // ── 3. Vault + Slack OAuth credential ─────────────────────────────────────
  console.log("Creating vault...");
  const vault = await client.beta.vaults.create({
    name: "slack-credentials",
  });

  console.log("Adding Slack OAuth credential...");
  await client.beta.vaults.credentials.create(vault.id, {
    display_name: "Slack MCP OAuth",
    auth: {
      type: "mcp_oauth",
      mcp_server_url: "https://mcp.slack.com/",
      access_token: process.env.SLACK_MCP_ACCESS_TOKEN!,
      // If your token expires, provide refresh fields:
      // expires_at: "2026-12-31T00:00:00Z",
      // refresh: {
      //   refresh_token: process.env.SLACK_MCP_REFRESH_TOKEN!,
      //   client_id: process.env.SLACK_MCP_CLIENT_ID!,
      //   token_endpoint: "https://slack.com/api/oauth.v2.access",
      //   token_endpoint_auth: { type: "none" },
      // },
    },
  });
  console.log(`  VAULT_ID=${vault.id}`);

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log("\n✓ Setup complete. Add these to your .env:\n");
  console.log(`AGENT_ID=${agent.id}`);
  console.log(`AGENT_VERSION=${agent.version}`);
  console.log(`ENV_ID=${env.id}`);
  console.log(`VAULT_ID=${vault.id}`);
}

setup().catch((err) => {
  console.error("Setup failed:", err.message);
  process.exit(1);
});
