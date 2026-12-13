// Fills /search/?q=… results in the browser wherever the search Worker didn't: it
// removes data-pending from #search-results when it renders them on the server.
import MiniSearch from "minisearch";
import { render, search } from "./site-search.js";

const { searchIndex } = document.currentScript.dataset;

async function run() {
  const results = document.getElementById("search-results");
  const query = new URLSearchParams(location.search).get("q")?.trim();
  if (!results.hasAttribute("data-pending") || !query) return;
  document.getElementById("search-query").value = query;

  const response = await fetch(searchIndex);
  if (!response.ok) throw new Error(`${searchIndex}: ${response.status}`);
  const { options, index } = await response.json();
  const engine = MiniSearch.loadJS(index, options);
  const status = document.getElementById("search-status");
  const { items, status: text } = render(
    {
      item: document.getElementById("search-result").innerHTML,
      messages: status.dataset,
    },
    query,
    search(engine, query, 50),
  );
  results.innerHTML = items;
  results.removeAttribute("data-pending");
  status.innerHTML = text;
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", run);
else run();
