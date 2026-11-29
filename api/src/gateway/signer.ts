import {
  createECDH,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SECRETS_DIR } from "./paths.ts";
import type { SignerKeyFile } from "./config.ts";

/**
 * The signer key approves every wallet transaction for the users it is
 * registered on. A user is bound to the key it was created with, so this key
 * cannot be rotated for an existing user.
 */
export interface Signer {
  /** Compressed public key, 66 hex chars. */
  publicKeyHex: string;
  /** Private scalar, 32 bytes as hex. */
  privateKeyHex: string;
}

const SIGNER_KEY_PATH = join(SECRETS_DIR, "signer-key.json");

/**
 * Loads the signer key, generating one on first run.
 *
 * Written with mode 0600 into a gitignored directory, because losing it means
 * losing the ability to move funds in every wallet registered against it.
 */
export function loadOrCreateSigner(): { signer: Signer; created: boolean; path: string } {
  if (existsSync(SIGNER_KEY_PATH)) {
    const file = JSON.parse(readFileSync(SIGNER_KEY_PATH, "utf8")) as SignerKeyFile;
    if (!file.signer_public_key || !file.signer_private_key) {
      throw new Error(`${SIGNER_KEY_PATH} is missing signer_public_key or signer_private_key`);
    }
    return {
      signer: { publicKeyHex: file.signer_public_key, privateKeyHex: file.signer_private_key },
      created: false,
      path: SIGNER_KEY_PATH,
    };
  }

  // Never mint a key into a slot that is supposed to be occupied. A Gateway
  // user is permanently bound to the public key it was created with, so
  // generating a new one here would not "fix" a missing file -- it would orphan
  // every wallet registered against the old key. Production sets
  // KIVYR_REQUIRE_SIGNER=1 so a bad deploy fails loudly instead.
  if (process.env.KIVYR_REQUIRE_SIGNER === "1") {
    throw new Error(
      `${SIGNER_KEY_PATH} is missing and KIVYR_REQUIRE_SIGNER=1.\n` +
        `  Refusing to generate a new signer key: existing Gateway users are bound\n` +
        `  to the key they were created with and would lose access to their wallets.\n` +
        `  Restore the original signer-key.json into ${SECRETS_DIR}.`,
    );
  }

  const signer = generateSignerKeyPair();
  const file: SignerKeyFile = {
    signer_public_key: signer.publicKeyHex,
    signer_private_key: signer.privateKeyHex,
  };

  mkdirSync(SECRETS_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(SIGNER_KEY_PATH, JSON.stringify(file, null, 2));
  chmodSync(SIGNER_KEY_PATH, 0o600);

  return { signer, created: true, path: SIGNER_KEY_PATH };
}

/** A fresh P-256 signer key, in the shape the signer key file stores. */
export function generateSignerKeyPair(): Signer {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" }) as { d: string };
  const scalar = Buffer.from(jwk.d, "base64url");
  if (scalar.length !== 32) {
    throw new Error(`unexpected P-256 private scalar length: ${scalar.length}`);
  }
  return {
    publicKeyHex: compressedPublicKeyHex(scalar),
    privateKeyHex: scalar.toString("hex"),
  };
}

/**
 * Stamps one wallet payload: DER-encoded ECDSA over P-256/SHA-256 as hex,
 * wrapped with the compressed public key and the scheme, base64url-encoded.
 *
 * Sign the payload string byte-for-byte as received. Parsing and
 * re-serialising it changes the bytes and the signature is rejected.
 */
export function createStamper(signer: Signer): (payload: string) => string {
  const key = privateKeyObject(signer.privateKeyHex);
  return (payload: string): string => {
    const signature = sign("sha256", Buffer.from(payload, "utf8"), key).toString("hex");
    const envelope = JSON.stringify({
      publicKey: signer.publicKeyHex,
      signature,
      scheme: "SIGNATURE_SCHEME_TK_API_P256",
    });
    return Buffer.from(envelope, "utf8").toString("base64url");
  };
}

/**
 * Checks a payload stamp against the key that produced it.
 *
 * This is what lets us prove the wallet-payload path end to end without
 * executing an order. Signing a payload Gateway actually returned, then
 * verifying it here, covers the DER/hex encoding the exchange is pickiest
 * about. A stamp that fails this will be rejected by Gateway too.
 */
export function verifyStamp(signer: Signer, payload: string, stamp: string): boolean {
  let envelope: { publicKey?: string; signature?: string; scheme?: string };
  try {
    envelope = JSON.parse(Buffer.from(stamp, "base64url").toString("utf8"));
  } catch {
    return false;
  }

  if (envelope.scheme !== "SIGNATURE_SCHEME_TK_API_P256") return false;
  if (envelope.publicKey !== signer.publicKeyHex) return false;
  if (!envelope.signature || !/^[0-9a-f]+$/i.test(envelope.signature)) return false;

  return verify(
    "sha256",
    Buffer.from(payload, "utf8"),
    { key: publicKeyObject(signer.privateKeyHex), dsaEncoding: "der" },
    Buffer.from(envelope.signature, "hex"),
  );
}

/**
 * Signs the login challenge `{key_id}.{timestamp}`.
 *
 * Note the encoding difference from a payload stamp: this one uses
 * `ieee-p1363`, which concatenates r and s rather than emitting DER. Each
 * endpoint rejects the other's encoding.
 */
export function signChallenge(privateKeyJwk: object, challenge: string): string {
  const key = createPrivateKey({ key: privateKeyJwk as never, format: "jwk" });
  return sign("sha256", Buffer.from(challenge, "utf8"), {
    key,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
}

function publicKeyObject(privateKeyHex: string): KeyObject {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(privateKeyHex, "hex"));
  const point = ecdh.getPublicKey(); // 0x04 || x || y
  return createPublicKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33).toString("base64url"),
    },
  });
}

function privateKeyObject(privateKeyHex: string): KeyObject {
  const scalar = Buffer.from(privateKeyHex, "hex");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(scalar);
  const point = ecdh.getPublicKey(); // 0x04 || x || y
  return createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      d: scalar.toString("base64url"),
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33).toString("base64url"),
    },
  });
}

/** Compressed SEC1 public key (0x02/0x03 || x) as hex, the form Gateway expects. */
function compressedPublicKeyHex(scalar: Buffer): string {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(scalar);
  return ecdh.getPublicKey("hex", "compressed");
}
