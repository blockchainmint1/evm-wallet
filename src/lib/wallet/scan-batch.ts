import { Contract, Interface } from "ethers";
import { z } from "zod";
import { getProvider } from "./rpc";
import {
  MULTICALL3_ABI,
  MULTICALL3_ADDRESS,
  getStables,
  type ScanRow,
} from "./scan";

const ERC20_IFACE = new Interface([
  "function balanceOf(address) view returns (uint256)",
]);

const InputSchema = z.object({
  chainId: z.enum(["ethereum", "bsc", "base", "polygon"]),
  addresses: z
    .array(z.string().regex(/^0x[a-fA-F0-9]{40}$/))
    .min(1)
    .max(250),
});

export const ScanBatchInputSchema = InputSchema;

export async function scanBatch(input: unknown): Promise<ScanRow[]> {
    const data = InputSchema.parse(input);
    const provider = getProvider(data.chainId);
    const multicall = new Contract(MULTICALL3_ADDRESS, MULTICALL3_ABI, provider);
    const stables = getStables(data.chainId);

    // For each address: 1 native getEthBalance + N stable balanceOf calls.
    const callsPerAddr = 1 + stables.length;
    const calls: { target: string; callData: string }[] = [];
    for (const addr of data.addresses) {
      calls.push({
        target: MULTICALL3_ADDRESS,
        callData: multicall.interface.encodeFunctionData("getEthBalance", [addr]),
      });
      for (const t of stables) {
        calls.push({
          target: t.address,
          callData: ERC20_IFACE.encodeFunctionData("balanceOf", [addr]),
        });
      }
    }

    const results: Array<{ success: boolean; returnData: string }> =
      await multicall.tryAggregate.staticCall(false, calls);

    const rows: ScanRow[] = [];
    for (let i = 0; i < data.addresses.length; i++) {
      const base = i * callsPerAddr;
      const nativeRes = results[base];
      let native = "0";
      if (nativeRes?.success && nativeRes.returnData && nativeRes.returnData !== "0x") {
        try {
          native = BigInt(nativeRes.returnData).toString();
        } catch {
          native = "0";
        }
      }
      const tokens: Record<string, string> = {};
      for (let j = 0; j < stables.length; j++) {
        const r = results[base + 1 + j];
        let v = "0";
        if (r?.success && r.returnData && r.returnData !== "0x") {
          try {
            v = BigInt(r.returnData).toString();
          } catch {
            v = "0";
          }
        }
        tokens[stables[j].symbol] = v;
      }
      rows.push({ address: data.addresses[i], native, tokens });
    }
    return rows;
}
