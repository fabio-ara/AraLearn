import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildAssistAllowedOrigins } from "../src/assist/providerRuntimeSecurity.js";
import { readSupabaseRuntimeConfig } from "../src/supabase/runtimeConfig.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const PUBLISHED_RUNTIME_CONFIG_URL = "https://fabio-ara.github.io/AraLearn/runtime-config.js";
const rootArgumentIndex = process.argv.indexOf("--root");
const requestedRoot = rootArgumentIndex >= 0 ? process.argv[rootArgumentIndex + 1] : "";
if (rootArgumentIndex >= 0 && !requestedRoot) {
  throw new Error("Informe o diretório depois de --root.");
}
const runtimeConfigUrlArgumentIndex = process.argv.indexOf("--runtime-config-url");
const hasCompleteExplicitRuntimeConfig = Boolean(
  String(process.env.ARALEARN_SUPABASE_URL || "").trim()
  && String(process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY || "").trim()
);
const usePublishedRuntimeConfig = process.argv.includes("--published-runtime-config")
  || !hasCompleteExplicitRuntimeConfig;
const requestedRuntimeConfigUrl = runtimeConfigUrlArgumentIndex >= 0
  ? String(process.argv[runtimeConfigUrlArgumentIndex + 1] || "").trim()
  : "";
if (runtimeConfigUrlArgumentIndex >= 0 && !requestedRuntimeConfigUrl) {
  throw new Error("Informe a URL depois de --runtime-config-url.");
}
const runtimeConfigUrl = requestedRuntimeConfigUrl || (usePublishedRuntimeConfig ? PUBLISHED_RUNTIME_CONFIG_URL : "");
const port = Number.parseInt(process.env.PORT || "4182", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("A porta do servidor local é inválida.");
}
if (runtimeConfigUrl === PUBLISHED_RUNTIME_CONFIG_URL && port !== 4182) {
  throw new Error(
    "A prévia com a configuração publicada deve usar a porta 4182, registrada como origem local autorizada."
  );
}
const artifactMode = Boolean(requestedRoot);
const serverRoot = artifactMode ? path.resolve(repoRoot, requestedRoot) : repoRoot;
const CSP_CONNECT_SOURCE_PLACEHOLDER = "__ARALEARN_CONNECT_SRC__";
const ARTIFACT_FILE_CACHE = new Map();
const TRANSIENT_FILE_READ_CODES = new Set([
  "EACCES",
  "EBUSY",
  "EMFILE",
  "ENFILE",
  "EPERM"
]);
const STATIC_FILE_READ_ATTEMPTS = 4;

async function loadPublicRuntimeConfig(url) {
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error("A URL de configuração pública é inválida.");
  }
  if (parsedUrl.protocol !== "https:") {
    throw new Error("A URL de configuração pública deve usar HTTPS.");
  }
  const response = await fetch(parsedUrl, { redirect: "error" });
  if (!response.ok) throw new Error("Não foi possível carregar a configuração pública.");
  const source = await response.text();
  const match = source.match(/Object\.freeze\((\{[\s\S]*\})\);?\s*$/u);
  if (!match) throw new Error("A configuração pública recebida é inválida.");
  let config;
  try {
    config = JSON.parse(match[1]);
  } catch {
    throw new Error("A configuração pública recebida é inválida.");
  }
  if (!process.env.ARALEARN_SUPABASE_URL) {
    process.env.ARALEARN_SUPABASE_URL = String(config.supabaseUrl || "");
  }
  if (!process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY) {
    process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY = String(config.supabasePublishableKey || "");
  }
  if (!process.env.ARALEARN_ASSIST_ALLOWED_ORIGINS && Array.isArray(config.assistAllowedOrigins)) {
    process.env.ARALEARN_ASSIST_ALLOWED_ORIGINS = config.assistAllowedOrigins.join(",");
  }
}

if (runtimeConfigUrl) await loadPublicRuntimeConfig(runtimeConfigUrl);
if (artifactMode && serverRoot !== path.resolve(repoRoot, ".pages")) {
  throw new Error("O servidor de artefato aceita somente o diretório .pages.");
}

const MIME_BY_EXT = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"]
]);

function safeResolve(requestPath) {
  const decoded = decodeURIComponent(requestPath.split("?")[0]);
  const clean = decoded.replace(/\\/g, "/");
  const raw = clean.startsWith("/") ? clean.slice(1) : clean;
  const resolved = path.resolve(serverRoot, raw);
  if (resolved !== serverRoot && !resolved.startsWith(serverRoot + path.sep)) {
    return null;
  }
  return resolved;
}

async function tryReadFile(absolutePath) {
  if (artifactMode && ARTIFACT_FILE_CACHE.has(absolutePath)) {
    return ARTIFACT_FILE_CACHE.get(absolutePath);
  }
  for (let attempt = 0; attempt < STATIC_FILE_READ_ATTEMPTS; attempt += 1) {
    try {
      const data = await fs.readFile(absolutePath);
      if (artifactMode) ARTIFACT_FILE_CACHE.set(absolutePath, data);
      return data;
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      const transient = TRANSIENT_FILE_READ_CODES.has(String(error?.code || ""));
      if (!transient || attempt === STATIC_FILE_READ_ATTEMPTS - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  return null;
}

function developmentConfig() {
  return readSupabaseRuntimeConfig({
    supabaseUrl: process.env.ARALEARN_SUPABASE_URL || "",
    supabasePublishableKey: process.env.ARALEARN_SUPABASE_PUBLISHABLE_KEY || "",
    developmentRuntime: true
  });
}

function developmentRuntimeConfig() {
  const config = developmentConfig();
  const assistAllowedOrigins = buildAssistAllowedOrigins(
    process.env.ARALEARN_ASSIST_ALLOWED_ORIGINS || "",
    { includeDirectVendors: true, includeConfiguredOrigins: true }
  );
  return Buffer.from(
    `globalThis.__ARALEARN_ENV__ ??= Object.freeze(${JSON.stringify({
      supabaseUrl: config.projectUrl,
      supabasePublishableKey: config.publishableKey,
      assistAllowedOrigins,
      developmentRuntime: true
    }, null, 2)});\n`,
    "utf8"
  );
}

function applyDevelopmentContentSecurityPolicy(data) {
  const source = data.toString("utf8");
  if (!source.includes(CSP_CONNECT_SOURCE_PLACEHOLDER)) return data;
  const config = developmentConfig();
  const connectSource = [
    config.projectUrl ? new URL(config.projectUrl).origin : "",
    ...buildAssistAllowedOrigins(
      process.env.ARALEARN_ASSIST_ALLOWED_ORIGINS || "",
      { includeDirectVendors: true, includeConfiguredOrigins: true }
    )
  ].filter(Boolean).join(" ");
  return Buffer.from(source.replaceAll(CSP_CONNECT_SOURCE_PLACEHOLDER, connectSource), "utf8");
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = new URL(req.url || "/", "http://127.0.0.1").pathname;
    const targetPath = urlPath === "/"
      ? (artifactMode ? "/index.html" : "/public/index.html")
      : urlPath;
    if (!artifactMode && targetPath.split("?")[0] === "/runtime-config.js") {
      res.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"
      });
      res.end(developmentRuntimeConfig());
      return;
    }
    let resolved = safeResolve(targetPath);
    if (!artifactMode && /^\/(?:public\/)?vendor\/pdf(?:\.worker)?\.min\.js$/u.test(targetPath)) {
      resolved = path.join(repoRoot, "node_modules/pdfjs-dist/build", path.basename(targetPath, ".js") + ".mjs");
    }
    if (!resolved) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Requisição inválida.");
      return;
    }

    let data = await tryReadFile(resolved);
    if (!artifactMode && !data && targetPath !== "/public/index.html" && !targetPath.startsWith("/public/")) {
      resolved = safeResolve("/public" + (targetPath.startsWith("/") ? targetPath : "/" + targetPath));
      if (resolved) {
        data = await tryReadFile(resolved);
      }
    }

    if (!data) {
      res.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        Pragma: "no-cache",
        Expires: "0"
      });
      res.end("Arquivo não encontrado.");
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    if (ext === ".html") data = applyDevelopmentContentSecurityPolicy(data);
    const contentType = MIME_BY_EXT.get(ext) || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
      Expires: "0"
    });
    res.end(data);
  } catch (error) {
    const code = String(error?.code || "").trim();
    const requestPath = String(req.url || "/").split("?")[0];
    console.error(
      `Falha ao servir ${requestPath}${code ? ` (${code})` : ""}.`
    );
    res.writeHead(500, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
      Expires: "0"
    });
    res.end("Erro interno ao ler o artefato.");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Servidor local (${artifactMode ? ".pages" : "desenvolvimento"}): http://127.0.0.1:${port}/`);
});
