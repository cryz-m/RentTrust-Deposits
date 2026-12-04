import { createHmac, createPrivateKey, createPublicKey, sign } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const VERSION = { G: 6 << 3, S: 18 << 3 } as const;
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export function crc16Xmodem(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function base32Encode(data: Uint8Array): string {
  let bits = 0, val = 0, out = "";
  for (const b of data) {
    val = (val << 8) | b;
    for (bits += 8; bits >= 5; bits -= 5) out += ALPHABET[(val >>> (bits - 5)) & 31];
  }
  return bits > 0 ? out + ALPHABET[(val << (5 - bits)) & 31] : out;
}

function base32Decode(encoded: string): Buffer {
  let bits = 0, val = 0;
  const bytes: number[] = [];
  for (const ch of encoded.replace(/=+$/, "")) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error("Invalid Base32 character in Stellar StrKey.");
    val = (val << 5) | idx;
    for (bits += 5; bits >= 8; bits -= 8) bytes.push((val >>> (bits - 8)) & 0xff);
  }
  return Buffer.from(bytes);
}

export function encodeStrKey(version: "G" | "S", payload: Uint8Array): string {
  if (payload.length !== 32) throw new Error("Stellar StrKey payload must be 32 bytes.");
  const body = Buffer.concat([Buffer.from([VERSION[version]]), Buffer.from(payload)]);
  const checksum = Buffer.allocUnsafe(2);
  checksum.writeUInt16LE(crc16Xmodem(body), 0);
  return base32Encode(Buffer.concat([body, checksum]));
}

export function decodeStrKey(expectedVersion: "G" | "S", encoded: string): Buffer {
  const raw = base32Decode(encoded.trim());
  if (raw.length !== 35 || raw[0] !== VERSION[expectedVersion]) throw new Error(`Invalid Stellar ${expectedVersion} StrKey.`);
  if (raw.readUInt16LE(33) !== crc16Xmodem(raw.subarray(0, 33))) throw new Error("Invalid Stellar StrKey checksum.");
  return raw.subarray(1, 33);
}

const keyFromSeed = (seed: Uint8Array) => createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, Buffer.from(seed)]), format: "der", type: "pkcs8" });

export function deriveDeterministicStellarKeypair(userId: string, secret: string) {
  const seed = createHmac("sha256", secret).update(`stellar:${userId}`).digest();
  const rawPublicKey = createPublicKey(keyFromSeed(seed)).export({ format: "der", type: "spki" }).subarray(-32);
  return { publicKey: encodeStrKey("G", rawPublicKey), secretSeed: encodeStrKey("S", seed), seed, rawPublicKey };
}

export function signPayloadWithSeed(seed: Uint8Array, hashBytes: Uint8Array): Buffer {
  if (seed.length !== 32) throw new Error("Ed25519 seed must be 32 bytes.");
  return sign(null, Buffer.from(hashBytes), keyFromSeed(seed));
}
