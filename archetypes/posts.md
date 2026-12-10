---
title: {{ .File.ContentBaseName | humanize | title }}
date: {{ .Date }}
draft: true
summary: >
  TODO: one or two sentences for the home page and feeds.
# image: /posts/{{ .File.ContentBaseName }}/cover.jpg
{{- $tags := slice }}{{ range $name, $_ := site.Taxonomies.tags }}{{ $tags = $tags | append $name }}{{ end }}
# Tags in use: {{ delimit $tags ", " }}
tags: []
---
