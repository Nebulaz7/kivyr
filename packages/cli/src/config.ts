/**
 * Local CLI state.
 *
 * The token lives in `~/.kivyr/config.json` and nowhere else. It is written with
 * owner-only permissions where the platform honours that, because it is a bearer
 * token for someone's trading account.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface StoredConfig {
  apiUrl: string;
  token: string;
  tokenPrefix: string;
  userId: string;
  email: string | null;
}

// Production by default: `npx kivyr login` has to work for someone who just
// read the docs. Local development passes `--api http://localhost:8787`.
export const DEFAULT_API_URL = "https://kivyr-api.nocturnemarkets.tech";

const DIR = join(homedir(), ".kivyr");
const FILE = join(DIR, "config.json");

export function configPath(): string {
  return FILE;
}

export function readConfig(): StoredConfig | null {
  if (!existsSync(FILE)) return null;
  try {
    const parsed = JSON.parse(readFileSync(FILE, "utf8")) as Partial<StoredConfig>;
    if (typeof parsed.token !== "string" || typeof parsed.apiUrl !== "string") return null;
    return {
      apiUrl: parsed.apiUrl,
      token: parsed.token,
      tokenPrefix: parsed.tokenPrefix ?? parsed.token.slice(0, 12),
      userId: parsed.userId ?? "",
      email: parsed.email ?? null,
    };
  } catch {
    return null;
  }
}

export function writeConfig(config: StoredConfig): void {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
  // writeFileSync's mode is ignored if the file already existed; enforce it.
  try {
    chmodSync(FILE, 0o600);
  } catch {
    // Windows has no POSIX bits; the file is still user-scoped by the home dir.
  }
}

export function clearConfig(): void {
  if (existsSync(FILE)) rmSync(FILE, { force: true });
}

/** Reads the config or throws an error that tells the user what to run. */
export function requireConfig(): StoredConfig {
  const config = readConfig();
  if (!config) {
    throw new Error("Not signed in. Run: npx kivyr login");
  }
  return config;
}
