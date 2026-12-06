import { useState } from "react";
import type { ChainId } from "@/lib/wallet/chains";
import { isThorChain } from "@/lib/wallet/thorchain";
import { ThorPanel } from "./thor-panel";
import { LifiBridgePanel } from "./lifi-bridge-panel";
import { RouteProviderPicker, type RouteProvider } from "./route-provider-picker";

const LIFI_CHAINS: ChainId[] = ["ethereum", "base", "bsc", "polygon"];

export function BridgePanel(props: Omit<Parameters<typeof ThorPanel>[0], "mode">) {
  const [provider, setProvider] = useState<RouteProvider>("lifi");
  const lifiAvailable = LIFI_CHAINS.includes(props.chainId);
  const thorAvailable = isThorChain(props.chainId);
  const active: RouteProvider = provider === "thorchain" && thorAvailable ? "thorchain" : "lifi";
  return (
    <div>
      <RouteProviderPicker mode="bridge" value={active} onChange={setProvider} lifiAvailable={lifiAvailable} thorAvailable={thorAvailable} />
      {active === "lifi" ? <LifiBridgePanel {...props} /> : <ThorPanel mode="bridge" {...props} />}
    </div>
  );
}
