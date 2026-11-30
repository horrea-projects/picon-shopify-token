#!/usr/bin/env node
/**
 * Call the Shopify Admin GraphQL API with a fresh client-credentials token.
 *
 * Default API version is 2026-10 (latest stable as of 2026-10).
 * Override with SHOPIFY_API_VERSION if needed, but never go below 2026-04:
 * older versions are unsupported and Shopify falls forward to 2026-01,
 * which triggers the app API Health deprecation email.
 *
 * Usage:
 *   node admin-graphql.mjs '{ shop { name myshopifyDomain } }'
 *   node admin-graphql.mjs --file query.graphql
 *
 * Requires Node.js 18+. Never prints tokens or secrets.
 */
import { readFileSync, existsSync } from "node:fs";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const DEFAULT_API_VERSION = "2026-10";
const store = process.env.SHOPIFY_STORE_DOMAIN;
const clientId = process.env.SHOPIFY_CLIENT_ID;
const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
const apiVersion = (process.env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION).trim();

if (!store || !clientId || !clientSecret) {
  console.error("Missing SHOPIFY_STORE_DOMAIN, SHOPIFY_CLIENT_ID or SHOPIFY_CLIENT_SECRET (see .env.example)");
  process.exit(1);
}

const args = process.argv.slice(2);
let query;
if (args[0] === "--file") {
  if (!args[1] || !existsSync(args[1])) {
    console.error("Usage: node admin-graphql.mjs --file <query.graphql>");
    process.exit(1);
  }
  query = readFileSync(args[1], "utf8");
} else if (args[0]) {
  query = args.join(" ");
} else {
  console.error("Usage: node admin-graphql.mjs '{ shop { name } }'\n       node admin-graphql.mjs --file query.graphql");
  process.exit(1);
}

const tokenResp = await fetch(`https://${store}/admin/oauth/access_token`, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  }).toString(),
});
const tokenData = await tokenResp.json().catch(() => ({}));
if (!tokenResp.ok || tokenData.error || !tokenData.access_token) {
  console.error(`Token request failed (HTTP ${tokenResp.status})`);
  process.exit(1);
}

const apiUrl = `https://${store}/admin/api/${apiVersion}/graphql.json`;
const apiResp = await fetch(apiUrl, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Shopify-Access-Token": tokenData.access_token,
  },
  body: JSON.stringify({ query }),
});
const servedVersion = apiResp.headers.get("x-shopify-api-version");
const data = await apiResp.json().catch(() => ({}));
if (servedVersion && servedVersion !== apiVersion) {
  console.error(`Warning: requested ${apiVersion} but Shopify served ${servedVersion} (unsupported version fall-forward)`);
}
if (!apiResp.ok || data.errors) {
  console.error(JSON.stringify({ http: apiResp.status, requested: apiVersion, served: servedVersion, errors: data.errors || data }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ requested: apiVersion, served: servedVersion, data: data.data }, null, 2));
