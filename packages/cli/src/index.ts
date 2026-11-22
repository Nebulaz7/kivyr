#!/usr/bin/env node
/**
 * `kivyr` — connect an agent to a Kivyr paper-trading account.
 *
 * Three commands matter: `login` (device flow, like `gh auth login`), `connect`
 * (writes the MCP config block an agent needs), and `status` (a quick look at the
 * account). Everything else is convenience.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { callTool, pollDeviceFlow, startDeviceFlow } from "./api.js";
import {
  DEFAULT_API_URL,
  clearConfig,
  configPath,
  requireConfig,
  writeConfig,
} from "./config.js";

interface PositionView {
  symbol: string;
  qty: string;
  avgPrice: string;
  markPrice: string;
  marketValue: string;
  unrealizedPnl: string;
}

interface PortfolioView {
  cash: string;
  equity: string;
  marketValue: string;
  unrealizedPnl: string;
  realizedPnl: string;
  positions: PositionView[];
}

interface SkillView {
  slug: string;
  name: string;
  author: string;
  category: string;
  mcpTested: boolean;
  beta: boolean;
  description: string;
  sourceUrl: string;
}

const program = new Command();

program
  .name("kivyr")
  .description("Paper trade with your agent. Go live when it works.")
  .version("0.1.0")
  .showHelpAfterError();

program
  .command("login")
  .description("Sign in and store an agent token for this machine")
  .option("--api <url>", "API base URL", DEFAULT_API_URL)
  .option("--name <name>", "Name shown on the approval screen")
  .action(async (options: { api: string; name?: string }) => {
    const apiUrl = options.api.replace(/\/+$/, "");
    const agentName = options.name ?? `kivyr-cli (${hostname()})`;

    const started = await startDeviceFlow(apiUrl, agentName);

    console.log("");
    console.log("To sign in, open:");
    console.log(`  ${started.verification_uri}`);
    console.log("");
    console.log("and enter the code:");
    console.log("");
    console.log(`  ${started.user_code}`);
    console.log("");
    console.log("Waiting for approval…");

    const deadline = Date.now() + started.expires_in * 1000;
    const interval = Math.max(1, started.interval) * 1000;

    for (;;) {
      if (Date.now() > deadline) {
        throw new Error("Login timed out. Run `npx kivyr login` again.");
      }

      await sleep(interval);
      const poll = await pollDeviceFlow(apiUrl, started.device_code);

      if (poll.status === "pending") {
        process.stdout.write(".");
        continue;
      }

      if (poll.status === "ready") {
        writeConfig({
          apiUrl,
          token: poll.token,
          tokenPrefix: poll.token_prefix,
          userId: poll.user.id,
          email: poll.user.email,
        });
        console.log("");
        console.log(`✓ Signed in as ${poll.user.email ?? poll.user.id}`);
        console.log(`  token ${poll.token_prefix}… saved to ${configPath()}`);
        console.log("  next: npx kivyr connect");
        return;
      }

      if (poll.status === "denied") {
        throw new Error("Login was denied in the browser.");
      }

      throw new Error("The code expired. Run `npx kivyr login` again.");
    }
  });

program
  .command("logout")
  .description("Remove the stored token from this machine")
  .action(() => {
    clearConfig();
    console.log("Signed out. The token is still listed in the dashboard until you revoke it.");
  });

program
  .command("whoami")
  .description("Show who this machine is signed in as")
  .action(() => {
    const config = requireConfig();
    console.log(config.email ?? config.userId);
    console.log(`  user   ${config.userId}`);
    console.log(`  token  ${config.tokenPrefix}…`);
    console.log(`  api    ${config.apiUrl}`);
  });

program
  .command("connect")
  .description("Print (and save) the MCP config block for your agent")
  .option("--json", "Print only the JSON block")
  .action((options: { json?: boolean }) => {
    const config = requireConfig();
    const block = {
      mcpServers: {
        kivyr: {
          type: "http",
          url: `${config.apiUrl}/mcp`,
          headers: { Authorization: `Bearer ${config.token}` },
        },
      },
    };
    const text = JSON.stringify(block, null, 2);

    const outPath = join(homedir(), ".kivyr", "mcp.json");
    mkdirSync(join(homedir(), ".kivyr"), { recursive: true });
    writeFileSync(outPath, text, { mode: 0o600 });

    if (options.json) {
      console.log(text);
      return;
    }

    console.log(text);
    console.log("");
    console.log(`Written to ${outPath}. Merge the "kivyr" entry into your agent's MCP config.`);
    console.log("That token is a secret: do not commit this file.");
  });

program
  .command("status")
  .description("Show your paper account at a glance")
  .action(async () => {
    const config = requireConfig();
    const portfolio = (await callTool(config, "get_portfolio")) as PortfolioView;

    console.log(`cash        ${usd(portfolio.cash)}`);
    console.log(`equity      ${usd(portfolio.equity)}`);
    console.log(`unrealized  ${usd(portfolio.unrealizedPnl)}`);
    console.log(`realized    ${usd(portfolio.realizedPnl)}`);

    if (portfolio.positions.length === 0) {
      console.log("\nno open positions");
      return;
    }

    console.log("\npositions");
    for (const p of portfolio.positions) {
      const side = Number(p.qty) < 0 ? "short" : "long";
      console.log(
        `  ${p.symbol.padEnd(8)} ${side.padEnd(5)} qty ${p.qty}  ` +
          `avg ${usd(p.avgPrice)}  mark ${usd(p.markPrice)}  ` +
          `uPnL ${usd(p.unrealizedPnl)}`,
      );
    }
  });

program
  .command("skills")
  .argument("[slug]", "Show one skill by slug")
  .description("List the curated trading skills, or show one")
  .action(async (slug?: string) => {
    const config = requireConfig();

    if (slug) {
      const skill = (await callTool(config, "get_skill", { slug })) as SkillView;
      console.log(`${skill.name}  by ${skill.author}`);
      console.log(`${skill.sourceUrl}`);
      console.log("");
      console.log(skill.description);
      console.log("");
      console.log(`category  ${skill.category}`);
      console.log(`mcp tested ${skill.mcpTested ? "yes" : "no"}`);
      console.log(`beta       ${skill.beta ? "yes" : "no"}`);
      return;
    }

    const skills = (await callTool(config, "list_skills")) as SkillView[];
    if (skills.length === 0) {
      console.log("no skills in the registry yet");
      return;
    }
    for (const skill of skills) {
      const tags = [skill.beta ? "beta" : null, skill.mcpTested ? "tested" : null]
        .filter(Boolean)
        .join(",");
      console.log(
        `  ${skill.slug.padEnd(20)} ${skill.name.padEnd(28)} ` +
          `${skill.author.padEnd(16)} ${skill.category}${tags ? `  [${tags}]` : ""}`,
      );
    }
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}`);
  // Exit code, not process.exit(): an open keep-alive socket plus a hard exit
  // trips a libuv assertion on Windows.
  process.exitCode = 1;
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Display-only rounding, on Number, because this never touches the ledger. */
function usd(amount: string): string {
  const value = Number(amount);
  if (!Number.isFinite(value)) return amount;
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}
