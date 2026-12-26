import { createHash, createPrivateKey, createPublicKey, randomBytes, sign } from "node:crypto";

/**
 * This computer's own payment key, and the messages it signs. The money is in a
 * channel on Stellar that can only pay the family's pot. A signature says "of
 * everything in it, this much in all is yours", so each new one replaces the
 * last, and none of them costs a fee.
 */

const TESTNET = "Test SDF Network ; September 2015";

export const makeSeed = () => randomBytes(32).toString("hex");

function keyFrom(seed) {
  // Node reads a raw Ed25519 seed once it has its standard 16-byte front.
  const front = Buffer.from("302e020100300506032b657004220420", "hex");
  return createPrivateKey({
    key: Buffer.concat([front, Buffer.from(seed, "hex")]),
    format: "der",
    type: "pkcs8",
  });
}

/** The key's public half, written the way Stellar does: G… */
export function publicKeyOf(seed) {
  const spki = createPublicKey(keyFrom(seed)).export({ format: "der", type: "spki" });
  return encode(6 << 3, spki.subarray(-32));
}

/** Signs for `total`, in ten-millionths of a dollar, out of one channel. */
export function signFor(seed, channel, total) {
  return sign(null, commitment(channel, total), keyFrom(seed)).toString("hex");
}

/** The channel contract's own `prepare_commitment`, as Stellar encodes it. */
export function commitment(channel, total) {
  const amount = Buffer.alloc(16);
  amount.writeBigInt64BE(BigInt(total) >> 64n, 0);
  amount.writeBigUInt64BE(BigInt.asUintN(64, BigInt(total)), 8);
  const network = createHash("sha256").update(TESTNET).digest();
  return Buffer.concat([
    ...[number(17), number(1), number(4)], // a map with four entries, sorted by name
    ...[symbol("amount"), number(10), amount],
    ...[symbol("channel"), number(18), number(1), decode(channel)],
    ...[symbol("domain"), symbol("chancmmt")],
    ...[symbol("network"), number(13), number(32), network],
  ]);
}

function number(n) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
}

const symbol = (text) =>
  Buffer.concat([number(15), number(text.length), Buffer.from(text), Buffer.alloc((4 - (text.length % 4)) % 4)]);

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function encode(version, key) {
  const body = Buffer.concat([Buffer.from([version]), key]);
  const check = Buffer.alloc(2);
  check.writeUInt16LE(checksum(body));
  let bits = "";
  for (const byte of Buffer.concat([body, check])) bits += byte.toString(2).padStart(8, "0");
  return bits.match(/.{5}/g).map((five) => ALPHABET[Number.parseInt(five, 2)]).join("");
}

function decode(address) {
  const bits = [...address].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, "0")).join("");
  const bytes = Buffer.from(bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)));
  if (bytes.length !== 35 || bytes.readUInt16LE(33) !== checksum(bytes.subarray(0, 33))) {
    throw new Error("Seabe sent an address that isn't one.");
  }
  return bytes.subarray(1, 33);
}

/** CRC-16/XMODEM, as in every Stellar address. */
function checksum(bytes) {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc;
}
