// Build a MiniSearch index from data/search.json in the built site (public/ or $SITE_OUTPUT).
// Writes data/search-index.json: { options, index }. Load it with the same MiniSearch version:
//   MiniSearch.loadJS(data.index, data.options)
// The index stores root-relative paths, such as /posts/git-sync/, not full URLs, so results
// stay correct on any host; resolve them against the page's origin.
import fs from "node:fs";
import path from "node:path";
import MiniSearch from "minisearch";

const repo = path.resolve(import.meta.dirname, "..");
const root = path.resolve(repo, process.env.SITE_OUTPUT ?? "public");
const source = path.join(root, "data/search.json");
const target = path.join(root, "data/search-index.json");

export const options = {
  idField: "url",
  // Arrays such as tags are indexed by the default tokenizer as comma-separated text.
  fields: ["title", "tags", "summary", "content"],
  storeFields: [
    "title",
    "url",
    "markdown",
    "date",
    "dateText",
    "summary",
    "tags",
  ],
  searchOptions: {
    boost: { title: 3, tags: 2, summary: 1.5 },
    prefix: true,
    fuzzy: 0.2,
    // Every word must match, so more words narrow the results.
    combineWith: "AND",
  },
};

const toPath = (url) => url && new URL(url).pathname;
const { pages } = JSON.parse(fs.readFileSync(source, "utf8"));
const search = new MiniSearch(options);
search.addAll(
  pages.map((page) => ({
    ...page,
    url: toPath(page.url),
    markdown: toPath(page.markdown),
  })),
);

fs.writeFileSync(target, JSON.stringify({ options, index: search.toJSON() }));
console.log(
  `Indexed ${pages.length} pages in ${path.relative(repo, target)} (${fs.statSync(target).size} bytes)`,
);
