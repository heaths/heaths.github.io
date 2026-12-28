# Agent Instructions

Personal blog at [heaths.dev](https://heaths.dev), built with [Hugo](https://gohugo.io) and the local `themes/minima` theme (ported from Jekyll Minima 2.5.2).

Keep this file concise and written for agents: rules and facts only, no prose.

| Path                  | Notes                                                                    |
| --------------------- | ------------------------------------------------------------------------ |
| `content/posts/`      | Page bundles: `<slug>/index.md` plus the post's images.                  |
| `archetypes/posts.md` | Front matter template for `hugo new content posts/<slug>/index.md`.      |
| `assets/`             | Shared images and Sequoia scripts, published at `/assets/`.              |
| `static/`             | Site-root files: favicons copied unchanged from the design system.       |
| `.well-known/`        | AT Protocol verification files; keep their public URLs and bytes stable. |

Don't edit vendored files unless the repository owner explicitly asks, even to fix CI or review comments: `assets/scripts/sequoia-*.js` (Sequoia) and `themes/minima/assets/css/tokens.css` (generated from the design system's `tokens.json`: `npm run tokens -- <tokens.json>`).

Every build must publish `/assets/tokens.css` (tokens plus the dark fallback, from `_partials/stylesheet.html`): other sites, such as forgeinbox.heaths.dev, link to it. Never remove, fingerprint, or move it, even though no page here uses it; `npm test` checks it. Don't remove or rename tokens without checking those sites.

## Posts

To write a post, use the `new-post` skill. Posts publish at `/posts/<slug>/`. Reference bundle images by filename and give them a shadow: `{{< image src="cover.jpg" alt="Alt" class="shadow-md" >}}`; add `webp="cover.webp"` when a WebP version exists. Use `image-grid` for galleries. Link to other posts as `../other-slug/index.md`. The build fails on posts that break the rules below.

### Image shadows

The `image` shortcode always adds `post-image` (block, centered, `radius-md` corners) and appends `class`. Add one `shadow-*` class (tokens in `tokens.css`, classes in `site.css`); don't write `post-image` yourself. Size it to the image as rendered (the content column is 800px; check pixels with `sips -g pixelWidth -g pixelHeight`):

| Image                                                                            | Class       |
| -------------------------------------------------------------------------------- | ----------- |
| Rendered width under 320px: headshots, avatars, thumbnails, `align-right` floats | `shadow-sm` |
| 320px and wider: photos, screenshots, covers in the post body                    | `shadow-md` |
| Transparent background (PNG/SVG/WebP with see-through edges), logos, badges      | none        |
| Floating layers only (menus, dialogs, a lightbox); never an image in the body    | `shadow-lg` |

- One class per image. Don't add a border or stack shadows.
- `hasAlpha: yes` doesn't mean transparent; check the corner pixels.
- `image-grid` images get no shadow.
- Captions: add `caption="…"` (Markdown allowed) to the `image` shortcode. It wraps the image in `<figure class="figure">` with a `<figcaption>` (`text-small`, `ink-muted`, centered). Keep the `shadow-*` class on the image, never the figure, so the caption sits outside the shadow.

```yaml
title: My Post Title
date: 2025-01-15T10:00:00-08:00
summary: >
  One or two sentences for the home page and feeds.
image: /posts/my-post-title/cover.jpg
tags: [git, tip]
```

- `tags`: required, lowercase. Reuse tags already in use (`hugo new` lists them) and don't add near-duplicates: use `tip`, `rustlang`, `azure-sdk`, and `wsl`, not `tips`, `rust`, `azuresdk`, or `wsl2`. Don't use `general`. There are no categories.
- `summary`: required, as a folded or literal string.
- `image`: optional; the published path of a bundle file, `/posts/<slug>/<file>`.
- `aliases`: old URLs that redirect here. Never remove any. Keep the first one first; it's the Atom entry ID. `bin/fixtures/legacy-urls.txt` lists the URLs `npm test` requires.
- `atUri`: never modify.

## Tags, agent data, and WebMCP

- Tag pages are Hugo taxonomy pages at `/tags/` and `/tags/<tag>/`. Templates use `.GetTerms "tags"`, a term's `.Pages`, and `site.Taxonomies.tags`.
- `npm run build` publishes `/data/tags.json` and `/data/search-index.json` (MiniSearch, written by `bin/build-search-index.mjs` from Hugo's `/data/search.json`, which is also published but only used as the index's input; don't read it elsewhere). `minisearch` is pinned exactly, in `package.json` and `worker/package.json` alike, because whatever loads the index must use the same version. The data files store root-relative paths; resolve them against the page's origin.
- Each post also publishes its Markdown at `/posts/<slug>/index.md` (`page.markdown.md`). Archived articles in `content/archive/` publish at `/archive/codeproject/<name>.html` and `<name>.md` through `permalinks` and `uglyURLs` in `hugo.yaml`; don't give them a `url`, which makes both formats write the same file. Use a page's `markdown` field, not a path guess. A shortcode used in posts needs a `_shortcodes/<name>.markdown.md` variant that renders Markdown.
- WebMCP: `_partials/webmcp.html` loads the polyfill only where the browser has no `document.modelContext`, then `themes/minima/assets/js/webmcp.js`, which registers read-only tools (`list_tags`, `list_posts`, `get_markdown`, `search`) with `document.modelContext.registerTool`. Don't check `navigator` or `document` for WebMCP support; the polyfill provides `document.modelContext`. Mark new tools `readOnlyHint` when they change nothing, and validate their inputs.
- The polyfill is mounted from `node_modules/@w3c/webmcp-polyfill` in `hugo.yaml` and pinned exactly; never copy it into the repository. `search` calls the Worker's `/api/search`, or where that isn't deployed, loads the MiniSearch bundle (`js/minisearch.js`) and `/data/search-index.json` the first time it runs.

## Search

- `/search/?q=…` is `content/search.md` with `layouts/search.html`. The Cloudflare Worker in `worker/` (routes `heaths.dev/search/*` and `heaths.dev/api/*`, in front of GitHub Pages) fills `#search-results` and `#search-status` with HTMLRewriter and removes `data-pending`; elsewhere, such as locally, `js/search-page.js` does it in the browser.
- Result markup comes only from `_partials/post-list-item.html`, through `<template id="search-result">` and its `__title__`, `__url__`, `__date__`, and `__summary__` placeholders; status text only from `#search-status`'s `data-none`, `data-one`, and `data-many`. Don't write result HTML in JavaScript.
- `themes/minima/assets/js/site-search.js` holds the ranking and rendering that the Worker, the search page, and WebMCP share; keep it free of DOM and Workers APIs.
- Workers Caching (`cache` in `worker/wrangler.jsonc`, not the Cache API) caches each URL, query string included, for `max-age=600` with a body ETag. Its cache is per Worker version, so a deploy empties it. Keep observability off: request logs would keep queries, which `content/privacy-policy.md` says aren't saved.
- `.github/workflows/worker.yml` bundles the Worker on pull requests and deploys it from `main` and after each successful site deploy, so search sees new posts. Deploys use the repository variable `CLOUDFLARE_ACCOUNT_ID` and the `cloudflare` environment's secret `CLOUDFLARE_API_TOKEN`. Locally, `npm run dev` runs both `dev:site` (builds, then `hugo server` on port 4000, which also serves the built `search-index.json`; restart it to refresh the index) and `dev:worker` (port 8787; run `npm ci --prefix worker` first). Ctrl+C stops both.

## ATProto publishing

`.github/workflows/sequoia.yml` runs `sequoia publish` from pull requests, before merge; the site doesn't need to be live because Bluesky renders the card from PDS records.

- Triggers: `pull_request` (`opened`, `synchronize`, `reopened`, `auto_merge_enabled`), `workflow_run` of `hugo.yml` (`Deploy Hugo site to Pages`; only the copy on `main` runs), and `workflow_dispatch` with `dry-run` (default `true`).
- `resolve`: finds the pull request and runs `sequoia publish --dry-run` with placeholder credentials (dry runs never sign in). Pending detection greps the CLI output for `Nothing to publish` and `Dry run complete`; recheck both strings when upgrading `sequoia-cli`.
- `atproto`: the required status check in the `Require checks` ruleset; fails while any post is unpublished. It must never be skipped on a run whose checks attach to a pull request head, because a skipped required check passes.
- `publish`: only when the pull request is open, not from a fork, authored by the repository owner, has auto-merge enabled, and `build` succeeded on its current head (or a manual run with `dry-run` off). Uses environment `atproto`: variable `ATP_IDENTIFIER` and secret `ATP_APP_PASSWORD`. Uploads the diff of `.sequoia-state.json` and `content/posts` as artifact `sequoia-patch`, even after a partial failure.
- `commit`: applies the patch and pushes to the pull request branch using a GitHub App token (repository variable `BOT_APP_CLIENT_ID`, secret `BOT_APP_PRIVATE_KEY`) so the push triggers checks; `GITHUB_TOKEN` pushes don't. Never force-pushes.
- Concurrency: runs that can publish are serialized per branch and never cancelled, so PDS records are always committed to state before the next run checks it. Losing a state update would create duplicate records and Bluesky posts.
- `sequoia publish` writes `atUri` into a new post's front matter, which `themes/minima/layouts/_partials/head.html` renders as the `site.standard.document` link tag. Don't hand-edit `.sequoia-state.json`.

## Commits

Don't stage or commit unless asked. Before committing, make sure every `content/posts/*/index.md` has a `summary`. If one is missing, write one or two sentences from the post and add it before `tags`. Do that before the final checks.

## Final checks

Once all other work is done (implementation, content, docs, and functional verification), run the `check-spelling`, `lint`, then `format` skills (in `.claude/skills/`, mirrored at `.github/skills/`). Run them only on modified files and honor user exclusions. Don't run them mid-task or rerun passing checks on unchanged files, including before committing. After a fix, recheck only the affected files with that tool, and rerun only the affected functional verification.

## Building

Requires Hugo and Node.js (`npm ci`). Use `npm run dev` to preview. `npm test` runs the production build plus the `node:test` checks in `bin/check-site.test.mjs`.
