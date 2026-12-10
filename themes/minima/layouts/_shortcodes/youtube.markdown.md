{{- $id := .Get "id" -}}
{{- if not $id }}{{ errorf "youtube requires id: %s" .Position }}{{ end -}}
[{{ .Get "title" | default "YouTube video" }}](https://www.youtube.com/watch?v={{ $id }})
