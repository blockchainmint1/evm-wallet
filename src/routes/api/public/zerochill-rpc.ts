import { createFileRoute } from "@tanstack/react-router";
import { relayWalletRpc } from "@/lib/wallet/rpc-guard";

const FALLBACK_UPSTREAM = "https://rpc.zerochill.com";

function upstreamRequest(): { url: string; headers: Record<string, string> } {
  const url = process.env["ZCU_RPC_URL"] || FALLBACK_UPSTREAM;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const user = process.env["ZCU_RPC_USER"];
  const pass = process.env["ZCU_RPC_PASS"];
  if (user && pass) {
    headers["Authorization"] = "Basic " + btoa(`${user}:${pass}`);
  }
  return { url, headers };
}

export const Route = createFileRoute("/api/public/zerochill-rpc")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 405 }),
      POST: async ({ request }) => relayWalletRpc(request, upstreamRequest),
    },
  },
});
