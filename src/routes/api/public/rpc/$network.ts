import { createFileRoute } from "@tanstack/react-router";
import { relayWalletRpc } from "@/lib/wallet/rpc-guard";

// Alchemy network slugs we allow through the proxy.
const ALCHEMY_NETWORKS: Record<string, string> = {
  "eth-mainnet": "https://eth-mainnet.g.alchemy.com/v2/",
  "base-mainnet": "https://base-mainnet.g.alchemy.com/v2/",
  "bnb-mainnet": "https://bnb-mainnet.g.alchemy.com/v2/",
  "polygon-mainnet": "https://polygon-mainnet.g.alchemy.com/v2/",
};

export const Route = createFileRoute("/api/public/rpc/$network")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 405 }),
      POST: async ({ request, params }) => {
        const base = Object.hasOwn(ALCHEMY_NETWORKS, params.network) ? ALCHEMY_NETWORKS[params.network] : undefined;
        if (!base) return Response.json({ error: "Unsupported network" }, { status: 404 });
        return relayWalletRpc(request, () => {
          const key = process.env["ALCHEMY_KEY"];
          if (!key) throw new Error("Provider not configured");
          return { url: `${base}${key}`, headers: { "Content-Type": "application/json" } };
        });
      },
    },
  },
});
