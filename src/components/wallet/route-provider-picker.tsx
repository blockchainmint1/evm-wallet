import { Button } from "@/components/ui/button";

export type RouteProvider = "lifi" | "thorchain";

export function RouteProviderPicker({
  mode,
  value,
  onChange,
  lifiAvailable,
  thorAvailable,
}: {
  mode: "swap" | "bridge";
  value: RouteProvider;
  onChange: (provider: RouteProvider) => void;
  lifiAvailable: boolean;
  thorAvailable: boolean;
}) {
  if (!lifiAvailable || !thorAvailable) return null;
  return (
    <div className="mt-4 rounded-lg border border-border bg-card p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Route provider</div>
          <p className="mt-1 text-xs text-muted-foreground">
            {value === "lifi"
              ? `LI.FI finds a ${mode} route across its supported services.`
              : `THORChain uses its direct native ${mode} route.`}
          </p>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-2" role="group" aria-label={`${mode} route provider`}>
          <Button type="button" size="sm" variant={value === "lifi" ? "default" : "outline"} aria-pressed={value === "lifi"} onClick={() => onChange("lifi")}>LI.FI</Button>
          <Button type="button" size="sm" variant={value === "thorchain" ? "default" : "outline"} aria-pressed={value === "thorchain"} onClick={() => onChange("thorchain")}>THORChain</Button>
        </div>
      </div>
    </div>
  );
}
