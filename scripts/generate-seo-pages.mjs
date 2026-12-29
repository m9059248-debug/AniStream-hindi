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
  return String(value || fallback)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

function getAbsoluteImageUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';

  try {
    // Do not turn a missing/relative storage path into a fake website image URL.
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (parsed.username || parsed.password) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function setMeta(html, attribute, key, content) {
  const escaped = escapeHtml(content);
  const pattern = new RegExp(
    `<meta\\s+[^>]*${attribute}\\s*=\\s*["']${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
    'i'
  );
  const tag = `<meta ${attribute}="${key}" content="${escaped}">`;

  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`);
}

function setCanonical(html, canonical) {
  const tag = `<link rel="canonical" href="${escapeHtml(canonical)}">`;
  const pattern = /<link\s+[^>]*rel=["']canonical["'][^>]*>/i;
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`);
}

function buildSharePage(template, data) {
  let html = template;

  // Remove duplicate Open Graph/Twitter tags and canonical links from the template.
  html = html.replace(
    /<meta\s+[^>]*(?:property|name)=["'](?:og:[^"']+|twitter:[^"']+)["'][^>]*>\s*/gi,
    ''
  );
  html = html.replace(/<link\s+[^>]*rel=["']canonical["'][^>]*>\s*/gi, '');

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(data.title)}</title>`);
  html = setMeta(html, 'name', 'description', data.description);

  const tags = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', 'AniStream Hindi'],
    ['property', 'og:url', data.canonical],
    ['property', 'og:title', data.title],
    ['property', 'og:description', data.description],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:url', data.canonical],
    ['name', 'twitter:title', data.title],
    ['name', 'twitter:description', data.description]
  ];

  if (data.image) {
    tags.push(
      ['property', 'og:image', data.image],
      ['property', 'og:image:secure_url', data.image],
      ['property', 'og:image:alt', `${data.animeTitle} anime thumbnail`],
      ['property', 'og:image:type', 'image/jpeg'],
      ['name', 'twitter:image', data.image],
      ['name', 'twitter:image:alt', `${data.animeTitle} anime thumbnail`]
    );
  }

  const shareTags = tags
    .map(([attribute, key, value]) =>
      `<meta ${attribute}="${key}" content="${escapeHtml(value)}">`
    )
    .join('\n  ');

  html = html.replace(/<\/head>/i, `  ${shareTags}\n  ${`<link rel="canonical" href="${escapeHtml(data.canonical)}">`}\n</head>`);
  return html;
}

// Build dist from the repository root.
await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(dist, { recursive: true });

const entries = await fs.readdir(root, { withFileTypes: true });
for (const entry of entries) {
  if (['.git', '.github', 'dist', 'node_modules', 'scripts'].includes(entry.name)) continue;

  const source = path.join(root, entry.name);
  const target = path.join(dist, entry.name);

  if (entry.isDirectory()) {
    await fs.cp(source, target, { recursive: true });
  } else if (entry.isFile()) {
    await fs.copyFile(source, target);
  }
}

const endpoint =
  `${supabaseUrl.replace(/\/$/, '')}/rest/v1/anime` +
  '?select=anime_id,id,title,language,description,thumbnail_url,banner_url';

const response = await fetch(endpoint, {
  headers: {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    Accept: 'application/json'
  }
});

if (!response.ok) {
  throw new Error(`Supabase anime query failed (${response.status}): ${await response.text()}`);
}

const animeRows = await response.json();
if (!Array.isArray(animeRows)) {
  throw new Error('Supabase did not return an anime list.');
}

let template;
try {
  template = await fs.readFile(path.join(root, 'anime-details.html'), 'utf8');
} catch {
  template = await fs.readFile(path.join(root, 'anime-details (1).html'), 'utf8');
}

if (!/<\/head>/i.test(template)) {
  throw new Error('anime-details.html is missing the closing </head> tag.');
}

const seen = new Set();
const sitemapUrls = [`${baseUrl}/`, `${baseUrl}/download.html`];
let generated = 0;
let withImages = 0;
let withoutImages = 0;

for (const anime of animeRows) {
  const id = String(anime.anime_id ?? anime.id ?? '').trim();
  if (!id) continue;

  // Keep the same route-slug rule used by the existing SEO generator.
  let slug = slugify(anime.anime_id || anime.id || anime.title);
  if (seen.has(slug)) slug = `${slug}-${slugify(id)}`;
  seen.add(slug);

  const animeTitle = String(anime.title || 'Anime').trim();
  const langLabel = String(anime.language || '').trim();
  const hasHindi = /hindi/i.test(langLabel);
  const title = hasHindi
    ? `${animeTitle} Hindi Dub, Episodes & Details — AniStream`
    : langLabel
      ? `${animeTitle} (${langLabel}) Episodes & Details — AniStream`
      : `${animeTitle} Episodes & Details — AniStream`;
  const description = cleanDescription(
    anime.description,
    `Watch ${animeTitle}${langLabel ? ` in ${langLabel}` : ''} on AniStream. Explore anime details, episodes and available languages.`
  );

  const canonical = `${baseUrl}/anime/${slug}/`;

  // Prefer the same poster thumbnail shown on the Anime Details page.
  // Use the banner only if thumbnail_url is empty or is not an absolute HTTP(S) URL.
  const image =
    getAbsoluteImageUrl(anime.thumbnail_url) ||
    getAbsoluteImageUrl(anime.banner_url);

  const routeScript =
    `<script>window.ANISTREAM_ROUTE_ANIME_ID=${JSON.stringify(id)};</script>`;

  let page = template.replace(/<\/head>/i, `${routeScript}\n</head>`);
  page = buildSharePage(page, {
    animeTitle,
    title,
    description,
    canonical,
    image
  });

  const outputDir = path.join(dist, 'anime', slug);
  await fs.mkdir(outputDir, { recursive: true });
  await fs.writeFile(path.join(outputDir, 'index.html'), page, 'utf8');

  // Verify the generated HTML actually contains the exact image URL.
  if (image && page.includes(`content="${escapeHtml(image)}"`)) {
    withImages++;
  } else {
    withoutImages++;
    console.warn(
      `[SEO] No usable thumbnail for "${animeTitle}" (anime_id: ${id}). ` +
      'Check thumbnail_url/banner_url in the anime table; use a public http(s) image URL.'
    );
  }

  sitemapUrls.push(canonical);
  generated++;
}

const xml =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  `${sitemapUrls.map(url =>
    `  <url><loc>${escapeHtml(url)}</loc><changefreq>weekly</changefreq><priority>${url === `${baseUrl}/` ? '1.0' : '0.8'}</priority></url>`
  ).join('\n')}\n` +
  `</urlset>\n`;

await fs.writeFile(path.join(dist, 'sitemap.xml'), xml, 'utf8');

console.log(`[SEO] Generated ${generated} anime pages.`);
console.log(`[SEO] Pages with individual OG thumbnails: ${withImages}`);
console.log(`[SEO] Pages missing a usable thumbnail: ${withoutImages}`);
console.log(`[SEO] Sitemap URLs: ${sitemapUrls.length}`);
