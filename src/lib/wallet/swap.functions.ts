/**
 * In-app swap quotes via LI.FI's public aggregator API.
 *
 * We hit LI.FI server-side so we can add an integrator key / rate-limit
 * later without shipping a new client. Same-chain swaps only (from/to on
 * the same EVM chain).
 *
 * Docs: https://docs.li.fi/li.fi-api
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { quoteSchema, validateQuote, type SafeQuote } from "./quote-safety";

/** Sentinel address LI.FI uses for the native token on any EVM chain. */
export const NATIVE_TOKEN_ADDRESS =
  "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE" as const;

const CHAIN_IDS: Record<string, number> = { ethereum: 1, base: 8453, bsc: 56, polygon: 137 };

const quoteInput = z.object({
  chain: z.enum(["ethereum", "base", "bsc", "polygon"]),
  fromToken: z.string().min(1),
  toToken: z.string().min(1),
  fromAmount: z.string().regex(/^\d+$/, "fromAmount must be raw integer units"),
  fromAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  fromDecimals: z.number().int().min(0).max(36),
  toDecimals: z.number().int().min(0).max(36),
  slippage: z.number().min(0).max(0.5).optional(),
});

export type SwapQuote = SafeQuote;

export const getSwapQuote = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => quoteInput.parse(raw))
  .handler(async ({ data }): Promise<SwapQuote> => {
    const chainId = CHAIN_IDS[data.chain];
    const params = new URLSearchParams({
      fromChain: String(chainId),
      toChain: String(chainId),
      fromToken: data.fromToken,
      toToken: data.toToken,
      fromAmount: data.fromAmount,
      fromAddress: data.fromAddress,
      slippage: String(data.slippage ?? 0.005),
      order: "RECOMMENDED",
    });
    const integrator = process.env.LIFI_INTEGRATOR;
    if (integrator) params.set("integrator", integrator);

    const url = `https://li.quest/v1/quote?${params}`;
    const headers: Record<string, string> = { accept: "application/json" };
    const apiKey = process.env.LIFI_API_KEY;
    if (apiKey) headers["x-lifi-api-key"] = apiKey;

    const res = await fetch(url, { headers });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      let msg = `Quote unavailable (${res.status})`;
      try {
        const j = JSON.parse(text) as { message?: string };
        if (j.message) msg = j.message;
      } catch {
        /* ignore */
      }
      throw new Error(msg);
    }
    return validateQuote(quoteSchema.parse(await res.json()), { ...data, fromChainId: chainId, toChainId: chainId, toAddress: data.fromAddress });
  });

/* ------------------------------------------------------------------ */
/* Cross-chain bridging (LI.FI)                                        */
/* ------------------------------------------------------------------ */

const bridgeInput = z.object({
  fromChain: z.enum(["ethereum", "base", "bsc", "polygon"]),
  toChain: z.enum(["ethereum", "base", "bsc", "polygon"]),
  fromToken: z.string().min(1),
  toToken: z.string().min(1),
  fromAmount: z.string().regex(/^\d+$/, "fromAmount must be raw integer units"),
  fromAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  toAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  fromDecimals: z.number().int().min(0).max(36),
  toDecimals: z.number().int().min(0).max(36),
  slippage: z.number().min(0).max(0.5).optional(),
});

export type BridgeQuote = SwapQuote & {
  estimate: SwapQuote["estimate"] & { executionDuration: number };
};

export const getBridgeQuote = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => bridgeInput.parse(raw))
  .handler(async ({ data }): Promise<BridgeQuote> => {
    const params = new URLSearchParams({
      fromChain: String(CHAIN_IDS[data.fromChain]),
      toChain: String(CHAIN_IDS[data.toChain]),
      fromToken: data.fromToken,
      toToken: data.toToken,
      fromAmount: data.fromAmount,
      fromAddress: data.fromAddress,
      toAddress: data.toAddress,
      slippage: String(data.slippage ?? 0.005),
      order: "RECOMMENDED",
      allowDestinationCall: "false",
      "allowBridges[]": "polymer",
    });
    params.append("allowBridges[]", "across");
    const integrator = process.env.LIFI_INTEGRATOR;
    if (integrator) params.set("integrator", integrator);
    const headers: Record<string, string> = { accept: "application/json" };
    const apiKey = process.env.LIFI_API_KEY;
    if (apiKey) headers["x-lifi-api-key"] = apiKey;

    const res = await fetch(`https://li.quest/v1/quote?${params}`, { headers });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      let msg = `Bridge route unavailable (${res.status})`;
      try {
        const j = JSON.parse(text) as { message?: string };
        if (j.message) msg = j.message;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    return validateQuote(quoteSchema.parse(await res.json()), { ...data, fromChainId: CHAIN_IDS[data.fromChain], toChainId: CHAIN_IDS[data.toChain] });
  });

const statusInput = z.object({
  txHash: z.string().min(4),
  fromChain: z.enum(["ethereum", "base", "bsc", "polygon"]),
  toChain: z.enum(["ethereum", "base", "bsc", "polygon"]),
  bridge: z.string().optional(),
});

export type BridgeStatus = {
  status: "NOT_FOUND" | "INVALID" | "PENDING" | "DONE" | "FAILED";
  substatus?: string;
  substatusMessage?: string;
  receiving?: { txHash?: string; txLink?: string; amount?: string };
  sending?: { txHash?: string; txLink?: string };
};

export const getBridgeStatus = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => statusInput.parse(raw))
  .handler(async ({ data }): Promise<BridgeStatus> => {
    const params = new URLSearchParams({
      txHash: data.txHash,
      fromChain: String(CHAIN_IDS[data.fromChain]),
      toChain: String(CHAIN_IDS[data.toChain]),
    });
    if (data.bridge) params.set("bridge", data.bridge);
    const headers: Record<string, string> = { accept: "application/json" };
    const apiKey = process.env.LIFI_API_KEY;
    if (apiKey) headers["x-lifi-api-key"] = apiKey;
    const res = await fetch(`https://li.quest/v1/status?${params}`, { headers });
    if (!res.ok) return { status: "PENDING" };
    return (await res.json()) as BridgeStatus;
  });
