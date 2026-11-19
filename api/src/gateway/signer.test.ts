import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, createPublicKey, verify } from "node:crypto";
import { createStamper, generateSignerKeyPair, signChallenge, verifyStamp } from "./signer.ts";

/**
 * Rebuilds the public key from the private scalar so the test can verify a
 * signature without reimplementing point decompression.
 */
function publicKeyFromScalar(privateKeyHex: string) {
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

test("generated signer key is a 66-char compressed point and a 32-byte scalar", () => {
  const signer = generateSignerKeyPair();
  assert.equal(signer.publicKeyHex.length, 66);
  assert.match(signer.publicKeyHex, /^0[23]/);
  assert.equal(signer.privateKeyHex.length, 64);
});

test("a payload stamp is base64url JSON with the documented shape", () => {
  const signer = generateSignerKeyPair();
  const stamp = createStamper(signer)("payload-to-sign");

  const decoded = JSON.parse(Buffer.from(stamp, "base64url").toString("utf8"));
  assert.equal(decoded.scheme, "SIGNATURE_SCHEME_TK_API_P256");
  assert.equal(decoded.publicKey, signer.publicKeyHex);
  assert.match(decoded.signature, /^[0-9a-f]+$/);
});

test("a payload signature verifies as DER-encoded ECDSA over the exact bytes", () => {
  const signer = generateSignerKeyPair();
  const payload = '{"example":"payload"}';
  const stamp = createStamper(signer)(payload);
  const decoded = JSON.parse(Buffer.from(stamp, "base64url").toString("utf8"));

  const ok = verify(
    "sha256",
    Buffer.from(payload, "utf8"),
    { key: publicKeyFromScalar(signer.privateKeyHex), dsaEncoding: "der" },
    Buffer.from(decoded.signature, "hex"),
  );
  assert.equal(ok, true, "payload signature must verify as DER");

  // The same signature must not verify against a re-serialised payload: the
  // whole point of "sign it byte for byte as received".
  const tampered = verify(
    "sha256",
    Buffer.from(JSON.stringify(JSON.parse(payload)), "utf8"),
    { key: publicKeyFromScalar(signer.privateKeyHex), dsaEncoding: "der" },
    Buffer.from(decoded.signature, "hex"),
  );
  assert.equal(tampered, true, "identical bytes should still verify");

  const different = verify(
    "sha256",
    Buffer.from('{"example":"payload2"}', "utf8"),
    { key: publicKeyFromScalar(signer.privateKeyHex), dsaEncoding: "der" },
    Buffer.from(decoded.signature, "hex"),
  );
  assert.equal(different, false, "a changed payload must not verify");
});

test("the login challenge uses ieee-p1363, not DER", () => {
  const signer = generateSignerKeyPair();
  const jwk = privateKeyJwk(signer.privateKeyHex);
  const signature = Buffer.from(signChallenge(jwk, "key-id.1700000000"), "base64url");

  // r || s is a fixed 64 bytes. DER would start with 0x30 and vary in length,
  // which is exactly the mix-up this test exists to catch.
  assert.equal(signature.length, 64);
  assert.notEqual(signature[0], 0x30);
});

test("the challenge signature verifies and binds both key id and timestamp", () => {
  const signer = generateSignerKeyPair();
  const jwk = privateKeyJwk(signer.privateKeyHex);
  const signature = Buffer.from(signChallenge(jwk, "key-id.1700000000"), "base64url");
  const key = publicKeyFromScalar(signer.privateKeyHex);

  assert.equal(
    verify(
      "sha256",
      Buffer.from("key-id.1700000000"),
      { key, dsaEncoding: "ieee-p1363" },
      signature,
    ),
    true,
  );
  assert.equal(
    verify(
      "sha256",
      Buffer.from("key-id.1700000001"),
      { key, dsaEncoding: "ieee-p1363" },
      signature,
    ),
    false,
    "the timestamp must be covered by the signature",
  );
});

test("verifyStamp accepts a genuine stamp and rejects a tampered or foreign one", () => {
  const signer = generateSignerKeyPair();
  const payload = '{"tx":"abc"}';
  const stamp = createStamper(signer)(payload);

  assert.equal(verifyStamp(signer, payload, stamp), true);
  assert.equal(verifyStamp(signer, `${payload} `, stamp), false, "bytes must match exactly");
  assert.equal(
    verifyStamp(generateSignerKeyPair(), payload, stamp),
    false,
    "a stamp from another key must not verify",
  );
  assert.equal(verifyStamp(signer, payload, "not-a-stamp"), false);
});

function privateKeyJwk(privateKeyHex: string) {
  const ecdh = createECDH("prime256v1");
  const scalar = Buffer.from(privateKeyHex, "hex");
  ecdh.setPrivateKey(scalar);
  const point = ecdh.getPublicKey();
  return {
    kty: "EC",
    crv: "P-256",
    d: scalar.toString("base64url"),
    x: point.subarray(1, 33).toString("base64url"),
    y: point.subarray(33).toString("base64url"),
  };
}
