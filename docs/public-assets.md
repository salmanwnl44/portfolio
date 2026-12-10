# Static assets served as-is

These are v1 originals, copied (not moved -- `assets/` is untouched until
cutover) so the ported pages resolve the `./assets/...` paths their markup
carries verbatim from v1.

**Not optimised yet.** PR 5 builds the AVIF/WebP pipeline in `src/assets/`
with `Figure.astro` and `Avatar.astro`. Swapping these raw `<img>` tags over to
those components is a follow-up: doing it inside the page port would have made
the port impossible to verify as a byte-for-byte copy of v1.

Deliberately absent:

| v1 file | Why |
|---|---|
| `portrait.jpg` (607 KB) | Only ever referenced as v1's `og:image`, and as a *relative* path, which is why social cards are broken. PR 7 owns the fix. |
| `portrait-color.jpg` (548 KB) | Referenced by nothing in any page, stylesheet or script. |
| `main.js`, `styles.css` | Replaced by the v2 build. |
