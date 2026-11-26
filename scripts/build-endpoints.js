#!/usr/bin/env node
/**
 * Builds config/endpoints.json — the static catalogue behind /docs.
 *
 * Run against a live OpenAPI spec so the docs page never has to call the API at
 * runtime (it stays fast, cacheable, and works even when the API is asleep):
 *
 *   node scripts/build-endpoints.js https://ladybug-api-3omo.onrender.com
 */

const fs = require("fs");
const path = require("path");

const BASE = (process.argv[2] || process.env.API_BASE || "https://ladybug-api-3omo.onrender.com").replace(/\/+$/, "");

// Categories that are not interesting to a public reader, or that expose
// operator-only surfaces. Kept out of the catalogue on purpose.
const HIDDEN_TAGS = new Set(["admin", "pricing"]);
const HIDDEN_PATHS = [/^\/v1\/pricing\/admin/, /^\/v1\/admin\//, /^\/v1\/files\/\{/, /^\/v1\/supadata\/batch\/\{/];

const TAG_LABEL = {
  anime: "Anime", ai: "AI", business: "Business tools", dev: "Developer", downloads: "Downloads",
  download: "Downloads",
  "free-media": "Free media", image: "Images", info: "Information", jobs: "Jobs",
  "knight-compatible": "Bot-compatible", media: "Media", music: "Music", "music-info": "Music metadata",
  own: "Fun & cards", scrape: "Scraping", seo: "SEO", stock: "Stock media", supadata: "Video metadata",
  utils: "Utilities", vidkraken: "Video", web: "Web checks", youtube: "YouTube", "youtube-official": "YouTube (official)",
  youtubescraperapi: "YouTube scraping", account: "Account", files: "Files", cards: "Cards", other: "Core",
};

function typeOf(schema) {
  if (!schema) return "string";
  if (schema.type) return schema.type;
  if (schema.anyOf) return typeOf(schema.anyOf.find((s) => s.type !== "null") || schema.anyOf[0]);
  if (schema.oneOf) return typeOf(schema.oneOf[0]);
  return "string";
}

function paramsOf(op) {
  return (op.parameters || []).map((p) => ({
    name: p.name,
    in: p.in,
    required: !!p.required,
    type: typeOf(p.schema),
    ...(p.schema && p.schema.default !== undefined ? { default: p.schema.default } : {}),
    ...(p.schema && p.schema.enum ? { enum: p.schema.enum } : {}),
    ...(p.description ? { desc: String(p.description).slice(0, 140) } : {}),
  }));
}

async function main() {
  const res = await fetch(BASE + "/openapi.json", { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error("openapi.json -> HTTP " + res.status);
  const spec = await res.json();

  const endpoints = [];
  for (const [p, ops] of Object.entries(spec.paths || {})) {
    if (HIDDEN_PATHS.some((r) => r.test(p))) continue;
    for (const [method, op] of Object.entries(ops)) {
      if (method !== "get" && method !== "post") continue;
      const tag = (op.tags && op.tags[0]) || "other";
      if (HIDDEN_TAGS.has(tag)) continue;
      const params = paramsOf(op);
      endpoints.push({
        path: p,
        method: method.toUpperCase(),
        tag,
        category: TAG_LABEL[tag] || tag,
        summary: op.summary || "",
        desc: String(op.description || "").slice(0, 220),
        params,
      });
    }
  }

  endpoints.sort((a, b) => a.category.localeCompare(b.category) || a.path.localeCompare(b.path));

  const categories = [...new Set(endpoints.map((e) => e.category))].sort();
  const out = {
    generatedAt: new Date().toISOString(),
    apiBase: BASE,
    title: (spec.info && spec.info.title) || "Ladybug API",
    version: (spec.info && spec.info.version) || "",
    counts: { endpoints: endpoints.length, categories: categories.length },
    categories,
    endpoints,
  };

  const file = path.join(__dirname, "..", "config", "endpoints.json");
  fs.writeFileSync(file, JSON.stringify(out));
  const kb = (fs.statSync(file).size / 1024).toFixed(1);
  console.log(`Wrote ${file}: ${endpoints.length} endpoints, ${categories.length} categories, ${kb} KB`);
}

main().catch((e) => {
  console.error("build-endpoints failed:", e.message);
  process.exit(1);
});
