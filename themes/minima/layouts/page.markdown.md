{{- /* Markdown for agents: front matter, title, then the source with shortcodes rendered as Markdown. */ -}}
{{- $data := partial "page-data.html" . -}}
---
{{ transform.Remarshal "yaml" (dict
  "title" $data.title
  "url" $data.url
  "date" ($data.date | default "")
  "summary" $data.summary
  "tags" $data.tags
) | strings.TrimSpace }}
---

# {{ .Title }}

{{ .RenderShortcodes | strings.TrimSpace }}
