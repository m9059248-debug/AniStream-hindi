import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const dist = path.join(root, 'dist');
const baseUrl = 'https://anistreamhindi.in';
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Set SUPABASE_URL and SUPABASE_ANON_KEY in GitHub Actions secrets.');
}

const slugify = value => String(value ?? '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'anime';

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function cleanDescription(value, fallback) {
  const clean = String(value || fallback)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, 200);
}

function absoluteHttpUrl(value, fallback) {
  const raw = String(value || '').trim();
  try {
    const parsed = new URL(raw, baseUrl);
    return /^https?:$/.test(parsed.protocol) ? parsed.href : fallback;
  } catch {
    return fallback;
  }
}

function replaceOrAddMeta(html, selectorRegex, replacement) {
  if (selectorRegex.test(html)) return html.replace(selectorRegex, replacement);
  return html.replace('</head>', `  ${replacement}\n</head>`);
}

function applyShareMetadata(template, { title, description, canonical, image }) {
  let page = template;

  // Remove old share tags first so the generated page has one unambiguous set.
  page = page.replace(/<meta\s+(?:property|name)=["'](?:og:[^"']+|twitter:[^"']+)["'][^>]*>\s*/gi, '');
  page = page.replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '');

  page = page.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  page = replaceOrAddMeta(
    page,
    /<meta\s+name=["']description["'][^>]*>/i,
    `<meta name="description" content="${escapeHtml(description)}">`
  );

  const shareTags = [
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="AniStream Hindi">',
    `<meta property="og:url" content="${escapeHtml(canonical)}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:image" content="${escapeHtml(image)}">`,
    `<meta property="og:image:secure_url" content="${escapeHtml(image)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:url" content="${escapeHtml(canonical)}">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
    `<meta name="twitter:image" content="${escapeHtml(image)}">`,
    `<link rel="canonical" href="${escapeHtml(canonical)}">`
  ].join('\n  ');

  page = page.replace('</head>', `  ${shareTags}\n</head>`);
  return page;
}

// Copy the website into dist before generating SEO-friendly anime routes.
const files = await fs.readdir(root, { withFileTypes: true });
await fs.mkdir(dist, { recursive: true });

for (const entry of files) {
  if (['.git', '.github', 'dist', 'node_modules', 'scripts'].includes(entry.name)) continue;

  const src = path.join(root, entry.name);
  const dst = path.join(dist, entry.name);

  if (entry.isDirectory()) {
    await fs.cp(src, dst, { recursive: true });
  } else if (entry.isFile()) {
    await fs.copyFile(src, dst);
  }
}

// thumbnail_url is the anime card/poster image used for each anime's share preview.
// banner_url is used as a fallback when a poster thumbnail is not available.
const endpoint =
  `${supabaseUrl.replace(/\/$/, '')}/rest/v1/anime` +
  '?select=anime_id,id,title,description,thumbnail_url,banner_url';

const response = await fetch(endpoint, {
  headers: {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`
  }
});

if (!response.ok) {
  throw new Error(`Supabase anime query failed (${response.status}): ${await response.text()}`);
}

const animeRows = await response.json();
if (!Array.isArray(animeRows)) {
  throw new Error('Supabase did not return an anime list.');
}

let detailTemplate;
try {
  detailTemplate = await fs.readFile(path.join(root, 'anime-details.html'), 'utf8');
} catch {
  detailTemplate = await fs.readFile(path.join(root, 'anime-details (1).html'), 'utf8');
}

const seen = new Set();
const fallbackImage = `${baseUrl}/og-image.jpg`;
const urls = [`${baseUrl}/`];
let generated = 0;

for (const anime of animeRows) {
  const id = String(anime.anime_id ?? anime.id ?? '').trim();
  if (!id) continue;

  let slug = slugify(anime.anime_id || anime.id || anime.title);
  if (seen.has(slug)) slug = `${slug}-${slugify(id)}`;
  seen.add(slug);

  const dir = path.join(dist, 'anime', slug);
  await fs.mkdir(dir, { recursive: true });

  const animeTitle = String(anime.title || 'Anime').trim();
  const title = `${animeTitle} Hindi Dub, Episodes & Details — AniStream Hindi`;
  const description = cleanDescription(
    anime.description,
    `Watch ${animeTitle} in Hindi on AniStream Hindi. Explore anime details, episodes and available languages.`
  );

  const canonical = `${baseUrl}/anime/${slug}/`;
  const image = absoluteHttpUrl(anime.thumbnail_url || anime.banner_url, fallbackImage);

  // This runs before the detail-page scripts, allowing the existing page code
  // to load the correct anime from its ID without changing its UI or behavior.
  const routeScript =
    `<script>window.ANISTREAM_ROUTE_ANIME_ID=${JSON.stringify(id)};</script>`;

  let page = detailTemplate.replace(/<\/head>/i, `${routeScript}\n</head>`);
  page = applyShareMetadata(page, { title, description, canonical, image });

  await fs.writeFile(path.join(dir, 'index.html'), page, 'utf8');
  urls.push(canonical);
  generated++;
}

const xml =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  `${urls.map(url =>
    `  <url><loc>${url}</loc><changefreq>weekly</changefreq><priority>${url === `${baseUrl}/` ? '1.0' : '0.8'}</priority></url>`
  ).join('\n')}\n` +
  `</urlset>\n`;

await fs.writeFile(path.join(dist, 'sitemap.xml'), xml, 'utf8');
console.log(`Generated ${generated} anime pages with individual Open Graph thumbnails and ${urls.length} sitemap URLs.`);
