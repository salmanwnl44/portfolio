# Vendored icons

Self-hosted so the pages that use them make no cross-origin image requests.

| Source | Count | Replaces |
|---|---|---|
| [Simple Icons](https://simpleicons.org) (CC0-1.0) | 24 | 24 requests to `cdn.simpleicons.org` on the home page |
| `api.qrserver.com` | 1 | 1 request, now a static SVG |

Filenames encode the v1 URL: `cdn.simpleicons.org/rust/f74c00` -> `rust-f74c00.svg`.

The icon artwork is CC0; the brand marks remain the property of their owners
and are used here to identify the technologies, as Simple Icons intends.

The QR encodes `https://github.com/salmanwnl44` -- the same payload v1 asked
the API for. SVG rather than v1's 220x220 PNG, so it stays sharp at any size.

## Refreshing

```bash
# re-fetch an icon
curl -o public/icons/python.svg https://cdn.simpleicons.org/python
```
