// Live Tari Ootle Mainnet and Esmeralda Testnet Indexer REST client,
// RFC 8949 CBOR substate AST inspector, and WASM Template V2 ABI security analyzer.

import { decodeBase64CborSubstate } from "./cbor_codec.js";

export const LIVE_INDEXER_ENDPOINTS = {
  mainnet: [
    "https://indexer-b.ootle.tari.com",
    "https://indexer-a.ootle.tari.com",
  ],
  esmeralda: [
    "https://ootle-indexer-a.tari.com",
  ],
};

const FALLBACK_STATS = {
  mainnet: {
    online: false,
    indexerUrl: "https://indexer-b.ootle.tari.com",
    currentEpoch: 39788,
    consensusEpoch: 39788,
    currentBlockHeight: 397880,
    currentBlockHash: "22874ad343f763887909d3f7f7097e6e64ee338611dddd72889c77152cb33562",
  },
  esmeralda: {
    online: false,
    indexerUrl: "https://ootle-indexer-a.tari.com",
    currentEpoch: 13524,
    consensusEpoch: 13524,
    currentBlockHeight: 1081974,
    currentBlockHash: "d69aa72d5c17e89a4d66c258374909a5cdc1228a7263fa8750c36e53c4420abd",
  },
};

const METHOD_KIND_MAP = {
  RefMut: "MUTATING (&mut self)",
  Ref: "READ-ONLY (&self)",
};

const FUND_KEYWORDS = ["bucket", "vault", "amount", "withdraw", "refund", "settle", "pay", "buy", "deposit", "fund"];

async function fetchIndexerJson(networkId, path) {
  const endpoints = LIVE_INDEXER_ENDPOINTS[networkId];
  for (const baseUrl of endpoints) {
    const result = await tryFetchSingleUrl(baseUrl, path);
    if (result) return result;
  }
  return null;
}

async function tryFetchSingleUrl(baseUrl, path) {
  try {
    const response = await fetch(`${baseUrl}/${path}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(7500),
    });
    const payload = await response.json();
    return { baseUrl, payload };
  } catch (_err) {
    return null;
  }
}

/**
 * Fetches live consensus epoch, L1 block height, and block hash from the Tari Ootle Indexer REST API.
 */
export async function fetchLiveEpochStats(networkId = "mainnet") {
  const hit = await fetchIndexerJson(networkId, "epoch-manager/stats");
  if (!hit) {
    return FALLBACK_STATS[networkId];
  }
  return {
    online: true,
    indexerUrl: hit.baseUrl,
    currentEpoch: hit.payload.current_epoch,
    consensusEpoch: hit.payload.consensus_epoch,
    currentBlockHeight: hit.payload.current_block_height,
    currentBlockHash: hit.payload.current_block_hash,
  };
}

const TEMPLATE_HEX_RE = /^[0-9a-fA-F]{8,64}$/;

/**
 * Fetches and audits the live WASM Template V2 ABI definition directly from the Tari Ootle Indexer.
 */
export async function fetchLiveTemplateAbi(networkId, templateAddress) {
  const cleanHex = String(templateAddress).replace(/^template_/, "").trim();
  if (!TEMPLATE_HEX_RE.test(cleanHex)) {
    return { ok: false, error: "Invalid template hash format (expected 8 to 64 hex characters)." };
  }
  const hit = await fetchIndexerJson(networkId, `templates/${cleanHex}`);
  const v2 = hit?.payload?.definition?.V2;
  if (!v2) {
    return { ok: false, error: `Template ${cleanHex.slice(0, 16)}... not found on ${networkId} indexer.` };
  }
  return {
    ok: true,
    indexerUrl: hit.baseUrl,
    templateHex: cleanHex,
    templateName: v2.template_name,
    abiVersion: v2.abi_version,
    functions: v2.functions,
    audit: auditTemplateAbiFunctions(v2.functions),
  };
}

/**
 * Classifies every function in a Tari Ootle WASM Template ABI by mutability and fund-movement surface.
 */
export function auditTemplateAbiFunctions(functions = []) {
  const analyzed = functions.map(analyzeSingleAbiFunction);
  return {
    totalFunctions: analyzed.length,
    mutatingCount: analyzed.filter((f) => f.isMutating).length,
    readOnlyCount: analyzed.filter((f) => f.isReadOnly).length,
    constructorCount: analyzed.filter((f) => f.isConstructor).length,
    fundMovingCount: analyzed.filter((f) => f.touchesFunds).length,
    analyzed,
  };
}

function analyzeSingleAbiFunction(fn) {
  const kindLabel = resolveFunctionKind(fn.kind);
  const argsFormatted = fn.arguments.map((a) => `${a.name}: ${formatAbiType(a.arg_type)}`);
  const returnFormatted = formatAbiType(fn.output);
  const signatureText = `${fn.name} ${argsFormatted.join(" ")} ${returnFormatted}`.toLowerCase();

  return {
    name: fn.name,
    kindLabel,
    isMutating: kindLabel === "MUTATING (&mut self)",
    isReadOnly: kindLabel === "READ-ONLY (&self)",
    isConstructor: kindLabel === "CONSTRUCTOR / STATIC",
    argsFormatted,
    returnFormatted,
    touchesFunds: FUND_KEYWORDS.some((kw) => signatureText.includes(kw)),
  };
}

function resolveFunctionKind(kind) {
  if (typeof kind === "string") return "CONSTRUCTOR / STATIC";
  return METHOD_KIND_MAP[kind.Method];
}

function formatAbiType(typeObj) {
  if (!typeObj) return "()";
  if (typeof typeObj === "string") return typeObj;
  return typeObj.Other?.name;
}

/**
 * Fetches a live Component or Resource substate from the Tari Ootle Indexer and decodes its RFC 8949 CBOR AST.
 */
export async function fetchLiveSubstate(networkId, substateAddress) {
  const cleanAddr = String(substateAddress).trim();
  const hit = await fetchIndexerJson(networkId, `substates/${encodeURIComponent(cleanAddr)}`);
  if (!hit) {
    return { ok: false, error: `Substate ${cleanAddr.slice(0, 22)}... not found on ${networkId} indexer.` };
  }
  const rawB64 = hit.payload?.state?.up?.substate;
  if (typeof rawB64 !== "string" || rawB64.length === 0) {
    return { ok: false, error: `Indexer response for ${cleanAddr.slice(0, 22)}... contained no encoded CBOR substate.` };
  }
  const cborReport = decodeBase64CborSubstate(rawB64);
  return {
    ok: true,
    indexerUrl: hit.baseUrl,
    address: cleanAddr,
    version: hit.payload.version,
    byteLength: cborReport.byteLength,
    taggedAddresses: cborReport.taggedAddresses,
    decodedTokens: cborReport.fieldSymbols,
  };
}
