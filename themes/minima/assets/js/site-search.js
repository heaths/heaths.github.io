// Search shared by the /search/ page, the WebMCP search tool, and the search Worker in
// worker/, so they rank and render results the same way. Keep it free of DOM and
// Workers APIs.

const escapes = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => escapes[c]);

// Replace each __name__ in an HTML template with its HTML-escaped value.
export const fill = (template, values) =>
  template.replace(/__([a-z]+)__/gi, (match, name) =>
    name in values ? escapeHtml(values[name]) : match,
  );

// The result item markup in the search page's <template id="search-result">, from the
// page's HTML, minified or not.
export const itemTemplate = (html) =>
  html.match(
    /<template\s+id=["']?search-result["']?\s*>([\s\S]*?)<\/template>/,
  )?.[1];

// Search a MiniSearch index built by bin/build-search-index.mjs. URLs are site paths.
export function search(engine, query, limit = 10) {
  return engine
    .search(query)
    .slice(0, limit)
    .map(({ title, url, markdown, date, dateText, summary, tags, score }) => ({
      title,
      url,
      markdown,
      date,
      dateText,
      summary,
      tags,
      score: Math.round(score * 100) / 100,
    }));
}

// Render results with the search page's <template id="search-result"> markup and the
// status messages in #search-status's data-none, data-one, and data-many attributes.
export function render({ item, messages }, query, results) {
  const message =
    results.length === 0
      ? messages.none
      : results.length === 1
        ? messages.one
        : messages.many;
  return {
    status: fill(message, { query, count: results.length }),
    items: results
      .map(({ title, url, dateText, summary }) =>
        fill(item, { title, url, date: dateText, summary }),
      )
      .join(""),
  };
}
