// Check the built Hugo site in public/ (or $SITE_OUTPUT). Run `npm run build` first.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import { Parser } from "htmlparser2";
import MiniSearch from "minisearch";
import {
  itemTemplate,
  render,
  search,
} from "../themes/minima/assets/js/site-search.js";

const repo = path.resolve(import.meta.dirname, "..");
const root = path.resolve(repo, process.env.SITE_OUTPUT ?? "public");

const walk = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(dir, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/"),
    );

const sameBytes = (a, b) => fs.readFileSync(a).equals(fs.readFileSync(b));

function parsePage(file) {
  const page = {
    source: fs.readFileSync(file, "utf8"),
    links: [],
    canonical: undefined,
    markdown: undefined,
    discovery: {},
    refresh: undefined,
    postLinks: [],
    webmcp: undefined,
  };
  let webmcp;
  // Markup in a <template>, such as the search page's result item, has placeholders
  // instead of real links.
  let templates = 0;
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (tag === "link") {
        if (attrs.rel === "canonical") page.canonical = attrs.href;
        else if (attrs.rel === "alternate" && attrs.type === "text/markdown")
          page.markdown = attrs.href;
        else if (
          ["site.standard.document", "site.standard.publication"].includes(
            attrs.rel,
          )
        )
          page.discovery[attrs.rel] = attrs.href;
      }
      if (tag === "template") templates++;
      if (templates) return;
      if (tag === "script" && attrs.id === "webmcp-scripts") webmcp = "";
      if (tag === "meta" && attrs["http-equiv"]?.toLowerCase() === "refresh")
        page.refresh = attrs.content;
      if (tag === "a" && (attrs.class ?? "").split(/\s+/).includes("post-link"))
        page.postLinks.push(attrs.href);
      for (const key of ["href", "src"])
        if (key in attrs) page.links.push(attrs[key]);
      if ("srcset" in attrs)
        for (const candidate of attrs.srcset.split(","))
          page.links.push(candidate.trim().split(/\s+/)[0]);
    },
    ontext(text) {
      if (webmcp !== undefined) webmcp += text;
    },
    onclosetag(tag) {
      if (tag === "template") templates--;
      if (tag === "script" && webmcp !== undefined) {
        page.webmcp = JSON.parse(webmcp);
        webmcp = undefined;
      }
    },
  });
  parser.end(page.source);
  return page;
}

// Collect text of matching elements from an XML document.
function xmlTexts(file, tag) {
  const texts = [];
  let current;
  const parser = new Parser(
    {
      onopentag(name) {
        if (name === tag) current = "";
      },
      ontext(text) {
        if (current !== undefined) current += text;
      },
      onclosetag(name) {
        if (name === tag) {
          texts.push(current);
          current = undefined;
        }
      },
    },
    { xmlMode: true },
  );
  parser.end(fs.readFileSync(file, "utf8"));
  return texts;
}

let pages, home, origin, posts, aliases;

const outputFile = (url) => {
  const { pathname } = new URL(url, origin);
  const target = decodeURIComponent(pathname).replace(/^\//, "");
  return pathname.endsWith("/") || !path.extname(target)
    ? path.posix.join(target, "index.html")
    : target;
};

before(() => {
  assert.ok(
    fs.existsSync(path.join(root, "index.html")),
    "Run npm run build first.",
  );
  pages = new Map(
    walk(root)
      .filter((name) => name.endsWith(".html"))
      .map((name) => [name, parsePage(path.join(root, name))]),
  );
  home = pages.get("index.html");
  origin = new URL(home.canonical).origin;

  // Expected posts and aliases from front matter; Hugo validates the rest.
  posts = new Map();
  aliases = new Map();
  const postsDir = path.join(repo, "content/posts");
  for (const entry of fs.readdirSync(postsDir, { withFileTypes: true })) {
    const source = path.join(postsDir, entry.name, "index.md");
    if (!entry.isDirectory() || !fs.existsSync(source)) continue;
    const front = fs.readFileSync(source, "utf8").split("---", 3)[1];
    const field = (name) =>
      front
        .match(new RegExp(`^${name}: (.+)$`, "m"))?.[1]
        .replace(/^["']|["']$/g, "");
    assert.equal(
      field("url"),
      undefined,
      `${source}: posts use permalinks, not url`,
    );
    if (field("draft") === "true" || Date.parse(field("date")) > Date.now())
      continue;
    const permalink = `/posts/${entry.name}/`;
    posts.set(permalink, {
      name: entry.name,
      title: field("title"),
      atUri: field("atUri"),
      tags: (front.match(/^tags:\n((?: {2}- .+\n)+)/m)?.[1] ?? "")
        .split("\n")
        .filter(Boolean)
        .map((line) => line.replace(/^ {2}- /, "").replace(/^["']|["']$/g, ""))
        .sort(),
    });
    const list = front.match(/^aliases:\n((?: {2}- .+\n)+)/m)?.[1] ?? "";
    for (const [, alias] of list.matchAll(/^ {2}- (.+)$/gm))
      aliases.set(
        alias.replace(/^["']|["']$/g, "").replace(/^\//, ""),
        permalink,
      );
  }
});

test("published files are clean", () => {
  const files = walk(root);
  assert.deepEqual(
    files.filter((name) => /(^|\/)(\.DS_Store|\.gitkeep)$/.test(name)),
    [],
    "Finder metadata or repository placeholders were published.",
  );
  const rejected = [...pages].filter(([, page]) =>
    page.source.includes("ZgotmplZ"),
  );
  assert.deepEqual(
    rejected.map(([name]) => name),
    [],
    "Template URLs were rejected.",
  );
});

test("CNAME, .well-known, and shared assets are unchanged", () => {
  assert.ok(
    sameBytes(path.join(root, "CNAME"), path.join(repo, "CNAME")),
    "CNAME changed.",
  );
  for (const dir of [".well-known", "assets/images"]) {
    for (const name of walk(path.join(repo, dir))) {
      if (/(^|\/)(\.DS_Store|\.gitkeep)$/.test(name)) continue;
      const file = path.posix.join(dir, name);
      assert.ok(sameBytes(path.join(root, file), path.join(repo, file)), file);
    }
  }
  const publication = fs
    .readFileSync(
      path.join(root, ".well-known/site.standard.publication"),
      "utf8",
    )
    .trim();
  assert.equal(
    publication,
    home.discovery["site.standard.publication"],
    "Publication verification file is wrong.",
  );
});

test("design tokens are published at a fixed URL for other sites", () => {
  const css = fs.readFileSync(path.join(root, "assets/tokens.css"), "utf8");
  for (const name of ["surface", "ink", "ink-muted", "primary", "on-primary"])
    assert.ok(css.includes(`--${name}:`), `--${name} is missing.`);
  assert.match(css, /\[data-theme="?dark"?\]/, "Dark theme is missing.");
  assert.match(
    css,
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme\]\)/,
    "Dark theme for pages without data-theme is missing.",
  );
});

test("internal links resolve", () => {
  const failures = [];
  for (const [name, page] of pages) {
    for (const link of page.links) {
      let url;
      try {
        // Resolve relative links against the page, as a browser would.
        url = new URL(link, new URL(name, origin + "/"));
      } catch {
        continue;
      }
      if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin)
        continue;
      if (!fs.existsSync(path.join(root, outputFile(url.href))))
        failures.push(`${name}: missing target ${link}`);
    }
  }
  assert.deepEqual(failures, []);
});

test("pagination lists every post once", () => {
  const all = [...home.postLinks];
  assert.equal(home.postLinks.length, Math.min(10, posts.size));
  for (let number = 2; number <= Math.ceil(posts.size / 10); number++) {
    const page = pages.get(`page/${number}/index.html`);
    assert.ok(page, `Missing page ${number}`);
    assert.equal(
      page.postLinks.length,
      Math.min(10, posts.size - 10 * (number - 1)),
    );
    all.push(...page.postLinks);
  }
  assert.deepEqual([...all].sort(), [...posts.keys()].sort());
});

test("posts have AT Protocol discovery links", () => {
  for (const [permalink, { atUri }] of posts) {
    const page = pages.get(outputFile(permalink));
    assert.ok(page, `Missing post ${permalink}`);
    if (atUri)
      assert.equal(page.discovery["site.standard.document"], atUri, permalink);
    assert.match(
      page.discovery["site.standard.publication"] ?? "",
      /^at:\/\//,
      permalink,
    );
  }
});

test("bundle resources are published with their posts", () => {
  for (const { name } of posts.values()) {
    const bundle = path.join(repo, "content/posts", name);
    for (const resource of fs.readdirSync(bundle)) {
      if (resource === "index.md" || resource === ".DS_Store") continue;
      const published = path.join(root, "posts", name, resource);
      assert.ok(
        fs.existsSync(published) &&
          sameBytes(published, path.join(bundle, resource)),
        published,
      );
    }
  }
});

test("legacy URLs redirect to their posts", () => {
  // URLs published by Jekyll, its redirect_from pages, and Sequoia records.
  const legacy = fs
    .readFileSync(
      path.join(import.meta.dirname, "fixtures/legacy-urls.txt"),
      "utf8",
    )
    .split("\n")
    .filter(Boolean);
  for (const url of legacy)
    assert.ok(
      aliases.has(url.replace(/^\//, "")),
      `Missing legacy alias: ${url}`,
    );
  for (const [alias, permalink] of aliases) {
    const page = pages.get(alias);
    assert.ok(page?.refresh, `Missing redirect: ${alias}`);
    assert.ok(
      page.refresh.endsWith(origin + permalink),
      `Wrong redirect: ${alias}`,
    );
  }
});

test("Atom feed has the latest posts", () => {
  const feed = path.join(root, "feed.xml");
  assert.equal(xmlTexts(feed, "entry").length, 10, "Expected 10 entries.");
  assert.ok(
    xmlTexts(feed, "content")[0]?.includes("<"),
    "Feed content is double-escaped.",
  );
});

test("sitemap lists every post", () => {
  const locations = new Set(xmlTexts(path.join(root, "sitemap.xml"), "loc"));
  for (const permalink of posts.keys())
    assert.ok(
      locations.has(origin + permalink),
      `Post missing from sitemap: ${permalink}`,
    );
});

const readJson = (name) =>
  JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));

test("tag pages list every tagged post", () => {
  const { tags, pages: tagged } = readJson("data/tags.json");
  const byUrl = new Map(tagged.map((page) => [page.url, page]));
  for (const [permalink, { tags: expected }] of posts) {
    assert.ok(expected.length, `${permalink}: no tags`);
    const page = byUrl.get(permalink);
    assert.ok(page?.title, `Post missing from tags.json: ${permalink}`);
    assert.equal(page.markdown, `${permalink}index.md`, permalink);
    assert.deepEqual(
      tags
        .filter((tag) => tag.pages.includes(permalink))
        .map((tag) => tag.name),
      expected,
      permalink,
    );
  }
  assert.ok(pages.get("tags/index.html"), "Missing tags page.");
  for (const { name, url, count, pages: urls } of tags) {
    assert.equal(count, urls.length, name);
    for (const page of urls)
      assert.ok(byUrl.has(page), `${name}: ${page} missing from pages`);
    const term = pages.get(outputFile(url));
    assert.ok(term, `Missing tag page: ${url}`);
    assert.deepEqual(
      term.postLinks,
      urls,
      `Tag page lists different posts: ${url}`,
    );
  }
});

test("posts publish their Markdown", () => {
  for (const [permalink, { title }] of posts) {
    const html = pages.get(outputFile(permalink));
    assert.equal(html.markdown, `${permalink}index.md`, permalink);
    const markdown = fs.readFileSync(
      path.join(root, outputFile(html.markdown)),
      "utf8",
    );
    assert.match(markdown, /^---\n[^]*?\n---\n\n# /, permalink);
    assert.ok(markdown.includes(`url: ${origin}${permalink}\n`), permalink);
    assert.ok(markdown.includes(`# ${title}`), permalink);
    assert.doesNotMatch(markdown, /\{\{[<%]/, `${permalink}: shortcode`);
  }
});

test("archived articles keep their URLs and publish their Markdown", () => {
  const { pages: tagged } = readJson("data/tags.json");
  const archiveDir = path.join(repo, "content/archive");
  const names = fs
    .readdirSync(archiveDir)
    .filter((name) => name.endsWith(".md") && name !== "_index.md");
  assert.ok(names.length, "No archived articles.");
  for (const name of names) {
    const front = fs
      .readFileSync(path.join(archiveDir, name), "utf8")
      .split("---", 3)[1];
    const title = front.match(/^title: (.+)$/m)[1];
    // CodeProject-era URLs; Markdown is published beside the HTML.
    const permalink = `/archive/codeproject/${path.basename(name, ".md")}.html`;
    const source = permalink.replace(/\.html$/, ".md");
    const html = pages.get(outputFile(permalink));
    assert.ok(html, `Missing archived article: ${permalink}`);
    assert.equal(html.canonical, origin + permalink);
    assert.equal(html.markdown, source, permalink);
    assert.equal(
      tagged.find((page) => page.url === permalink)?.markdown,
      source,
      `${permalink}: tags.json`,
    );
    const markdown = fs.readFileSync(
      path.join(root, outputFile(source)),
      "utf8",
    );
    assert.match(markdown, /^---\n[^]*?\n---\n\n# /, source);
    assert.ok(markdown.includes(`url: ${origin}${permalink}\n`), source);
    assert.ok(markdown.includes(`# ${title}`), source);
    assert.doesNotMatch(markdown, /\{\{[<%]/, `${source}: shortcode`);
  }
});

test("search index finds every post", () => {
  const { options, index } = readJson("data/search-index.json");
  const search = MiniSearch.loadJS(index, options);
  for (const [permalink, { title }] of posts) {
    const results = search.search(title).slice(0, 5);
    const result = results.find((result) => result.url === permalink);
    assert.ok(result, `Searching for its title doesn't find ${permalink}`);
    assert.equal(result.markdown, `${permalink}index.md`, permalink);
  }

  // Post text is indexed, not just titles and summaries.
  const inText = search.search("FETCH_HEAD", { fields: ["content"] });
  assert.ok(inText.some(({ id }) => id === "/posts/git-sync/"));

  // Every word must match: "git sync" finds only posts that both words find.
  const urls = (query) => new Set(search.search(query).map(({ id }) => id));
  const both = urls("git sync");
  assert.ok(both.size > 0, "Nothing matches both git and sync.");
  assert.ok(both.isSubsetOf(urls("git")) && both.isSubsetOf(urls("sync")));
  assert.ok(both.size < urls("git").size, "More words don't narrow results.");
});

test("WebMCP scripts are published with their integrity", () => {
  const integrity = (url) =>
    "sha256-" +
    crypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join(root, outputFile(url))))
      .digest("base64");
  const polyfill = fs.readFileSync(
    path.join(repo, "node_modules/@w3c/webmcp-polyfill/dist/polyfill.js"),
  );
  for (const name of ["index.html", outputFile([...posts.keys()][0])]) {
    const scripts = pages.get(name).webmcp;
    assert.ok(scripts, `${name}: missing #webmcp-scripts`);
    const { polyfill: shim, tools } = scripts;
    assert.match(shim.src, /\/webmcp-polyfill\.[0-9a-f]+\.js$/);
    assert.match(tools.src, /\/webmcp\.[0-9a-f]+\.js$/);
    for (const script of [shim, tools])
      assert.equal(script.integrity, integrity(script.src), script.src);
    assert.ok(
      fs.readFileSync(path.join(root, outputFile(shim.src))).equals(polyfill),
      "Published polyfill differs from node_modules.",
    );
    assert.equal(
      tools.data.minisearchIntegrity,
      integrity(tools.data.minisearch),
    );
    for (const url of [tools.data.tags, tools.data.searchIndex])
      assert.ok(
        fs.existsSync(path.join(root, outputFile(url))),
        `${name}: missing ${url}`,
      );
  }
});

test("search page renders results from its template", () => {
  const html = fs.readFileSync(path.join(root, "search/index.html"), "utf8");
  const attrs = {};
  new Parser({
    onopentag(tag, attributes) {
      if (attributes.id) attrs[attributes.id] = { tag, ...attributes };
    },
  }).end(html);
  assert.equal(attrs["search-query"]?.name, "q");
  assert.ok("data-pending" in (attrs["search-results"] ?? {}));
  const status = attrs["search-status"];
  for (const key of ["data-none", "data-one", "data-many"])
    assert.match(status?.[key] ?? "", /__query__/, key);
  assert.match(status["data-many"], /__count__/);
  assert.match(html, /<meta name=robots content="?noindex/);

  // The search Worker and search-page.js render items from this template.
  const item = itemTemplate(html);
  assert.ok(item, "Missing <template id=search-result>.");
  for (const name of ["title", "url", "date", "summary"])
    assert.ok(item.includes(`__${name}__`), `Template lacks __${name}__.`);

  const { options, index } = readJson("data/search-index.json");
  const engine = MiniSearch.loadJS(index, options);
  const [permalink, { title }] = [...posts][0];
  const results = search(engine, title, 50);
  const messages = {
    none: status["data-none"],
    one: status["data-one"],
    many: status["data-many"],
  };
  const { items, status: text } = render({ item, messages }, title, results);
  assert.ok(
    items.includes(`href=${permalink}`) ||
      items.includes(`href="${permalink}"`),
  );
  assert.ok(!/__[a-z]+__/i.test(items), "Unfilled placeholder in results.");
  assert.ok(results[0].dateText, "Search index lacks dateText.");
  assert.ok(items.includes(results[0].dateText));
  assert.match(text, new RegExp(`^${results.length} posts? match`));

  const none = render({ item, messages }, "<b>&", []);
  assert.equal(none.items, "");
  assert.ok(none.status.includes("&lt;b&gt;&amp;"), "Query isn't escaped.");
});

test("header search submits to the search page", () => {
  const form = [];
  new Parser({
    onopentag(_, attributes) {
      if (attributes.id === "header-search-form") form.push(attributes);
      if (attributes.id === "header-search-input") form.push(attributes);
    },
  }).end(pages.get("index.html").source);
  assert.equal(form[0]?.action, "/search/");
  assert.equal(form[0]?.method, "get");
  assert.equal(form[1]?.name, "q");
});

test("search Worker uses the site's MiniSearch version", () => {
  const read = (file) =>
    JSON.parse(fs.readFileSync(path.join(repo, file), "utf8"));
  assert.equal(
    read("worker/package.json").dependencies.minisearch,
    read("package.json").devDependencies.minisearch,
  );
});
