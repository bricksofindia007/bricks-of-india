// The Instagram link-in-bio page (/ig). One tile per post, newest first. Each tile's link carries that post's own
// tracking tag, so a visit can be counted per post: utm_source=instagram, utm_medium=social, utm_campaign=ig_bio,
// utm_content=<post id>. Tiles come from src/content/ig-bio-posts.json; nothing here reads a database.

export const IG_BIO_TAGS = {
  utm_source: 'instagram',
  utm_medium: 'social',
  utm_campaign: 'ig_bio',
} as const;

export type IgBioPost = {
  /** The post id used as utm_content. Letters, digits and hyphens only. */
  id: string;
  /** Tile title, as written for the page. */
  title: string;
  /** Image path under /public, starting with a slash. */
  image: string;
  /** Site path the tile links to, starting with a slash (for example /sets/10305-lions-castle). */
  sitePath: string;
  /** Date the post went out, YYYY-MM-DD. Used to sort tiles newest first. */
  postedAt: string;
};

export type IgBioTile = { id: string; title: string; image: string; href: string; postedAt: string };

const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The tile link for one post: its site path with the four tags, utm_content set to the post id. */
export function igBioHref(sitePath: string, postId: string): string {
  if (!sitePath.startsWith('/') || sitePath.startsWith('//')) throw new Error(`ig-bio: site path must start with one slash: ${sitePath}`);
  if (!ID_RE.test(postId)) throw new Error(`ig-bio: post id is not a plain id: ${postId}`);
  const p = new URLSearchParams({ ...IG_BIO_TAGS, utm_content: postId });
  const [path, existing] = sitePath.split('?', 2);
  const query = existing ? `${existing}&${p.toString()}` : p.toString();
  return `${path}?${query}`;
}

/** Checks one post entry. Returns the list of problems (empty when the entry is usable). */
export function igBioProblems(post: Partial<IgBioPost>): string[] {
  const out: string[] = [];
  if (!post.id || !ID_RE.test(post.id)) out.push(`id "${post.id ?? ''}" is not a plain id`);
  if (!post.title || !post.title.trim()) out.push('title is empty');
  if (!post.image || !post.image.startsWith('/')) out.push('image must be a path starting with a slash');
  if (!post.sitePath || !post.sitePath.startsWith('/') || post.sitePath.startsWith('//')) out.push('sitePath must start with one slash');
  if (!post.postedAt || !DATE_RE.test(post.postedAt)) out.push('postedAt must be YYYY-MM-DD');
  return out;
}

/** Tiles for the page: entries with problems are left out, the rest sorted newest first, each with its tagged link. */
export function igBioTiles(posts: IgBioPost[]): IgBioTile[] {
  return posts
    .filter((p) => igBioProblems(p).length === 0)
    .slice()
    .sort((a, b) => (a.postedAt < b.postedAt ? 1 : a.postedAt > b.postedAt ? -1 : 0))
    .map((p) => ({ id: p.id, title: p.title, image: p.image, href: igBioHref(p.sitePath, p.id), postedAt: p.postedAt }));
}
