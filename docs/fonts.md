# Vendored webfonts

Self-hosted to remove the two render-blocking third-party origins v1 used
(`fonts.googleapis.com` + `fonts.gstatic.com`), each of which cost a DNS
lookup, a TLS handshake and a blocking CSS round trip *before* a font file
was even requested.

| File | Family | Source | Licence |
|------|--------|--------|---------|
| `figtree-latin-variable.woff2` | Figtree (variable 300–900) | `@fontsource-variable/figtree` | OFL-1.1 (`figtree-OFL.txt`) |
| `jetbrains-mono-latin-variable.woff2` | JetBrains Mono (variable 100–800) | `@fontsource-variable/jetbrains-mono` | OFL-1.1 (`jetbrains-mono-OFL.txt`) |

Both are the **latin** subset only, which is all the site's content needs.

Variable rather than static weights: v1 loaded Figtree at 400/500/600/700 and
JetBrains Mono at 400/500/600 — seven files. These two cover every weight used.

## Refreshing

```bash
npm i -D @fontsource-variable/figtree @fontsource-variable/jetbrains-mono
cp node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2 \
   public/fonts/figtree-latin-variable.woff2
cp node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2 \
   public/fonts/jetbrains-mono-latin-variable.woff2
```

The packages are not runtime dependencies; the `.woff2` files are committed so
the build has no font-fetching step and the preload paths are stable.
