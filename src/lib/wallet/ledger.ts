// Ledger hardware wallet integration (WebHID + Web Bluetooth).
// Reads ETH account xpub from device, derives addresses, and signs transactions.
import type EthType from "@ledgerhq/hw-app-eth";
import type Transport from "@ledgerhq/hw-transport";
import { createLedgerTransportPreference } from "./ledger-transport";

export type LedgerDiagnostic = {
  at: string;
  level: "info" | "error" | "ledger";
  message: string;
  details?: unknown;
};

const ledgerDiagnostics: LedgerDiagnostic[] = [];
const ledgerDiagnosticListeners = new Set<(event: LedgerDiagnostic) => void>();

function emitLedgerDiagnostic(level: LedgerDiagnostic["level"], message: string, details?: unknown) {
  const event = { at: new Date().toISOString(), level, message, details } satisfies LedgerDiagnostic;
  ledgerDiagnostics.push(event);
  if (ledgerDiagnostics.length > 50) ledgerDiagnostics.shift();
  ledgerDiagnosticListeners.forEach((listener) => listener(event));
  const log = level === "error" ? console.error : level === "ledger" ? console.debug : console.info;
  log("[Ledger]", message, details ?? "");
}

export function getLedgerDiagnostics() {
  return [...ledgerDiagnostics];
}

export function listenLedgerDiagnostics(listener: (event: LedgerDiagnostic) => void) {
  ledgerDiagnosticListeners.add(listener);
  return () => ledgerDiagnosticListeners.delete(listener);
}

let ledgerLogsAttached = false;

async function attachLedgerLogs() {
  if (ledgerLogsAttached || typeof window === "undefined") return;
  ledgerLogsAttached = true;
  try {
    const { listen } = await import("@ledgerhq/logs");
    listen((log) => {
      emitLedgerDiagnostic("ledger", `${log.type}${log.message ? `: ${log.message}` : ""}`, {
        id: log.id,
        type: log.type,
        context: log.context,
      });
    });
  } catch (error) {
    emitLedgerDiagnostic("error", "Unable to attach Ledger low-level logs", normalizeError(error));
  }
}

// Some @ledgerhq sub-packages reference a global `Buffer` (e.g. Buffer.alloc).
// Install it eagerly on both `globalThis` and `window` before any Ledger code
// runs, otherwise the first device call fails with
// "Cannot read properties of undefined (reading 'alloc')".
async function installBufferPolyfill() {
  if (typeof window === "undefined") return;
  const g = globalThis as unknown as { Buffer?: { alloc?: unknown } };
  const w = window as unknown as { Buffer?: { alloc?: unknown }; global?: unknown };
  if (typeof g.Buffer?.alloc === "function") {
    w.Buffer = g.Buffer;
    w.global = g;
    emitLedgerDiagnostic("info", "Buffer already available for Ledger", getRuntimeDiagnostics());
    return;
  }
  const { installLedgerBufferPolyfill } = await import("./buffer-polyfill");
  const status = await installLedgerBufferPolyfill();
  emitLedgerDiagnostic("info", "Installed Ledger Buffer polyfill", { ...status, runtime: getRuntimeDiagnostics() });
  if (typeof g.Buffer?.alloc !== "function") {
    throw new Error("Ledger Buffer polyfill failed to load");
  }
}

export type LedgerTransportKind = "hid" | "ble";

// Runtime imports are dynamic so this module is safe to load during SSR
// (the Ledger libs touch `window`/`navigator` at module init).
async function loadLedger() {
  await installBufferPolyfill();
  await attachLedgerLogs();
  emitLedgerDiagnostic("info", "Loading Ledger Ethereum app module");
  const eth = await import("@ledgerhq/hw-app-eth");
  const Eth = getConstructor<typeof EthType>(eth, "@ledgerhq/hw-app-eth");
  return {
    Eth,
    ledgerService: eth.ledgerService,
  };
}


type TransportFactory = {
  isSupported: () => Promise<boolean>;
  create: () => Promise<Transport>;
  request?: () => Promise<Transport>;
};

async function loadHidTransport(): Promise<TransportFactory> {
  await installBufferPolyfill();
  await attachLedgerLogs();
  emitLedgerDiagnostic("info", "Loading Ledger WebHID transport", getRuntimeDiagnostics());
  const mod = await import("@ledgerhq/hw-transport-webhid");
  return getConstructor<TransportFactory>(mod, "@ledgerhq/hw-transport-webhid");
}

async function loadBleTransport(): Promise<TransportFactory> {
  await installBufferPolyfill();
  await attachLedgerLogs();
  emitLedgerDiagnostic("info", "Loading Ledger Web Bluetooth transport", getRuntimeDiagnostics());
  const mod = await import("@ledgerhq/hw-transport-web-ble");
  return getConstructor<TransportFactory>(mod, "@ledgerhq/hw-transport-web-ble");
}

function getConstructor<T>(mod: unknown, packageName: string): T {
  let value = mod as unknown;
  for (let i = 0; i < 3; i++) {
    if (typeof value === "function") return value as T;
    const next = (value as { default?: unknown })?.default;
    if (!next || next === value) break;
    value = next;
  }
  const keys = value && typeof value === "object" ? Object.keys(value) : [];
  throw new Error(`${packageName} did not export a usable constructor. Export keys: ${keys.join(", ") || "none"}`);
}

function normalizeError(error: unknown) {
  if (error instanceof Error) {
    const extra = error as Error & { id?: unknown; statusCode?: unknown };
    return { name: error.name, message: error.message, id: extra.id, statusCode: extra.statusCode, stack: error.stack };
  }
  return { message: String(error) };
}

function getDiagnosticErrorLabel(error: unknown) {
  const normalized = normalizeError(error);
  const parts = [normalized.name, normalized.id, normalized.statusCode, normalized.message]
    .filter((part): part is string | number => typeof part === "string" || typeof part === "number")
    .map(String)
    .filter(Boolean);
  return parts.join(" · ") || "Unknown error";
}

function getRuntimeDiagnostics() {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const g = globalThis as unknown as { Buffer?: unknown };
  return {
    userAgent: nav?.userAgent,
    secureContext: typeof window !== "undefined" ? window.isSecureContext : undefined,
    hasHid: !!nav && "hid" in nav,
    hasBluetooth: !!nav && "bluetooth" in nav,
    hasBuffer: typeof g.Buffer === "function" || typeof g.Buffer === "object",
    bufferHasAlloc: typeof (g.Buffer as { alloc?: unknown } | undefined)?.alloc === "function",
  };
}

export function explainLedgerError(error: unknown, kind?: LedgerTransportKind) {
  const normalized = normalizeError(error);
  const message = normalized.message;
  if (/Web Bluetooth API globally disabled/i.test(message)) {
    return "Web Bluetooth is disabled by this browser/profile. Try Chrome or Edge, or enable Web Bluetooth in the browser flags/settings; Brave/Opera can disable it globally.";
  }
  if (/bluetooth.*not supported|web bluetooth not supported/i.test(message)) {
    return "This browser does not expose Web Bluetooth. Use Chrome or Edge; Nano S / S Plus do not support Bluetooth.";
  }
  if (/0x650f|0x6e00|0x6d00|0x6511/i.test(message)) {
    return "The Ledger is connected, but the Ethereum app isn't open. On the Ledger, open the Ethereum app until it says \"Application is ready\", then tap Connect again.";
  }
  if (/0x5515|0x6b0c|locked/i.test(message)) {
    return "The Ledger is locked. Enter your PIN, open the Ethereum app, then tap Connect again.";
  }
  if (/user gesture/i.test(message)) {
    return "The browser blocked the device pop-up because loading took too long. Tap Connect once more — it should open right away now.";
  }
  if (/user cancelled|access denied|permission/i.test(message)) {
    return kind === "ble"
      ? "Bluetooth pairing was cancelled or blocked. Keep the Ledger unlocked with Bluetooth enabled, then try again from the button."
      : "USB permission was cancelled or blocked. Keep the Ledger unlocked in the Ethereum app, then try again from the button.";
  }
  if (/constructor|Buffer|alloc/i.test(message)) {
    return `${message}. Ledger diagnostics were written to the browser console.`;
  }
  return message || "Failed to connect Ledger";
}

import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { base58 } from "@scure/base";
import { HDKey } from "@scure/bip32";
import {
  Contract,
  Transaction,
  computeAddress,
  getAddress,
  hexlify,
  parseUnits,
  toUtf8Bytes,
  type JsonRpcProvider,
  type FallbackProvider,
} from "ethers";
import type { ChainId, TokenInfo } from "./chains";
import { CHAINS } from "./chains";
import { getProvider } from "./rpc";
import { getFeeFields } from "./fees";
import { releaseNonce, reserveNonce } from "./nonce";
import { broadcastSignedTransaction } from "./broadcast";
import { assertLedgerAddress, ledgerAddressPath } from "./ledger-path";

export const LEDGER_ACCOUNT_PATH = "44'/60'/0'";
export const LEDGER_PARENT_PATH = "44'/60'";

const ERC20_TRANSFER_ABI = [
  "function transfer(address to, uint256 value) returns (bool)",
];

// ---------- utilities ----------

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

function compressPubkey(uncompressedHex: string): Uint8Array {
  const clean = uncompressedHex.startsWith("0x") ? uncompressedHex.slice(2) : uncompressedHex;
  const bytes = hexToBytes(clean);
  // Already compressed
  if (bytes.length === 33 && (bytes[0] === 0x02 || bytes[0] === 0x03)) return bytes;
  // Uncompressed: 0x04 || X(32) || Y(32)
  if (bytes.length !== 65 || bytes[0] !== 0x04) {
    throw new Error(`Unexpected pubkey format (length ${bytes.length})`);
  }
  const x = bytes.slice(1, 33);
  const yLastByte = bytes[64];
  const prefix = (yLastByte & 1) === 0 ? 0x02 : 0x03;
  const out = new Uint8Array(33);
  out[0] = prefix;
  out.set(x, 1);
  return out;
}

function hash160(data: Uint8Array): Uint8Array {
  return ripemd160(sha256(data));
}

function base58check(payload: Uint8Array): string {
  const checksum = sha256(sha256(payload)).slice(0, 4);
  const full = new Uint8Array(payload.length + 4);
  full.set(payload);
  full.set(checksum, payload.length);
  return base58.encode(full);
}

function serializeXpub(opts: {
  depth: number;
  parentFingerprint: Uint8Array;
  childNumber: number;
  chainCode: Uint8Array;
  publicKey: Uint8Array;
}): string {
  const buf = new Uint8Array(78);
  // version: 0x0488B21E (xpub)
  buf[0] = 0x04; buf[1] = 0x88; buf[2] = 0xb2; buf[3] = 0x1e;
  buf[4] = opts.depth;
  buf.set(opts.parentFingerprint, 5);
  buf[9] = (opts.childNumber >>> 24) & 0xff;
  buf[10] = (opts.childNumber >>> 16) & 0xff;
  buf[11] = (opts.childNumber >>> 8) & 0xff;
  buf[12] = opts.childNumber & 0xff;
  buf.set(opts.chainCode, 13);
  buf.set(opts.publicKey, 45);
  return base58check(buf);
}

/** Decode the hardened child number baked into an xpub and return the
 *  Ledger Live account index (e.g. 0x80000004 -> 4). */
export function getLedgerAccountIndexFromXpub(xpub: string): number {
  const bytes = base58.decode(xpub);
  // 4 version + 1 depth + 4 fingerprint + 4 child number + 32 chain code + 33 key
  if (bytes.length !== 82) throw new Error("Invalid xpub length");
  const childNumber =
    (bytes[9] << 24) | (bytes[10] << 16) | (bytes[11] << 8) | bytes[12];
  // Remove hardened bit
  return (childNumber >>> 0) - 0x80000000;
}

// ---------- connection ----------

export type LedgerConnection = {
  transport: Transport;
  eth: EthType;
};

export async function isLedgerSupported(): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  return (await isHidSupported()) || (await isBleSupported());
}

export async function isHidSupported(): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  // Just check for the API. The transport's own isSupported() can return
  // false in some browsers even when WebHID actually works — we'll surface
  // any real errors at connect time instead of greying out the button.
  return "hid" in navigator;
}

export async function isBleSupported(): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  return "bluetooth" in navigator;
}

let openConnection: LedgerConnection | null = null;

/** Load Ledger code ahead of the click, so the browser's device picker still
 * counts as a direct response to the user's tap (slow loading breaks that). */
export async function preloadLedger(): Promise<void> {
  try {
    await loadLedger();
    if (await isHidSupported()) await loadHidTransport();
    if (await isBleSupported()) await loadBleTransport();
  } catch (e) {
    emitLedgerDiagnostic("error", `Ledger preload failed: ${getDiagnosticErrorLabel(e)}`);
  }
}
const transportPreference = createLedgerTransportPreference();

export async function connectLedger(requestedKind?: LedgerTransportKind): Promise<LedgerConnection> {
  const kind = transportPreference.select(requestedKind);
  emitLedgerDiagnostic("info", `Starting Ledger ${kind.toUpperCase()} connection`, getRuntimeDiagnostics());
  if (openConnection) {
    try {
      await openConnection.eth.getAppConfiguration();
      emitLedgerDiagnostic("info", "Reusing existing Ledger connection");
      return openConnection;
    } catch {
      try { await openConnection.transport.close(); } catch { /* noop */ }
      openConnection = null;
      emitLedgerDiagnostic("info", "Closed stale Ledger connection");
    }
  }
  try {
    const { Eth } = await loadLedger();
    const factory = kind === "ble" ? await loadBleTransport() : await loadHidTransport();
    emitLedgerDiagnostic("info", `Requesting Ledger ${kind.toUpperCase()} device permission`);
    let transport: Transport;
    try {
      transport = kind === "hid" && typeof factory.request === "function" ? await factory.request() : await factory.create();
    } catch (e) {
      if (/reading 'open'|No device selected|NotFoundError/i.test(String((e as Error)?.message ?? e))) {
        throw new Error("No Ledger was picked in the browser pop-up. Plug in and unlock the Ledger, open the Ethereum app, tap Connect again and choose it from the list.");
      }
      throw e;
    }
    emitLedgerDiagnostic("info", "Ledger transport opened");
    const eth = new Eth(transport);
    openConnection = { transport, eth };
    transportPreference.connected(kind);
    emitLedgerDiagnostic("info", "Ledger Ethereum app client created");
    return openConnection;
  } catch (error) {
    emitLedgerDiagnostic("error", `Ledger ${kind.toUpperCase()} connection failed: ${getDiagnosticErrorLabel(error)}`, {
      error: normalizeError(error),
      runtime: getRuntimeDiagnostics(),
    });
    throw error;
  }
}

export async function disconnectLedger() {
  if (openConnection) {
    try { await openConnection.transport.close(); } catch { /* noop */ }
    openConnection = null;
  }
}

// ---------- xpub & addresses ----------

export async function getLedgerAccountXpub(eth: EthType): Promise<string> {
  return getLedgerAccountXpubAtIndex(eth, 0);
}

export async function getLedgerAccountXpubAtIndex(eth: EthType, accountIndex: number): Promise<string> {
  emitLedgerDiagnostic("info", "Reading Ledger parent public key");
  // Parent (m/44'/60') for fingerprint
  const parent = await eth.getAddress(LEDGER_PARENT_PATH, false, true);
  const parentPub = compressPubkey(parent.publicKey);
  const parentFingerprint = hash160(parentPub).slice(0, 4);

  // Account (m/44'/60'/accountIndex')
  const accountPath = `44'/60'/${accountIndex}'`;
  emitLedgerDiagnostic("info", `Reading Ledger account public key and chain code for account ${accountIndex}`);
  const account = await eth.getAddress(accountPath, false, true);
  if (!account.chainCode) throw new Error("Ledger did not return chain code");
  const accountPub = compressPubkey(account.publicKey);
  const chainCode = hexToBytes(account.chainCode);

  return serializeXpub({
    depth: 3,
    parentFingerprint,
    childNumber: 0x80000000 + accountIndex, // hardened account index
    chainCode,
    publicKey: accountPub,
  });
}

/** Derive nth receiving address from the account xpub (no device needed). */
export function deriveAddressFromXpub(xpub: string, index: number, accountIndex = 0) {
  const node = HDKey.fromExtendedKey(xpub).deriveChild(0).deriveChild(index);
  if (!node.publicKey) throw new Error("no pubkey");
  // computeAddress accepts compressed pubkey hex
  const addr = computeAddress("0x" + Array.from(node.publicKey).map(b => b.toString(16).padStart(2, "0")).join(""));
  return { address: getAddress(addr), path: `m/44'/60'/${accountIndex}'/0/${index}`, index };
}

export function deriveAddressesFromXpub(xpub: string, count: number, offset = 0, accountIndex = 0) {
  const out: { address: string; path: string; index: number }[] = [];
  for (let i = 0; i < count; i++) out.push(deriveAddressFromXpub(xpub, offset + i, accountIndex));
  return out;
}

export type LedgerAddressMatch = {
  address: string;
  path: string;
  accountIndex: number;
  addressIndex: number;
  xpub: string;
};

/** Scan Ledger Live-style paths to locate a target address.
 *  Ledger Live uses m/44'/60'/account'/0/address for Ethereum accounts.
 *  This app normally only loads account 0, so addresses created in
 *  Ledger Live under account 1, 2, etc. won't appear until you find them.
 */
export async function findLedgerAddress(
  eth: EthType,
  targetAddress: string,
  opts: { maxAccounts?: number; maxAddresses?: number } = {},
): Promise<LedgerAddressMatch | null> {
  const target = getAddress(targetAddress.trim());
  const maxAccounts = opts.maxAccounts ?? 5;
  const maxAddresses = opts.maxAddresses ?? 10;

  for (let accountIndex = 0; accountIndex < maxAccounts; accountIndex++) {
    const xpub = await getLedgerAccountXpubAtIndex(eth, accountIndex);
    for (let addressIndex = 0; addressIndex < maxAddresses; addressIndex++) {
      const derived = deriveAddressFromXpub(xpub, addressIndex, accountIndex);
      if (derived.address === target) {
        return {
          address: derived.address,
          path: derived.path,
          accountIndex,
          addressIndex,
          xpub,
        };
      }
    }
  }
  return null;
}

// ---------- signing ----------

async function buildTx(opts: {
  provider: JsonRpcProvider | FallbackProvider;
  chainKey: ChainId;
  chainId: number;
  from: string;
  to: string;
  value: bigint;
  data: string;
}): Promise<Transaction> {
  const nonce = await reserveNonce(opts.provider, opts.chainId, opts.from);
  try {
    const [fee, gasLimit] = await Promise.all([
      getFeeFields(opts.chainKey, opts.provider),
      opts.provider.estimateGas({ from: opts.from, to: opts.to, value: opts.value, data: opts.data }),
    ]);

    const tx = Transaction.from({
      to: opts.to,
      value: opts.value,
      data: opts.data,
      chainId: opts.chainId,
      nonce,
      gasLimit,
      ...fee,
    });
    return tx;
  } catch (error) {
    // The transaction was never signed, so the reservation is free again.
    releaseNonce(opts.chainId, opts.from, nonce);
    throw error;
  }
}


export async function ledgerSendNative(opts: {
  eth: EthType;
  index: number;
  accountIndex: number;
  from: string;
  chainId: ChainId;
  to: string;
  amount: string;
}) {
  const chain = CHAINS[opts.chainId];
  const provider = getProvider(opts.chainId);
  const path = ledgerAddressPath(opts.accountIndex, opts.index);
  const { address: from } = await opts.eth.getAddress(path, false, false);
  assertLedgerAddress(from, opts.from);
  const tx = await buildTx({
    provider,
    chainKey: opts.chainId,
    chainId: chain.chainId,
    from,
    to: opts.to,
    value: parseUnits(opts.amount, 18),
    data: "0x",
  });
  return signAndBroadcast(opts.eth, path, tx, provider, from);
}



/** Sign and broadcast an arbitrary contract call from a derived Ledger address. */
export async function ledgerSendRaw(opts: {
  eth: EthType;
  index: number;
  accountIndex: number;
  from: string;
  chainId: ChainId;
  to: string;
  value: bigint;
  data: string;
}) {
  const chain = CHAINS[opts.chainId];
  const provider = getProvider(opts.chainId);
  const path = ledgerAddressPath(opts.accountIndex, opts.index);
  const { address: from } = await opts.eth.getAddress(path, false, false);
  assertLedgerAddress(from, opts.from);
  const tx = await buildTx({
    provider,
    chainKey: opts.chainId,
    chainId: chain.chainId,
    from,
    to: opts.to,
    value: opts.value,
    data: opts.data,
  });
  return signAndBroadcast(opts.eth, path, tx, provider, from);
}


export async function ledgerSendToken(opts: {
  eth: EthType;
  index: number;
  accountIndex: number;
  from: string;
  chainId: ChainId;
  token: TokenInfo;
  to: string;
  amount: string;
}) {
  const chain = CHAINS[opts.chainId];
  const provider = getProvider(opts.chainId);
  const path = ledgerAddressPath(opts.accountIndex, opts.index);
  const { address: from } = await opts.eth.getAddress(path, false, false);
  assertLedgerAddress(from, opts.from);
  const iface = new Contract(opts.token.address, ERC20_TRANSFER_ABI).interface;
  const data = iface.encodeFunctionData("transfer", [
    opts.to,
    parseUnits(opts.amount, opts.token.decimals),
  ]);
  const tx = await buildTx({
    provider,
    chainKey: opts.chainId,
    chainId: chain.chainId,
    from,
    to: opts.token.address,
    value: 0n,
    data,
  });
  return signAndBroadcast(opts.eth, path, tx, provider, from);
}

export async function signAndBroadcast(
  eth: EthType,
  path: string,
  tx: Transaction,
  provider: JsonRpcProvider | FallbackProvider,
  from: string,
) {
  const unsignedHex = tx.unsignedSerialized.slice(2); // strip 0x for Ledger
  let resolution = null;
  try {
    const { ledgerService } = await loadLedger();
    // Pass a real ResolutionConfig so the device can clear-sign (show token
    // symbols, amounts, recipient) instead of falling back to blind signing.
    resolution = await ledgerService.resolveTransaction(
      unsignedHex,
      {},
      { erc20: true, externalPlugins: true, nft: true },
    );
  } catch {
    // Ignore — device will require blind signing
  }
  let sig: Awaited<ReturnType<EthType["signTransaction"]>>;
  try {
    sig = await eth.signTransaction(path, unsignedHex, resolution);
  } catch (error) {
    // Declined on the device, cable pulled or wrong app: nothing was signed,
    // so the reserved nonce goes back for the next send.
    releaseNonce(Number(tx.chainId ?? 0), from, tx.nonce ?? 0);
    throw error;
  }
  const vNum = parseInt(sig.v, 16);
  const isLegacy = tx.type === null || tx.type === 0;
  if (isLegacy) {
    // EIP-155 legacy: v = chainId*2 + 35 + recoveryId. Derive yParity from chainId.
    const chainId = Number(tx.chainId ?? 0n);
    const recoveryId = chainId > 0 ? vNum - 35 - chainId * 2 : vNum - 27;
    const yParity = (recoveryId & 1) as 0 | 1;
    tx.signature = {
      r: "0x" + sig.r,
      s: "0x" + sig.s,
      v: 27 + yParity,
      yParity,
      networkV: BigInt(vNum),
    } as never;
  } else {
    // EIP-1559 / EIP-2930: v is 0/1 (yParity)
    tx.signature = {
      r: "0x" + sig.r,
      s: "0x" + sig.s,
      v: vNum,
      yParity: (vNum & 1) as 0 | 1,
      networkV: null,
    } as never;
  }
  const raw = tx.serialized;
  // Ensure raw is hex-encoded (some ethers versions return non-prefixed)
  const broadcastTx = raw.startsWith("0x") ? raw : hexlify(raw);
  try {
    return await broadcastSignedTransaction(provider, broadcastTx);
  } catch (error) {
    // Nothing is on-chain, so the reserved nonce can be reused by the next send.
    releaseNonce(Number(tx.chainId ?? 0), from, tx.nonce ?? 0);
    throw error;
  }
}

/** Sign a personal (EIP-191) message with a derived Ledger address. */
export async function ledgerSignMessage(opts: { eth: EthType; index: number; accountIndex: number; from: string; message: string }) {
  const path = ledgerAddressPath(opts.accountIndex, opts.index);
  const { address } = await opts.eth.getAddress(path, false, false);
  assertLedgerAddress(address, opts.from);
  const hex = hexlify(toUtf8Bytes(opts.message)).slice(2);
  const sig = await opts.eth.signPersonalMessage(path, hex);
  const v = typeof sig.v === "number" ? sig.v : parseInt(String(sig.v), 16);
  return `0x${sig.r}${sig.s}${v.toString(16).padStart(2, "0")}`;
}

/** Sign an EIP-712 typed data payload with a derived Ledger address. */
export async function ledgerSignTypedData(opts: { eth: EthType; index: number; accountIndex: number; from: string; json: string }) {
  const path = ledgerAddressPath(opts.accountIndex, opts.index);
  const { address } = await opts.eth.getAddress(path, false, false);
  assertLedgerAddress(address, opts.from);
  const parsed = JSON.parse(opts.json);
  const sig = await opts.eth.signEIP712Message(path, parsed);
  const v = typeof sig.v === "number" ? sig.v : parseInt(String(sig.v), 16);
  return `0x${sig.r}${sig.s}${v.toString(16).padStart(2, "0")}`;
}
