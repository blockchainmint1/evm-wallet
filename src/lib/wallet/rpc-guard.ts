import { z } from "zod";

// Large enough for the existing 200-address multicall scanner, still bounded.
export const MAX_RPC_BYTES = 512 * 1024;
const hex = z.string().regex(/^0x(?:[a-fA-F0-9]{2})*$/).max(MAX_RPC_BYTES);
const quantity = z.string().regex(/^0x[a-fA-F0-9]+$/).max(66);
const address = z.string().regex(/^0x[a-fA-F0-9]{40}$/);
const block = z.union([quantity, z.enum(["latest", "pending", "earliest", "safe", "finalized"])]);
const call = z.object({
  from: address.optional(), to: address, data: hex.optional(), input: hex.optional(),
  value: quantity.optional(), gas: quantity.optional(), gasPrice: quantity.optional(),
  maxFeePerGas: quantity.optional(), maxPriorityFeePerGas: quantity.optional(),
  nonce: quantity.optional(), type: quantity.optional(), chainId: quantity.optional(),
}).strict();
const params: Record<string, z.ZodTypeAny> = {
  eth_chainId: z.tuple([]), eth_blockNumber: z.tuple([]), eth_gasPrice: z.tuple([]),
  eth_maxPriorityFeePerGas: z.tuple([]),
  eth_getBalance: z.tuple([address, block]),
  eth_getTransactionCount: z.tuple([address, block]),
  eth_getCode: z.tuple([address, block]),
  eth_call: z.tuple([call, block]),
  eth_estimateGas: z.union([z.tuple([call]), z.tuple([call, block])]),
  // true is needed: while waiting for a confirmation the wallet library looks through full blocks
  // when the node reports the payment number used but has not indexed the payment yet.
  eth_getBlockByNumber: z.tuple([block, z.boolean()]),
  eth_getTransactionByHash: z.tuple([z.string().regex(/^0x[a-fA-F0-9]{64}$/)]),
  eth_getTransactionReceipt: z.tuple([z.string().regex(/^0x[a-fA-F0-9]{64}$/)]),
  eth_sendRawTransaction: z.tuple([hex.min(4)]),
  eth_feeHistory: z.tuple([quantity, block, z.array(z.number().min(0).max(100)).max(100)]),
};
const envelope = z.object({
  jsonrpc: z.literal("2.0"), id: z.union([z.string().max(100), z.number().finite()]),
  method: z.string(), params: z.array(z.unknown()).max(3),
}).strict();

export function validateRpcPayload(raw: unknown) {
  const batch = Array.isArray(raw) ? raw : [raw];
  if (!batch.length || batch.length > 4) throw new Error("Unsupported RPC batch size");
  const validated = batch.map((item) => {
    const request = envelope.parse(item);
    const schema = Object.hasOwn(params, request.method) ? params[request.method] : undefined;
    if (!schema) throw new Error("Unsupported RPC method");
    return { ...request, params: schema.parse(request.params) };
  });
  return Array.isArray(raw) ? validated : validated[0];
}

export class RpcRequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function readWalletRpcRequest(request: Request): Promise<string> {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== new URL(request.url).origin) || (site && site !== "same-origin" && site !== "none")) {
    throw new RpcRequestError("Cross-site RPC requests are not permitted", 403);
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new RpcRequestError("JSON content type required", 415);
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_RPC_BYTES) throw new RpcRequestError("RPC request too large", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new RpcRequestError("Missing RPC body", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RPC_BYTES) {
        await reader.cancel();
        throw new RpcRequestError("RPC request too large", 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
    return JSON.stringify(validateRpcPayload(parsed));
  } catch {
    // Server-side record of what was refused; the client still gets the masked message.
    console.warn(`[rpc-guard] refused: ${refusedMethodNames(parsed)}`);
    throw new RpcRequestError("Invalid or unsupported wallet RPC request", 400);
  }
}

/** Method names only, never parameters: params can hold addresses, calldata or signed payments. */
export function refusedMethodNames(raw: unknown): string {
  if (raw === undefined) return "(unreadable body)";
  const items = Array.isArray(raw) ? raw : [raw];
  if (!items.length) return "(empty batch)";
  const names = items.slice(0, 5).map((item) => {
    const method = item && typeof item === "object" ? (item as { method?: unknown }).method : undefined;
    // The name is caller-supplied, so only a plain short identifier is ever written to the log.
    return typeof method === "string" && /^[A-Za-z0-9_]{1,40}$/.test(method) ? method : "(malformed)";
  });
  return names.join(",") + (items.length > 5 ? `,+${items.length - 5} more` : "");
}

export async function relayWalletRpc(request: Request, upstream: () => { url: string; headers: Record<string, string> }) {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  try {
    const body = await readWalletRpcRequest(request);
    const target = upstream();
    const response = await fetch(target.url, { method: "POST", headers: target.headers, body, signal: AbortSignal.timeout(30000), redirect: "manual" });
    // "manual" (not "error", which the hosting runtime rejects): any redirect is !ok and refused below.
    if (!response.ok) return Response.json({ error: "RPC provider unavailable" }, { status: 502, headers });
    // Do not forward provider error strings that could contain credential URLs.
    const payload = await response.json();
    const sanitize = (item: unknown) => {
      if (!item || typeof item !== "object") throw new Error("Invalid upstream response");
      const record = item as Record<string, unknown>;
      if (record.error) {
        const code = (record.error as { code?: unknown }).code;
        const data = (record.error as { data?: unknown }).data;
        return { jsonrpc: "2.0", id: record.id, error: { code: typeof code === "number" ? code : -32000, message: "RPC request rejected by provider", ...(typeof data === "string" && /^0x[\da-fA-F]*$/.test(data) ? { data } : {}) } };
      }
      return { jsonrpc: "2.0", id: record.id, result: record.result };
    };
    return Response.json(Array.isArray(payload) ? payload.map(sanitize) : sanitize(payload), { headers });
  } catch (error) {
    return Response.json({ error: error instanceof RpcRequestError ? error.message : "RPC provider unavailable" }, { status: error instanceof RpcRequestError ? error.status : 502, headers });
  }
}