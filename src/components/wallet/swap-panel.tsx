import { useState } from "react";
import type { ChainId } from "@/lib/wallet/chains";
import { isThorChain } from "@/lib/wallet/thorchain";
import { ThorPanel } from "./thor-panel";
import { LifiSwapPanel } from "./lifi-swap-panel";
import { RouteProviderPicker, type RouteProvider } from "./route-provider-picker";

const LIFI_CHAINS: ChainId[] = ["ethereum", "base", "bsc", "polygon"];

export function SwapPanel(props: Omit<Parameters<typeof ThorPanel>[0], "mode">) {
  const [provider, setProvider] = useState<RouteProvider>("lifi");
  const lifiAvailable = LIFI_CHAINS.includes(props.chainId);
  const thorAvailable = isThorChain(props.chainId);
  const active: RouteProvider = provider === "thorchain" && thorAvailable ? "thorchain" : "lifi";
  return (
    <div>
      <RouteProviderPicker mode="swap" value={active} onChange={setProvider} lifiAvailable={lifiAvailable} thorAvailable={thorAvailable} />
      {active === "lifi" ? <LifiSwapPanel {...props} /> : <ThorPanel mode="swap" {...props} />}
    </div>
  );
}
