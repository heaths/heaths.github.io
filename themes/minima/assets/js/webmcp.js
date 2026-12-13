// WebMCP tools for agents working in the browser. webmcp.html's loader runs
// webmcp-polyfill.js first wherever the browser has no document.modelContext of its own,
// and passes the data URLs in data-* attributes on this script's tag. The polyfill lets
// agent extensions and test tools call these tools in browsers without native WebMCP,
// so this script never checks document or navigator for support.
import { search } from "./site-search.js";

const config = document.currentScript.dataset;
const annotations = { readOnlyHint: true };

const json = new Map();

function fetchJson(url) {
  let promise = json.get(url);
  if (!promise) {
    promise = fetch(url).then((response) => {
      if (!response.ok)
        throw new Error(`Fetching ${url} failed: ${response.status}`);
      return response.json();
    });
    // Let a later call retry after a failure.
    promise.catch(() => json.delete(url));
    json.set(url, promise);
  }
  return promise;
}

let engine;

// Load MiniSearch and the prebuilt index the first time the search tool runs.
function searchEngine() {
  engine ??= Promise.all([
    fetchJson(config.searchIndex),
    new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = config.minisearch;
      script.integrity = config.minisearchIntegrity;
      script.onload = resolve;
      script.onerror = () =>
        reject(new Error(`Loading ${config.minisearch} failed`));
      document.head.append(script);
    }),
  ]).then(([{ index, options }]) =>
    globalThis.MiniSearch.loadJS(index, options),
  );
  engine.catch(() => {
    engine = undefined;
  });
  return engine;
}

// Results from the search Worker's /api/search, or undefined where it isn't deployed,
// such as on a local build; then the tool searches in the browser instead.
let searchApi = true;
async function searchOnServer(query, count) {
  if (!searchApi) return undefined;
  try {
    const response = await fetch(
      `${config.searchApi}?${new URLSearchParams({ q: query, limit: count })}`,
    );
    if (response.headers.get("content-type")?.startsWith("application/json"))
      if (response.ok) return (await response.json()).results;
    // Anything else, such as GitHub Pages' 404 page, means there's no Worker.
    searchApi = false;
  } catch {
    // Offline or blocked: search in the browser this time.
  }
  return undefined;
}

// The data files store root-relative paths, so results match whichever host serves the page.
const absolute = (path) => path && new URL(path, location.origin).href;

function text(input, name, required) {
  const value = input?.[name];
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || !value.trim())
    throw new TypeError(`${name} must be a non-empty string.`);
  return value.trim();
}

function limit(input) {
  const value = input?.limit ?? 10;
  if (!Number.isInteger(value) || value < 1 || value > 50)
    throw new TypeError("limit must be an integer from 1 to 50.");
  return value;
}

// A year, month, or day, compared with the start of each post's ISO 8601 date.
function day(input, name) {
  const value = text(input, name);
  if (value !== undefined && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value))
    throw new TypeError(`${name} must be YYYY, YYYY-MM, or YYYY-MM-DD.`);
  return value;
}

// The number of single-letter insertions, deletions, or substitutions between a and b.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}

// Tag names close to an unknown name: typos, plurals, and partial names.
function suggest(name, tags) {
  const most = name.length > 4 ? 2 : 1;
  return tags
    .map((tag) => {
      const prefix =
        name.length >= 3 &&
        (tag.name.startsWith(name) || name.startsWith(tag.name));
      return { name: tag.name, score: prefix ? 0 : distance(name, tag.name) };
    })
    .filter(({ score }) => score <= most)
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, 5)
    .map(({ name }) => name);
}

// Find a post on this site by its HTML or Markdown address. Posts and archived
// articles publish Markdown at different paths, so use the page's markdown field.
async function findPost(value) {
  const url = new URL(value ?? location.href, location.href);
  const path = url.pathname.replace(/\/index\.html$/, "/");
  const paths = path.endsWith("/") ? [path] : [path, `${path}/`];
  const { pages } = await fetchJson(config.tags);
  const page =
    url.origin === location.origin &&
    pages.find(
      (page) =>
        page.markdown &&
        paths.some((path) => path === page.url || path === page.markdown),
    );
  if (!page)
    throw new TypeError(
      `${url.origin}${url.pathname} is not a post on ${location.origin}.`,
    );
  return page;
}

const tools = [
  {
    name: "list_tags",
    title: "List tags",
    description:
      "Lists every tag used on this blog, with the number of posts that have it and the URL of its tag page.",
    inputSchema: { type: "object", properties: {} },
    annotations,
    async execute() {
      const { tags } = await fetchJson(config.tags);
      return {
        tags: tags.map(({ name, url, count }) => ({
          name,
          url: absolute(url),
          count,
        })),
      };
    },
  },
  {
    name: "list_posts",
    title: "List posts",
    description:
      "Lists posts on this blog, newest first, with each post's title, URL, Markdown URL, date, summary, and tags. Filter by tag and by date; total is the number of matching posts before limit. Use list_tags for tag names. For an unknown tag, returns no posts and suggests similar tag names.",
    inputSchema: {
      type: "object",
      properties: {
        tag: {
          type: "string",
          description: "Only posts with this tag from list_tags, such as git.",
        },
        since: {
          type: "string",
          description:
            "Only posts on or after this year, month, or day: YYYY, YYYY-MM, or YYYY-MM-DD.",
        },
        until: {
          type: "string",
          description:
            "Only posts on or before this year, month, or day: YYYY, YYYY-MM, or YYYY-MM-DD.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 10,
          description: "The most posts to return.",
        },
      },
    },
    annotations,
    async execute(input) {
      const name = text(input, "tag")?.toLowerCase();
      const since = day(input, "since");
      const until = day(input, "until");
      const count = limit(input);
      const { tags, pages } = await fetchJson(config.tags);
      const tagsByUrl = new Map();
      for (const tag of tags)
        for (const url of tag.pages)
          tagsByUrl.set(url, [...(tagsByUrl.get(url) ?? []), tag.name]);
      const tag = name && tags.find((tag) => tag.name === name);
      const urls = tag && new Set(tag.pages);
      const posts = pages.filter(
        ({ url, date }) =>
          (!name || urls?.has(url)) &&
          (!since || date.slice(0, since.length) >= since) &&
          (!until || date.slice(0, until.length) <= until),
      );
      return {
        ...(name && { tag: name, url: absolute(tag?.url) }),
        ...(name && !tag && { suggestions: suggest(name, tags) }),
        total: posts.length,
        posts: posts.slice(0, count).map((page) => ({
          ...page,
          url: absolute(page.url),
          markdown: absolute(page.markdown),
          tags: tagsByUrl.get(page.url) ?? [],
        })),
      };
    },
  },
  {
    name: "get_markdown",
    title: "Get a post's Markdown",
    description:
      "Gets the Markdown source of a post on this blog, without the site's navigation and other page chrome. The Markdown starts with YAML front matter: title, url, date, summary, and tags. Defaults to the current page.",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description:
            "The post's URL, such as /posts/git-sync/ or /archive/codeproject/custom-string-formatting-in-net.html. Omit it for the current page.",
        },
      },
    },
    annotations,
    async execute(input) {
      const page = await findPost(text(input, "url"));
      const source = absolute(page.markdown);
      const response = await fetch(source);
      if (!response.ok)
        throw new Error(`Fetching ${source} failed: ${response.status}`);
      return { url: absolute(page.url), markdown: await response.text() };
    },
  },
  {
    name: "search",
    title: "Search posts",
    description:
      "Searches this blog's posts by keyword, matching titles, tags, summaries, and text, with prefix and fuzzy matching. Returns the best matches first, with each post's title, URL, Markdown URL, date, summary, tags, and score.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Keywords to search for, such as git sync.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 10,
          description: "The most results to return.",
        },
      },
      required: ["query"],
    },
    annotations,
    async execute(input) {
      const query = text(input, "query", true);
      const count = limit(input);
      const results =
        (await searchOnServer(query, count)) ??
        search(await searchEngine(), query, count);
      return {
        query,
        results: results.map(
          ({ title, url, markdown, date, summary, tags, score }) => ({
            title,
            url: absolute(url),
            markdown: absolute(markdown),
            date,
            summary,
            tags,
            score,
          }),
        ),
      };
    },
  },
];

for (const tool of tools)
  Promise.resolve()
    .then(() => document.modelContext.registerTool(tool))
    .catch((error) =>
      console.error(`WebMCP: couldn't register ${tool.name}.`, error),
    );
