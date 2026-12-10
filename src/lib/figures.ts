/**
 * Build the `<picture>` markup for a blog figure as an HTML string.
 *
 * The blog bodies are raw HTML partials copied byte-for-byte out of v1 and
 * injected with `set:html`, so they cannot host an Astro component -- which
 * is why the figures could not simply use `Figure.astro`. This produces the
 * same markup that component does, so it can be substituted into the partial
 * before injection.
 *
 * The encoder settings are imported from one place rather than copied, so the
 * two paths cannot drift apart.
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

/** Must match src/components/Figure.astro. See docs/images.md for the
 *  measurements behind each value. */
export const AVIF_QUALITY = 50;
export const WEBP_QUALITY = 74;
export const JPEG_QUALITY = 76;
export const DEFAULT_SIZES = '(max-width: 760px) calc(100vw - 50px), 664px';

export interface FigureImgAttrs {
  alt: string;
  width: number;
  height: number;
  /** v1 marked all but one figure lazy; whatever it said is preserved. */
  loading?: string | null;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function renderPictureHtml(
  src: ImageMetadata,
  attrs: FigureImgAttrs,
  sizes: string = DEFAULT_SIZES,
): Promise<string> {
  // The intrinsic width is the largest useful variant: a 664 CSS px figure at
  // 2x wants 1328px and no source here is that wide, so intrinsic *is* the
  // retina variant. Half of it serves 1x phones. Never upscale.
  const widths = [...new Set([Math.round(src.width / 2), src.width])]
    .filter((w) => w > 0 && w <= src.width)
    .sort((a, b) => a - b);

  const [avif, webp, fallback] = await Promise.all([
    getImage({ src, widths, sizes, format: 'avif', quality: AVIF_QUALITY }),
    getImage({ src, widths, sizes, format: 'webp', quality: WEBP_QUALITY }),
    getImage({ src, widths, sizes, format: 'jpeg', quality: JPEG_QUALITY }),
  ]);

  const loading = attrs.loading ?? 'lazy';
  const priority = loading === 'eager' ? ' fetchpriority="high"' : '';

  return (
    '<picture style="display: contents">' +
    `<source type="image/avif" srcset="${escapeAttr(avif.srcSet.attribute)}" sizes="${escapeAttr(sizes)}">` +
    `<source type="image/webp" srcset="${escapeAttr(webp.srcSet.attribute)}" sizes="${escapeAttr(sizes)}">` +
    `<img src="${escapeAttr(fallback.src)}"` +
    ` srcset="${escapeAttr(fallback.srcSet.attribute)}"` +
    ` sizes="${escapeAttr(sizes)}"` +
    ` alt="${escapeAttr(attrs.alt)}"` +
    ` width="${attrs.width}" height="${attrs.height}"` +
    ` loading="${escapeAttr(loading)}" decoding="async"${priority}>` +
    '</picture>'
  );
}
