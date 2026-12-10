/**
 * schema.org builders.
 *
 * v1 shipped a `Person` block on the home page and a `BlogPosting` on most
 * posts, and nothing else. There was no `WebSite` (so no sitelinks search
 * box), no `BreadcrumbList` (so posts had no trail in results) and no
 * `CollectionPage` on the blog index.
 */
export const SITE_URL = 'https://www.salmanwnl.in';
export const AUTHOR_NAME = 'Salman Ansari';
export const AUTHOR_GITHUB = 'https://github.com/salmanwnl44';
export const AUTHOR_LINKEDIN = 'https://www.linkedin.com/in/salmanwnl/';

type Json = Record<string, unknown>;

const abs = (path: string): string => new URL(path.replace(/^\.\//, '/'), SITE_URL).href;

/** v1's Person block, kept field-for-field, plus the image and a stable @id. */
export function person(): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': `${SITE_URL}/#person`,
    name: AUTHOR_NAME,
    jobTitle: 'Software Developer',
    email: 'mailto:salmanwnl4@gmail.com',
    url: AUTHOR_GITHUB,
    image: abs('/og/default.png'),
    alumniOf: {
      '@type': 'CollegeOrUniversity',
      name: 'Birla Institute of Technology, Mesra',
    },
    sameAs: [AUTHOR_GITHUB, AUTHOR_LINKEDIN],
  };
}

export function website(): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    url: `${SITE_URL}/`,
    name: AUTHOR_NAME,
    description:
      'Portfolio of Salman Ansari — AI, computer vision and systems software. Creator of Yavin, Connduit and Scarif.',
    inLanguage: 'en',
    publisher: { '@id': `${SITE_URL}/#person` },
  };
}

export function breadcrumbs(trail: { name: string; path: string }[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: abs(item.path),
    })),
  };
}

export interface BlogPostingInput {
  headline: string;
  description: string;
  slug: string;
  datePublished: string | null;
  image: string | null;
  keywords: string | null;
}

export function blogPosting(input: BlogPostingInput): Json {
  const node: Json = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': abs(`/${input.slug}#post`),
    headline: input.headline,
    description: input.description,
    url: abs(`/${input.slug}`),
    mainEntityOfPage: { '@type': 'WebPage', '@id': abs(`/${input.slug}`) },
    image: abs(input.image ?? '/og/default.png'),
    author: { '@id': `${SITE_URL}/#person` },
    publisher: { '@id': `${SITE_URL}/#person` },
    isPartOf: { '@id': `${SITE_URL}/#website` },
    inLanguage: 'en',
  };
  // One v1 post (blog-sandboxing-test-runs) carries no publish date at all.
  // Emitting `datePublished: null` is worse than omitting the property.
  if (input.datePublished) {
    node.datePublished = input.datePublished;
    node.dateModified = input.datePublished;
  }
  if (input.keywords) node.keywords = input.keywords;
  return node;
}

export function collectionPage(
  name: string,
  description: string,
  path: string,
  items: { name: string; path: string }[],
): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': abs(`${path}#collection`),
    name,
    description,
    url: abs(path),
    isPartOf: { '@id': `${SITE_URL}/#website` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: items.length,
      itemListElement: items.map((item, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: item.name,
        url: abs(item.path),
      })),
    },
  };
}
