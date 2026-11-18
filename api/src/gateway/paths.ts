import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Repository root, resolved from api/src/gateway/paths.ts */
export const REPO_ROOT = resolve(HERE, "../../..");

/** Secrets directory. Gitignored; created on demand. */
export const SECRETS_DIR = resolve(HERE, "../../.secrets");
