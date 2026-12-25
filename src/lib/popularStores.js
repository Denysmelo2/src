// "Popular stores" on the landing page (handover 25/12/2026): links to 24
// of the public store pages (/cashback/:slug). The best-known UK stores in
// a fixed order, chosen from the stores with a page on 25/12/2026, kept
// only while they still have one (the public-best-route list), so no link
// leads to a 404. Favourites and searches were too few to rank by.

/** In order; more than 24, so a few can drop out of the list. */
export const POPULAR_SLUGS = [
  'boots', 'argos', 'currys', 'asos', 'marks-and-spencer', 'nike',
  'adidas', 'john-lewis-and-partners', 'sainsburys', 'tesco', 'asda', 'jd-sports',
  'h-and-m', 'ebay', 'expedia', 'hotelscom', 'deliveroo', 'just-eat',
  'airbnb', 'lookfantastic', 'samsung', 'dunelm', 'b-and-q', 'sports-direct',
  'new-look', 'river-island', 'holland-and-barrett', 'the-body-shop', 'sephora', 'selfridges',
  'lego', 'trainline', 'aocom', 'halfords', 'primark', 'morrisons',
];

export const POPULAR_MAX = 24;

/**
 * The stores to link: POPULAR_SLUGS in order, only those in `list` (the
 * stores with a page: [{ slug, name }]), at most `max`. -> [{ slug, name }]
 */
export function pickPopular(list, max = POPULAR_MAX) {
  const bySlug = new Map((list || []).filter((s) => s && s.slug && s.name).map((s) => [s.slug, s]));
  const out = [];
  for (const slug of POPULAR_SLUGS) {
    const s = bySlug.get(slug);
    if (s) out.push({ slug, name: s.name });
    if (out.length >= max) break;
  }
  return out;
}
