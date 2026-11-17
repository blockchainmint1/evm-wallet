import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

const BASE_URL = "https://evm.honest.money";

interface SitemapEntry {
  path: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const entries: SitemapEntry[] = [
          { path: "/", changefreq: "weekly", priority: "1.0" },
          { path: "/wallet", changefreq: "weekly", priority: "0.8" },
          { path: "/ledger", changefreq: "monthly", priority: "0.7" },
          { path: "/vault", changefreq: "monthly", priority: "0.7" },
          { path: "/blacklist-check", changefreq: "monthly", priority: "0.6" },
          { path: "/balances", changefreq: "weekly", priority: "0.7" },
          { path: "/onboarding/create", changefreq: "monthly", priority: "0.6" },
          { path: "/onboarding/import", changefreq: "monthly", priority: "0.6" },
          { path: "/api", changefreq: "monthly", priority: "0.5" },
          { path: "/manifesto", changefreq: "monthly", priority: "0.5" },
          { path: "/change-log", changefreq: "weekly", priority: "0.5" },
          { path: "/privacy", changefreq: "yearly", priority: "0.3" },
          { path: "/terms", changefreq: "yearly", priority: "0.3" },
        ];

        const urls = entries.map((e) =>
          [
            `  <url>`,
            `    <loc>${BASE_URL}${e.path}</loc>`,
            e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
            e.priority ? `    <priority>${e.priority}</priority>` : null,
            `  </url>`,
          ]
            .filter(Boolean)
            .join("\n"),
        );

        const xml = [
          `<?xml version="1.0" encoding="UTF-8"?>`,
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
          ...urls,
          `</urlset>`,
        ].join("\n");

        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
