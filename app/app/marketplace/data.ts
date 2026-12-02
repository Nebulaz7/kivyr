/**
 * Marketplace registry.
 *
 * `available: true` means the skill has a real detail page with install steps
 * and a full guide. The reference entries are previews that exist only to show
 * what the shelf will look like.
 */

export type SkillStat = { label: string; value: string };

export type SkillBlock =
  | { kind: "prose"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] };

export type SkillSection = { title: string; blocks: SkillBlock[] };

export type Skill = {
  slug: string;
  name: string;
  author: string;
  verified: boolean;
  tag: string;
  summary: string;
  body: string;
  stats: SkillStat[];
  install?: string;
  runSteps?: string[];
  sections?: SkillSection[];
  available: boolean;
};

export const SKILLS: Skill[] = [
  {
    slug: "kivyr-sol-minute-scalper",
    name: "SOL Minute Scalper",
    author: "Kivyr team",
    verified: true,
    tag: "Scalping",
    summary:
      "Checks SOL once a minute, buys a small dip below its 5 tick average, and exits on a tight profit, a tight loss, or five ticks.",
    body: "A deliberately simple strategy built to generate realistic paper trades fast. One position at a time, ten percent of starting cash per entry, and no live order calls at all. Watch the equity curve fill up in a few minutes.",
    stats: [
      { label: "Tick", value: "60s" },
      { label: "Size", value: "10%" },
      { label: "Open", value: "1" },
    ],
    install: "npx skills add Nebulaz7/kivyr --skill kivyr-sol-minute-scalper",
    runSteps: [
      "Connect your agent to Kivyr first. The skill needs the MCP tools before it can trade.",
      "Run the install command. The Skills CLI drops `SKILL.md` into your agent's skills directory.",
      "Ask your agent to run `kivyr-sol-minute-scalper` for 30 minutes, or say next tick to advance it by hand.",
      "Open the desk and watch positions, fills and drawdown build up in real time.",
    ],
    sections: [
      {
        title: "What it does",
        blocks: [
          {
            kind: "prose",
            text: "A deliberately simple strategy for demos and practice. It trades SOL once per minute using only Kivyr MCP tools. It is not financial advice and is not expected to be profitable. Its job is to generate realistic paper trades so you can watch the dashboard.",
          },
        ],
      },
      {
        title: "Rules the agent must follow",
        blocks: [
          {
            kind: "list",
            items: [
              "Use paper trading only. Never call `request_live_order` from this skill.",
              "Never try to change slippage, fees, or guardrails. Those belong to the user.",
              "Always pass a fresh, unique `idempotency_key` on every order, such as `scalper-<session_id>-<tick>`.",
              "If a tool returns an error, read the `code`, do not retry blindly, and tell the user what happened.",
            ],
          },
        ],
      },
      {
        title: "Setup",
        blocks: [
          {
            kind: "list",
            items: [
              "Call `list_assets` with query `SOL` and use the exact symbol it returns for SOL against USD. Do not guess the symbol.",
              "Call `get_portfolio` to read the cash balance.",
              "Call `start_session` with `duration_minutes` set to the length the user asked for (default 30) and `skill_slug` set to `kivyr-sol-minute-scalper`.",
              "Tell the user the session has started and which settings you will use.",
            ],
          },
        ],
      },
      {
        title: "Settings",
        blocks: [
          {
            kind: "table",
            head: ["Setting", "Default", "Meaning"],
            rows: [
              ["Tick interval", "60 seconds", "How often to check the price"],
              ["Window", "5 ticks", "Recent prices used for the average"],
              ["Buy trigger", "0.10% below average", "Small dip"],
              ["Take profit", "+0.15% from entry", "Sell and lock the gain"],
              ["Stop loss", "-0.10% from entry", "Sell and cut the loss"],
              ["Max hold", "5 ticks", "Sell if neither exit hit"],
              ["Position size", "10% of starting cash", "Keep it small"],
              ["Max open position", "1 at a time", "Never stack positions"],
            ],
          },
        ],
      },
      {
        title: "Each tick",
        blocks: [
          {
            kind: "list",
            items: [
              "Call `get_price` for the SOL symbol and store the mid price in a list of recent prices.",
              "If you have fewer than 5 prices stored, wait for the next tick. Do not trade yet.",
              "Call `get_portfolio` to see whether you hold SOL.",
            ],
          },
          {
            kind: "prose",
            text: "With no SOL held: compute the average of the last 5 prices. If the current price is at least 0.10% below that average, place a market buy of 10% of starting cash divided by the current price, then record the entry price and reset the hold counter to 0.",
          },
          {
            kind: "prose",
            text: "With SOL held: increase the hold counter, compute the change from entry, then sell the exact quantity reported by `get_portfolio` with a market order if the change is +0.15% or more, the change is -0.10% or less, or the hold counter has reached 5. Otherwise do nothing this tick.",
          },
        ],
      },
      {
        title: "Between ticks",
        blocks: [
          {
            kind: "prose",
            text: "Wait about 60 seconds before the next tick. If you have no way to wait, ask the user to say next tick or run you on a timer. Do not call tools in a tight loop.",
          },
        ],
      },
      {
        title: "Ending",
        blocks: [
          {
            kind: "list",
            items: [
              "If you still hold SOL, sell it with a market order.",
              "Call `end_session`.",
              "Call `get_session_report` and summarize in 3 to 5 lines: trades, win rate, final P&L, worst drawdown.",
              "Remind the user that paper results are optimistic, and that real trading adds slippage, fees, and latency.",
            ],
          },
        ],
      },
      {
        title: "Notes for the demo",
        blocks: [
          {
            kind: "list",
            items: [
              "Expect many small trades and small P&L swings. That is normal for this strategy.",
              "It can lose money in a steadily falling market because it keeps buying small dips. That is useful to show on the dashboard.",
            ],
          },
        ],
      },
    ],
    available: true,
  },
  {
    slug: "momentum-breakout",
    name: "Momentum breakout",
    author: "kivyr reference",
    verified: false,
    tag: "Trend",
    summary:
      "Enters long above a 20 period high and rides the move with an ATR trailing stop.",
    body: "Enters long when price closes above a 20 period high with expanding volume, rides the move with an ATR trailing stop, and exits on a close below the 20 period low.",
    stats: [
      { label: "Win rate", value: "42%" },
      { label: "Max drawdown", value: "11.4%" },
      { label: "Trades", value: "318" },
    ],
    available: false,
  },
  {
    slug: "mean-reversion-range",
    name: "Mean reversion range",
    author: "kivyr reference",
    verified: false,
    tag: "Range",
    summary:
      "Buys the lower Bollinger band and sells the upper one while the range holds.",
    body: "Buys the lower Bollinger band and sells the upper one while the 50 period slope stays flat, then stands down as soon as the range breaks.",
    stats: [
      { label: "Win rate", value: "68%" },
      { label: "Max drawdown", value: "7.9%" },
      { label: "Trades", value: "402" },
    ],
    available: false,
  },
  {
    slug: "pairs-divergence",
    name: "Pairs divergence",
    author: "kivyr reference",
    verified: false,
    tag: "Market neutral",
    summary:
      "Opens a spread when the z-score passes two and closes on reversion to zero.",
    body: "Watches two correlated perps, opens the spread when the z-score passes two, and closes on reversion to zero. Long one, short the other, so the market has to be right twice.",
    stats: [
      { label: "Win rate", value: "59%" },
      { label: "Max drawdown", value: "5.2%" },
      { label: "Trades", value: "176" },
    ],
    available: false,
  },
];

export function getSkill(slug: string): Skill | undefined {
  return SKILLS.find((skill) => skill.slug === slug);
}
