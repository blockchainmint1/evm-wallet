import { ThorPanel } from "./thor-panel";
export const SwapPanel = (props: Omit<Parameters<typeof ThorPanel>[0], "mode">) => <ThorPanel mode="swap" {...props} />;
