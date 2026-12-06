/**
 * LI.FI swap and bridge quotes. Requests stay server-side so the optional
 * integrator credentials never enter the browser bundle.
 *
 * Docs: https://docs.li.fi/li.fi-api
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { quoteSchema, validateQuote, type SafeQuote } from "./quote-safety";

/** Sentinel address LI.FI uses for the native token on any EVM chain. */
export const NATIVE_TOKEN_ADDRESS = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE" as const;

const CHAIN_IDS = { ethereum: 1, base: 8453, bsc: 56, polygon: 137 } as const;
const chain = z.enum(["ethereum", "base", "bsc", "polygon"]);
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const rawAmount = z.string().regex(/^[1-9]\d{0,77}$/, "Amount must be raw positive integer units");

const quoteFields = {
  fromToken: address,
  toToken: address,
  fromAmount: rawAmount,
  fromAddress: address,
  fromDecimals: z.number().int().min(0).max(36),
  toDecimals: z.number().int().min(0).max(36),
  slippage: z.number().min(0).max(0.5).optional(),
};
const quoteInput = z.object({ chain, ...quoteFields });
const bridgeInput = z.object({
  fromChain: chain,
  toChain: chain,
  toAddress: address,
  ...quoteFields,
}).refine((data) => data.fromChain !== data.toChain, { message: "Choose two different networks" });

function lifiHeaders(apiKey?: string) {
  const headers: Record<string, string> = { accept: "application/json" };
  if (apiKey) headers["x-lifi-api-key"] = apiKey;
  return headers;
}

async function lifiFetch(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  if (res.status >= 300 && res.status < 400) throw new Error("LI.FI redirected the quote request. Nothing was signed.");
  return res;
}

async function quoteError(res: Response, fallback: string) {
  const text = await res.text().catch(() => "");
  let message = `${fallback} (${res.status})`;
  try {
    const body = JSON.parse(text) as { message?: string };
    if (body.message) message = body.message;
  } catch { /* use the bounded status message */ }
  return new Error(message.slice(0, 300));
}

export type SwapQuote = SafeQuote;

export const getSwapQuote = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => quoteInput.parse(raw))
  .handler(async ({ data }): Promise<SwapQuote> => {
    const chainId = CHAIN_IDS[data.chain];
    const headers = lifiHeaders(process.env["LIFI_API_KEY"]);
    const integrator = process.env["LIFI_INTEGRATOR"];
    const params = new URLSearchParams({
      fromChain: String(chainId), toChain: String(chainId),
      fromToken: data.fromToken, toToken: data.toToken,
      fromAmount: data.fromAmount, fromAddress: data.fromAddress,
      slippage: String(data.slippage ?? 0.005), order: "RECOMMENDED",
    });
    if (integrator) params.set("integrator", integrator);
    const res = await lifiFetch(`https://li.quest/v1/quote?${params}`, headers);
    if (!res.ok) throw await quoteError(res, "Quote unavailable");
    return validateQuote(quoteSchema.parse(await res.json()), {
      ...data, fromChainId: chainId, toChainId: chainId, toAddress: data.fromAddress,
    });
  });

export type BridgeQuote = SwapQuote & {
  estimate: SwapQuote["estimate"] & { executionDuration: number };
};

export const getBridgeQuote = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => bridgeInput.parse(raw))
  .handler(async ({ data }): Promise<BridgeQuote> => {
    const headers = lifiHeaders(process.env["LIFI_API_KEY"]);
    const integrator = process.env["LIFI_INTEGRATOR"];
    const params = new URLSearchParams({
      fromChain: String(CHAIN_IDS[data.fromChain]), toChain: String(CHAIN_IDS[data.toChain]),
      fromToken: data.fromToken, toToken: data.toToken,
      fromAmount: data.fromAmount, fromAddress: data.fromAddress, toAddress: data.toAddress,
      slippage: String(data.slippage ?? 0.005), order: "RECOMMENDED",
      allowDestinationCall: "false", "allowBridges[]": "polymer",
    });
    params.append("allowBridges[]", "across");
    if (integrator) params.set("integrator", integrator);
    const res = await lifiFetch(`https://li.quest/v1/quote?${params}`, headers);
    if (!res.ok) throw await quoteError(res, "Bridge route unavailable");
    return validateQuote(quoteSchema.parse(await res.json()), {
      ...data, fromChainId: CHAIN_IDS[data.fromChain], toChainId: CHAIN_IDS[data.toChain],
    });
  });

const statusInput = z.object({
  txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  fromChain: chain,
  toChain: chain,
  bridge: z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/).optional(),
});
const bridgeStatusSchema = z.object({
  status: z.enum(["NOT_FOUND", "INVALID", "PENDING", "DONE", "FAILED"]),
  substatus: z.string().max(100).optional(),
  substatusMessage: z.string().max(1000).optional(),
  receiving: z.object({
    txHash: z.string().max(100).optional(), txLink: z.string().max(2000).optional(), amount: rawAmount.optional(),
  }).optional(),
  sending: z.object({ txHash: z.string().max(100).optional(), txLink: z.string().max(2000).optional() }).optional(),
});
export type BridgeStatus = z.infer<typeof bridgeStatusSchema>;

export const getBridgeStatus = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => statusInput.parse(raw))
  .handler(async ({ data }): Promise<BridgeStatus> => {
    const headers = lifiHeaders(process.env["LIFI_API_KEY"]);
    const params = new URLSearchParams({
      txHash: data.txHash,
      fromChain: String(CHAIN_IDS[data.fromChain]), toChain: String(CHAIN_IDS[data.toChain]),
    });
    if (data.bridge) params.set("bridge", data.bridge);
    const res = await lifiFetch(`https://li.quest/v1/status?${params}`, headers);
    if (!res.ok) return { status: "PENDING" };
    return bridgeStatusSchema.parse(await res.json());
  });
