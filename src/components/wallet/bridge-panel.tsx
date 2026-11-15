import { ThorPanel } from "./thor-panel";
export const BridgePanel = (props: Omit<Parameters<typeof ThorPanel>[0], "mode">) => <ThorPanel mode="bridge" {...props} />;
