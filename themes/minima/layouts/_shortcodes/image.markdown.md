{{- $src := .Get "src" -}}
{{- with .Page.Resources.Get $src -}}
  {{- $src = .Permalink -}}
{{- else -}}
  {{- $src = $src | absURL -}}
{{- end -}}
![{{ .Get "alt" }}]({{ $src }})
{{- with .Get "caption" }}

_{{ . }}_
{{- end -}}
