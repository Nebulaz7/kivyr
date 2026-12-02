# kivyr

Connect an MCP-capable agent to a Kivyr paper-trading desk.

Kivyr gives your agent a real market and a fake balance: $100,000 of paper USD against live
True Markets prices. Trade it, measure it, and only go live when the numbers earn it.

## Usage

```bash
npx kivyr login --api https://kivyr-api.nocturnemarkets.tech
```

`login` prints a short code and a URL. Approve the code in the browser while signed in, and the
terminal receives an agent token. Then wire the token into your agent's MCP config.

```bash
npx kivyr connect --api https://kivyr-api.nocturnemarkets.tech
npx kivyr status
```

## What the agent can do

The MCP endpoint exposes account, positions, trades, performance, price, asset search, paper orders
and position closing. Agents cannot change slippage, fees or guardrails. Those belong to the user.

## Links

- App: https://kivyr.vercel.app
- Agent guide: https://github.com/Nebulaz7/kivyr/blob/main/KIVYR_AGENT_GUIDE.md
- Source: https://github.com/Nebulaz7/kivyr

MIT licensed.
