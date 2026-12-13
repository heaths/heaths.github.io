// Site search for heaths.dev, on the routes in wrangler.jsonc in front of GitHub Pages:
//   /search/?q=…  the Hugo-built /search/ page with results filled in by HTMLRewriter
//   /api/search?q=…&limit=…  JSON results for the WebMCP search tool
// Ranking and markup come from themes/minima/assets/js/site-search.js, which the search
// page's own fallback script also uses, and the item markup from the page's
// <template id="search-result">.
import MiniSearch from "minisearch";
import {
  itemTemplate,
  render,
  search,
} from "../../themes/minima/assets/js/site-search.js";

// Browsers and Cloudflare cache each URL, query string included, so a different q is a
// different cache entry and always a miss. Matches GitHub Pages' max-age for its pages.
const CACHE_CONTROL = "public, max-age=600";

// The index changes only when the site deploys; refetch it at most this often.
const INDEX_TTL = 300;
let loaded;

async function engine(origin) {
  if (loaded && loaded.expires > Date.now()) return loaded.engine;
  const response = await fetch(`${origin}/data/search-index.json`, {
    cf: { cacheTtl: INDEX_TTL, cacheEverything: true },
  });
  if (!response.ok) throw new Error(`search index: ${response.status}`);
  const etag = response.headers.get("etag");
  if (!etag || loaded?.etag !== etag) {
    const { options, index } = await response.json();
    loaded = { etag, engine: MiniSearch.loadJS(index, options) };
  } else response.body?.cancel();
  loaded.expires = Date.now() + INDEX_TTL * 1000;
  return loaded.engine;
}

const query = (url) => url.searchParams.get("q")?.trim() ?? "";

function limit(url) {
  const value = Number(url.searchParams.get("limit") ?? 10);
  return Number.isInteger(value) && value >= 1 && value <= 50 ? value : null;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

async function api(url, origin) {
  const q = query(url);
  const count = limit(url);
  if (!q) return json({ error: "q is required." }, 400);
  if (!count) return json({ error: "limit must be from 1 to 50." }, 400);
  return json({ query: q, results: search(await engine(origin), q, count) });
}

async function page(request, url, origin) {
  const q = query(url);
  // A fresh request, so the browser's conditional headers, meant for this page's ETag,
  // don't reach Pages.
  const response = await fetch(`${origin}${url.pathname}`, {
    headers: { accept: "text/html" },
  });
  if (!q || !response.ok) return response;
  const html = await response.text();
  const item = itemTemplate(html);
  if (item === undefined)
    throw new Error("/search/ has no search-result template.");
  const results = search(await engine(origin), q, 50);

  const headers = new Headers(response.headers);
  for (const name of [
    "content-length",
    "etag",
    "last-modified",
    "age",
    "expires",
  ])
    headers.delete(name);
  // #search-status comes before #search-results, and its data-* attributes hold the
  // status messages, so render there and fill the results after.
  let items;
  return new HTMLRewriter()
    .on("#search-query", {
      element: (element) => element.setAttribute("value", q),
    })
    .on("#search-status", {
      element(element) {
        const messages = {
          none: element.getAttribute("data-none"),
          one: element.getAttribute("data-one"),
          many: element.getAttribute("data-many"),
        };
        const rendered = render({ item, messages }, q, results);
        items = rendered.items;
        element.setInnerContent(rendered.status, { html: true });
      },
    })
    .on("#search-results", {
      element(element) {
        element.removeAttribute("data-pending");
        element.setInnerContent(items ?? "", { html: true });
      },
    })
    .transform(new Response(html, { status: response.status, headers }));
}

// Strong ETag from the body, so a browser revalidating after max-age gets a 304 when
// neither the query's results nor the page changed.
async function withCaching(response) {
  const body = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", body);
  const etag = `"${[...new Uint8Array(digest)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}"`;
  const headers = new Headers(response.headers);
  headers.set("cache-control", CACHE_CONTROL);
  headers.set("etag", etag);
  return new Response(body, { status: response.status, headers });
}

const notModified = (request, response) =>
  request.headers.get("if-none-match") === response.headers.get("etag")
    ? new Response(null, { status: 304, headers: response.headers })
    : response;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Locally, ORIGIN points at a Hugo build; on heaths.dev, same-zone fetches go to Pages.
    const origin = env.ORIGIN ?? url.origin;
    const passThrough = () =>
      fetch(new Request(`${origin}${url.pathname}${url.search}`, request));
    const isApi = url.pathname === "/api/search";
    if (!isApi && !url.pathname.startsWith("/search/")) return passThrough();
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, {
        status: 405,
        headers: { allow: "GET, HEAD" },
      });
    if (!isApi && !query(url)) return passThrough();

    // The cache key is the whole URL, so each query (and limit) is cached on its own.
    const cache = caches.default;
    const key = new Request(url.toString(), { method: "GET" });
    let response = await cache.match(key);
    if (!response) {
      response = isApi
        ? await api(url, origin)
        : await page(request, url, origin);
      if (response.status !== 200) return response;
      response = await withCaching(response);
      ctx.waitUntil(cache.put(key, response.clone()));
    }
    return notModified(request, response);
  },
};
