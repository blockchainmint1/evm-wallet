import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { THOR_ASSET_IDS, type ThorAssetId } from "./thorchain";
import { fetchThorQuote, fetchThorStatus } from "./thorchain.server";

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const quoteInput = z.object({
  from: z.enum(THOR_ASSET_IDS as [ThorAssetId, ...ThorAssetId[]]),
  to: z.enum(THOR_ASSET_IDS as [ThorAssetId, ...ThorAssetId[]]),
  rawIn: z.string().regex(/^[1-9]\d{0,77}$/),
  sender: addr,
  destination: addr,
  toleranceBps: z.number().int().min(50).max(500).default(100),
});

export const getThorQuote = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => quoteInput.parse(raw))
  .handler(async ({ data }) => fetchThorQuote(data));

export const getThorStatus = createServerFn({ method: "POST" })
  .inputValidator((raw: unknown) => z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) }).parse(raw))
  .handler(async ({ data }) => fetchThorStatus(data.txHash));
