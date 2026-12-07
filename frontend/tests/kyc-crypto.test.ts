import assert from "node:assert/strict";
import test from "node:test";
import {
  KYC_ENCRYPTION_KEY_ENV,
  KycCryptoError,
  decryptKycDocumentId,
  encryptKycDocumentId,
  getKycDocumentLast4,
  getKycEncryptionKey,
  hashKycDocumentId,
  isValidKycDocumentId,
  maskKycDocumentId,
  normalizeKycDocumentId,
} from "../lib/kyc-crypto.ts";

const KEY_A = Buffer.from("a".repeat(64), "hex");
const KEY_B = Buffer.from("b".repeat(64), "hex");
const DOCUMENT = "123456789";

test("AES-256-GCM encryption round-trips and never embeds the plaintext", () => {
  const ciphertext = encryptKycDocumentId(DOCUMENT, KEY_A);
  assert.match(ciphertext, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(ciphertext.includes(DOCUMENT), false);
  assert.equal(decryptKycDocumentId(ciphertext, KEY_A), DOCUMENT);

  const second = encryptKycDocumentId(DOCUMENT, KEY_A);
  assert.notEqual(ciphertext, second, "random IV must produce a fresh ciphertext");
  assert.equal(decryptKycDocumentId(second, KEY_A), DOCUMENT);
});

test("ciphertext fails authentication when tampered or decrypted with another key", () => {
  const ciphertext = encryptKycDocumentId(DOCUMENT, KEY_A);
  const parts = ciphertext.split(".");
  const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3].slice(0, -2)}AA`;
  assert.throws(() => decryptKycDocumentId(tampered, KEY_A), KycCryptoError);
  assert.throws(() => decryptKycDocumentId(ciphertext, KEY_B), KycCryptoError);
  assert.throws(() => decryptKycDocumentId("v2.a.b.c", KEY_A), KycCryptoError);
  assert.throws(() => decryptKycDocumentId("not-a-ciphertext", KEY_A), KycCryptoError);
});

test("document normalization, validation, keyed hashing, and masking are deterministic", () => {
  const normalized = normalizeKycDocumentId(" 1-2345-6789 ");
  assert.equal(normalized, "123456789");
  assert.equal(isValidKycDocumentId(normalized), true);
  assert.equal(isValidKycDocumentId("1234"), false);
  assert.equal(isValidKycDocumentId("A".repeat(33)), false);
  assert.equal(getKycDocumentLast4(normalized), "6789");
  assert.equal(maskKycDocumentId("6789"), "****6789");

  const hashA = hashKycDocumentId(normalized, KEY_A);
  assert.equal(hashA, hashKycDocumentId(normalizeKycDocumentId("1 2345 6789"), KEY_A));
  assert.match(hashA, /^[a-f0-9]{64}$/);
  assert.notEqual(hashA, hashKycDocumentId(normalized, KEY_B));
  assert.equal(hashA.includes(normalized), false);
});

test("KYC key loading accepts hex/passphrases and rejects placeholders in production", () => {
  const hexEnv = { [KYC_ENCRYPTION_KEY_ENV]: "c".repeat(64) } as unknown as NodeJS.ProcessEnv;
  assert.equal(getKycEncryptionKey(hexEnv).length, 32);

  const passphraseEnv = { [KYC_ENCRYPTION_KEY_ENV]: "a long development passphrase" } as unknown as NodeJS.ProcessEnv;
  assert.equal(getKycEncryptionKey(passphraseEnv).length, 32);
  assert.equal(
    getKycEncryptionKey(passphraseEnv).toString("hex"),
    getKycEncryptionKey(passphraseEnv).toString("hex"),
  );

  assert.throws(
    () => getKycEncryptionKey({ [KYC_ENCRYPTION_KEY_ENV]: "replace-with-64-hex-character-kyc-key", NODE_ENV: "production" } as NodeJS.ProcessEnv),
    KycCryptoError,
  );
  assert.equal(getKycEncryptionKey({ [KYC_ENCRYPTION_KEY_ENV]: "replace-with-64-hex-character-kyc-key", NODE_ENV: "test" } as NodeJS.ProcessEnv).length, 32);
});
