// Build configuration. Inside Lovable, the private @lovable.dev/vite-tanstack-config
// wrapper supplies the standard plugin stack (tanstackStart, viteReact, tailwindcss,
// tsConfigPaths, cloudflare (build-only), componentTagger (dev-only), VITE_* env
// injection, @ path alias, React/TanStack dedupe, error loggers, sandbox detection).
// Outside Lovable that package is unavailable, so this file falls back to the same
// stack assembled from the public packages already listed in package.json.
import { fileURLToPath } from "node:url";
import type { Plugin, UserConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

const browserBufferPath = fileURLToPath(new URL("./node_modules/buffer/index.js", import.meta.url));
const browserEventsPath = fileURLToPath(new URL("./node_modules/events/events.js", import.meta.url));

// Force browser-safe Node polyfills used by Ledger packages to resolve to
// real npm implementations instead of Vite's empty browser stubs.
const forcedNodeAliases = [
  { find: /^buffer\/?$/, replacement: browserBufferPath },
  { find: /^events\/?$/, replacement: browserEventsPath },
];

// Force `buffer` / `events` to resolve to browser npm packages
// instead of being treated as a Node built-in (which Vite replaces with an
// empty `__vite-browser-external` stub, leaving constructors undefined).
// We register the alias via the `config` hook so it lands in the merged
// resolve.alias as an array entry (highest priority) AND still flows through
// the dep optimizer, which converts buffer's CommonJS to ESM. Returning the
// path directly from resolveId would skip the optimizer and serve raw CJS,
// triggering "require is not defined" in the browser.
function forceBrowserNodePolyfills(): Plugin {
  return {
    name: "force-browser-node-polyfills",
    enforce: "pre",
    config(cfg) {
      cfg.resolve ??= {};
      const existing = cfg.resolve.alias;
      if (Array.isArray(existing)) {
        existing.unshift(...forcedNodeAliases);
      } else if (existing && typeof existing === "object") {
        cfg.resolve.alias = [
          ...forcedNodeAliases,
          ...Object.entries(existing).map(([find, replacement]) => ({
            find,
            replacement: replacement as string,
          })),
        ];
      } else {
        cfg.resolve.alias = forcedNodeAliases;
      }
    },
  };
}

const sharedViteConfig: UserConfig = {
  plugins: [
    forceBrowserNodePolyfills(),
    nodePolyfills({
      include: ["buffer", "events"],
      globals: {
        Buffer: true,
        global: true,
        process: false,
      },
      protocolImports: true,
    }),
  ],
  optimizeDeps: {
    include: ["buffer", "events", "vite-plugin-node-polyfills/shims/buffer"],
  },
  ssr: {
    noExternal: ["buffer", "events"],
  },
};

const tanstackStartOptions = {
  server: { entry: "server" },
};

async function loadLovableDefineConfig() {
  try {
    const mod = await import("@lovable.dev/vite-tanstack-config");
    return mod.defineConfig as (options: {
      tanstackStart?: Record<string, unknown>;
      vite?: UserConfig;
    }) => unknown;
  } catch {
    return null;
  }
}

// Public fallback: the same plugin stack, assembled from public packages.
// Used when the repo is cloned and installed outside Lovable.
async function publicDefineConfig() {
  const [{ defineConfig }, { tanstackStart }, react, tailwindcss, tsConfigPaths, { cloudflare }] =
    await Promise.all([
      import("vite"),
      import("@tanstack/react-start/plugin/vite"),
      import("@vitejs/plugin-react"),
      import("@tailwindcss/vite"),
      import("vite-tsconfig-paths"),
      import("@cloudflare/vite-plugin"),
    ]);
  const isBuild = process.argv.includes("build");
  return defineConfig({
    ...sharedViteConfig,
    plugins: [
      tsConfigPaths.default(),
      tanstackStart(tanstackStartOptions),
      react.default(),
      tailwindcss.default(),
      ...(isBuild ? [cloudflare()] : []),
      ...(sharedViteConfig.plugins ?? []),
    ],
  });
}

const lovableDefineConfig = await loadLovableDefineConfig();

export default lovableDefineConfig
  ? lovableDefineConfig({
      tanstackStart: tanstackStartOptions,
      vite: sharedViteConfig,
    })
  : await publicDefineConfig();
