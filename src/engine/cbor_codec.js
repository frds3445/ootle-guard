// Security-hardened RFC 8949 CBOR Binary Decoder and Tari Ootle InstructionArg
// Literal CBOR Encoder (BinaryTag 128 = ComponentAddress, 131 = ResourceAddress,
// 132 = VaultId). Enforces strict depth and remaining-byte bounds before allocation.

const MAX_CBOR_DEPTH = 8;
const MAX_COLLECTION_LEN = 256;

const TARI_BINARY_TAGS = {
  128: "ComponentAddress",
  129: "Metadata",
  130: "NonFungibleAddress",
  131: "ResourceAddress",
  132: "VaultId",
  133: "BucketId",
  135: "ProofId",
};

/**
 * Decodes a base64-encoded Tari Ootle CBOR substate payload into a structured AST summary.
 */
export function decodeBase64CborSubstate(base64Blob) {
  if (!base64Blob || typeof base64Blob !== "string") {
    return { ok: false, error: "Empty CBOR payload" };
  }
  try {
    const bytes = base64ToBytes(base64Blob);
    const cursor = { bytes, offset: 0 };
    const ast = readCborItem(cursor, 0);
    const summary = summarizeCborAst(ast);
    return {
      ok: true,
      byteLength: bytes.length,
      ast,
      taggedAddresses: summary.taggedAddresses,
      fieldSymbols: summary.fieldSymbols,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function readCborItem(cursor, depth) {
  if (depth > MAX_CBOR_DEPTH) {
    throw new RangeError("CBOR nesting exceeds MAX_CBOR_DEPTH (8)");
  }
  assertRemaining(cursor, 1);
  const initial = cursor.bytes[cursor.offset++];
  const major = initial >> 5;
  const info = initial & 0x1f;
  const lengthOrVal = readAdditionalValue(cursor, info);
  return dispatchMajorType(cursor, { major, info, lengthOrVal, depth });
}

function assertRemaining(cursor, needed) {
  if (needed < 0 || cursor.offset + needed > cursor.bytes.length) {
    throw new RangeError("Truncated CBOR frame or declared length exceeds remaining bytes");
  }
}

function readAdditionalValue(cursor, info) {
  if (info < 24) return info;
  const byteCounts = { 24: 1, 25: 2, 26: 4, 27: 8 };
  const count = byteCounts[info];
  if (!count) {
    throw new Error(`Unsupported CBOR additional info (${info})`);
  }
  assertRemaining(cursor, count);
  let val = 0;
  for (let i = 0; i < count; i++) {
    val = val * 256 + cursor.bytes[cursor.offset++];
  }
  if (!Number.isSafeInteger(val)) {
    throw new RangeError("CBOR integer exceeds JavaScript MAX_SAFE_INTEGER");
  }
  return val;
}

function dispatchMajorType(cursor, ctx) {
  const { major, info, lengthOrVal, depth } = ctx;
  if (major === 0) return lengthOrVal;
  if (major === 1) return -1 - lengthOrVal;
  if (major === 2) return readCborBytes(cursor, lengthOrVal);
  if (major === 3) return readCborString(cursor, lengthOrVal);
  if (major === 4) return readCborArray(cursor, { count: lengthOrVal, depth });
  if (major === 5) return readCborMap(cursor, { count: lengthOrVal, depth });
  if (major === 6) return readCborTag(cursor, { tag: lengthOrVal, depth });
  return decodeSimpleValue(info);
}

function readCborBytes(cursor, len) {
  assertRemaining(cursor, len);
  const slice = cursor.bytes.subarray(cursor.offset, cursor.offset + len);
  cursor.offset += len;
  return { "@cbor": "bytes", hex: bytesToHex(slice) };
}

function readCborString(cursor, len) {
  assertRemaining(cursor, len);
  const slice = cursor.bytes.subarray(cursor.offset, cursor.offset + len);
  cursor.offset += len;
  return new TextDecoder().decode(slice);
}

function readCborArray(cursor, cfg) {
  const bound = Math.min(cfg.count, MAX_COLLECTION_LEN);
  const arr = [];
  for (let i = 0; i < bound && cursor.offset < cursor.bytes.length; i++) {
    arr.push(readCborItem(cursor, cfg.depth + 1));
  }
  return arr;
}

function readCborMap(cursor, cfg) {
  const bound = Math.min(cfg.count, MAX_COLLECTION_LEN);
  const entries = [];
  for (let i = 0; i < bound && cursor.offset < cursor.bytes.length; i++) {
    const k = readCborItem(cursor, cfg.depth + 1);
    if (cursor.offset >= cursor.bytes.length) break;
    const v = readCborItem(cursor, cfg.depth + 1);
    entries.push([k, v]);
  }
  return { "@cbor": "map", entries };
}

function readCborTag(cursor, cfg) {
  const inner = readCborItem(cursor, cfg.depth + 1);
  const tagName = TARI_BINARY_TAGS[cfg.tag] || `Tag(${cfg.tag})`;
  return { "@cbor": "tag", tag: cfg.tag, tagName, value: inner };
}

function decodeSimpleValue(info) {
  if (info === 20) return false;
  if (info === 21) return true;
  return null;
}

function summarizeCborAst(root) {
  const taggedAddresses = [];
  const fieldSymbols = new Set();
  walkAstNode(root, { taggedAddresses, fieldSymbols });
  return {
    taggedAddresses: taggedAddresses.slice(0, 8),
    fieldSymbols: Array.from(fieldSymbols).slice(0, 20),
  };
}

function walkAstNode(node, acc) {
  if (!node) return;
  if (typeof node === "string" && /^[a-zA-Z_][a-zA-Z0-9_]{2,32}$/.test(node)) {
    acc.fieldSymbols.add(node);
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((child) => walkAstNode(child, acc));
    return;
  }
  if (typeof node === "object") {
    inspectObjectAstNode(node, acc);
  }
}

function inspectObjectAstNode(node, acc) {
  if (node["@cbor"] === "tag") {
    const hex = node.value?.hex || "";
    if (hex) {
      acc.taggedAddresses.push(`${node.tagName}(0x${hex.slice(0, 16)}...)`);
    }
    walkAstNode(node.value, acc);
    return;
  }
  if (node["@cbor"] === "map") {
    node.entries.forEach(([k, v]) => {
      walkAstNode(k, acc);
      walkAstNode(v, acc);
    });
  }
}

/**
 * Encodes a Tari Ootle transaction instruction payload with authentic CBOR Literal arguments
 * ready for `window.tari.submitTransaction` (Sapient / tari_walletd).
 */
export function buildOotleTransactionPayload(context) {
  const feeHex = encodeCborUint(Number(context.maxFee || 1350));
  const amountHex = encodeCborUint(Number(context.intentAmount || 6000));
  const recipientHex = encodeCborString(String(context.recipient || ""));
  const templateClean = String(context.targetTemplate || "").replace(/^template_/, "");

  return {
    network: context.network === "mainnet" ? 1 : 2,
    fee_instructions: [
      {
        CallMethod: {
          call: { Address: "component_ootleguard_treasury_01" },
          method: context.stealthMode ? "pay_fee_confidential" : "pay_fee",
          args: [{ Literal: feeHex }],
        },
      },
    ],
    instructions: [
      {
        CallMethod: {
          call: { Address: "component_ootleguard_treasury_01" },
          method: "evaluate_transfer",
          args: [
            { Literal: recipientHex },
            { Literal: amountHex },
            { Literal: encodeCborString(templateClean) },
          ],
        },
      },
    ],
    inputs: [{ substate_id: "component_ootleguard_treasury_01", version: null }],
    is_dry_run: false,
  };
}

export function encodeCborUint(value) {
  const n = Math.max(0, Math.floor(Number(value)));
  if (n < 24) return bytesToHex(new Uint8Array([n]));
  if (n < 256) return bytesToHex(new Uint8Array([24, n]));
  if (n < 65536) return bytesToHex(new Uint8Array([25, (n >> 8) & 0xff, n & 0xff]));
  return bytesToHex(
    new Uint8Array([26, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff])
  );
}

function encodeCborLengthHeader(majorMask, len) {
  if (len < 24) return [majorMask | len];
  if (len < 256) return [majorMask | 24, len];
  if (len < 65536) return [majorMask | 25, (len >> 8) & 0xff, len & 0xff];
  return [majorMask | 26, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff];
}

export function encodeCborString(text) {
  const utf8 = new TextEncoder().encode(String(text));
  const prefix = encodeCborLengthHeader(0x60, utf8.length);
  const out = new Uint8Array(prefix.length + utf8.length);
  out.set(prefix, 0);
  out.set(utf8, prefix.length);
  return bytesToHex(out);
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
