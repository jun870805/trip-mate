import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash } from "node:crypto";
import { create404Html, deploymentBase } from "./src/data/routing";
import {
  createDefaultManifest,
  createManifestBootstrap,
  createServiceWorker,
} from "./src/data/pwa";

function startupFiles(bundle: Record<string, any>): string[] {
  const seen = new Set<string>();
  const visit = (name: string) => {
    const item = bundle[name];
    if (!item || item.type !== "chunk" || seen.has(name)) return;
    seen.add(name);
    for (const file of item.imports ?? []) visit(file);
    for (const file of item.viteMetadata?.importedCss ?? []) seen.add(file);
    for (const file of item.viteMetadata?.importedAssets ?? []) seen.add(file);
  };
  for (const [name, item] of Object.entries(bundle))
    if (item.type === "chunk" && item.isEntry) visit(name);
  return [...seen];
}

export default defineConfig(({ mode }) => {
  let resolvedBase = "/";
  return {
    base: deploymentBase({
      ...process.env,
      ...loadEnv(mode, process.cwd(), "VITE_"),
    }),
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom"],
            markdown: ["react-markdown", "remark-gfm", "parse5"],
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: "github-pages-fallback",
        configResolved(config) {
          resolvedBase = config.base;
        },
        generateBundle() {
          this.emitFile({
            type: "asset",
            fileName: "404.html",
            source: create404Html(resolvedBase),
          });
          this.emitFile({ type: "asset", fileName: ".nojekyll", source: "" });
        },
      },
      {
        name: "manifest-bootstrap",
        transformIndexHtml: {
          order: "pre",
          handler: (html) =>
            html.replace(
              "<!--manifest-bootstrap-->",
              `<script>${createManifestBootstrap(resolvedBase)}</script>`,
            ),
        },
      },
      {
        name: "offline-shell",
        apply: "build",
        enforce: "post",
        generateBundle(_options, bundle) {
          const root = resolvedBase;
          const files = Object.keys(bundle).filter(
            (name) => name !== "404.html" && name !== "sw.js",
          );
          const hash = createHash("sha256");
          for (const name of files.sort()) {
            const item = bundle[name];
            hash.update(name);
            if (name.endsWith(".html") && item.type === "asset")
              hash.update(String(item.source));
          }
          this.emitFile({
            type: "asset",
            fileName: "manifest.webmanifest",
            source: JSON.stringify(createDefaultManifest(root)),
          });
          this.emitFile({
            type: "asset",
            fileName: "sw.js",
            source: createServiceWorker(
              root,
              hash.digest("hex").slice(0, 16),
              [
                root,
                root + "index.html",
                root + "icon.png",
                root + "manifest.webmanifest",
                // Statically imported entry closure only; lazy AI chunks need the network anyway.
                ...startupFiles(bundle).map((name) => root + name),
              ].filter((url) => url !== root),
            ),
          });
        },
      },
    ],
  };
});
