import { defineConfig, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { componentTagger } from "lovable-tagger";
import { handleEmailDomainRequest } from "./server/email-domain";

const emailDomainMiddleware: Connect.NextHandleFunction = (request, response, next) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname !== "/api/email-domain") return next();
  void handleEmailDomainRequest(new Request(url, { method: request.method })).then(async (result) => {
    response.statusCode = result.status;
    result.headers.forEach((value, name) => response.setHeader(name, value));
    response.end(await result.text());
  }).catch(next);
};

const emailDomainApi: Plugin = {
  name: "email-domain-api",
  configureServer(server) { server.middlewares.use(emailDomainMiddleware); },
  configurePreviewServer(server) { server.middlewares.use(emailDomainMiddleware); },
};

const offlineAppShell: Plugin = {
  name: "convoy-offline-app-shell",
  apply: "build",
  generateBundle(_options, bundle) {
    const assets = [...new Set([
      "/index.html", "/logo.png", "/placeholder.svg",
      ...Object.keys(bundle).filter((name) => name.startsWith("assets/") && !name.endsWith(".map")).map((name) => `/${name}`),
    ])];
    const template = readFileSync(path.resolve(__dirname, "src/offline/service-worker.js"), "utf8");
    const hash = createHash("sha256").update(template).update(JSON.stringify(assets));
    for (const file of ["index.html", "public/logo.png", "public/placeholder.svg"]) {
      hash.update(readFileSync(path.resolve(__dirname, file)));
    }
    const version = hash.digest("hex").slice(0, 16);
    this.emitFile({
      type: "asset", fileName: "convoy-sw.js",
      source: template.replace("__BUILD_ID__", version).replace("__SHELL_ASSETS__", JSON.stringify(assets)),
    });
  },
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), emailDomainApi, offlineAppShell, mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
