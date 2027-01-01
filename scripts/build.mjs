// Turns content/news/*.md into public/news/ (the pages and the RSS feed)
// and the privacy and terms documents into their public directories, then lists every
// page in public/sitemap.xml.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked, Renderer } from "marked";
import { parse } from "parse5";

const root = fileURLToPath(new URL("..", import.meta.url));
const origin = "https://readytogotravel.co";
const feedTitle = "Ready To Go Travel news";
const feedSummary = "News and articles from the company behind Ready To Go Travel.";

const escape = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const markdown = new Marked();

// Long documents also get linkable sections, and tables that scroll on small screens.
const slugify = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const longMarkdown = new Marked({
  renderer: {
    heading({ tokens, depth, text }) {
      return `<h${depth} id="${slugify(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    },
    table(token) {
      const table = Renderer.prototype.table.call(this, token);
      return `<div class="table" role="region" aria-label="Table: ${escape(token.header.map((cell) => cell.text).join(", "))}" tabindex="0">${table}</div>\n`;
    },
  },
});

function readDocument(path) {
  const match = readFileSync(path, "utf8").replaceAll("\r\n", "\n").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`${path}: start the file with details between two --- lines`);
  const details = {};
  for (const line of match[1].split("\n")) {
    if (!line.trim()) continue;
    const at = line.indexOf(":");
    if (at < 1) throw new Error(`${path}: cannot read "${line}"`);
    details[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return { details, body: match[2] };
}

function readDate(path, day) {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
    throw new Error(`${path}: "${day}" is not a real date`);
  }
  return date;
}

function readPosts(dir) {
  if (!existsSync(dir)) return [];
  const posts = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".md"))) {
    const path = join(dir, file);
    const name = file.match(/^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/);
    if (!name) throw new Error(`${path}: the file name must look like 2026-01-31-short-title.md`);
    const { details, body } = readDocument(path);
    for (const key of ["title", "summary", "date"]) {
      if (!details[key]) throw new Error(`${path}: missing ${key}`);
    }
    const date = readDate(path, details.date);
    if (details.updated !== undefined) readDate(path, details.updated);
    if (details.date !== name[1]) throw new Error(`${path}: the date must match the file name`);
    if (!["true", "false", undefined].includes(details.draft)) throw new Error(`${path}: draft must be true or false`);
    if (details.draft === "true") continue;
    const slug = name[2];
    if (posts.some((post) => post.slug === slug)) throw new Error(`${path}: another post has the same address, /news/${slug}/`);
    posts.push({ slug, title: details.title, summary: details.summary, day: details.date, updated: details.updated ?? details.date, date, path: `/news/${slug}/`, html: markdown.parse(body) });
  }
  return posts.sort((a, b) => b.day.localeCompare(a.day) || a.slug.localeCompare(b.slug));
}

const template = readFileSync(join(root, "scripts/page.html"), "utf8");

function page({ title, description, path, type = "website", current = "page", main }) {
  const values = { title: escape(title), description: escape(description), url: origin + path, type, main };
  const html = template.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]);
  // Mark the section in the main menu only, which comes first.
  return html.replace(`<a href="/${path.split("/")[1]}/">`, (link) => link.replace(">", ` aria-current="${current}">`));
}

const longDate = (post) =>
  `<time datetime="${post.day}">${post.date.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time>`;

const listPage = (posts) => page({
  title: "News | Ready To Go Travel",
  description: feedSummary,
  path: "/news/",
  main: `<section class="opening">
<div class="wrap text">
<h1>News</h1>
<p class="lead">Articles and updates from the company.</p>
<p class="feed-link"><a href="/news/rss.xml">Follow by RSS</a></p>
</div>
</section>
<section class="band" aria-label="Articles">
<div class="wrap">
${posts.length ? `<ul class="posts">
${posts.map((post) => `<li>
<p class="date">${longDate(post)}</p>
<div><h2><a href="${post.path}">${escape(post.title)}</a></h2><p>${escape(post.summary)}</p></div>
</li>`).join("\n")}
</ul>` : `<p class="lead">Nothing published yet.</p>`}
</div>
</section>`,
});

const postPage = (post) => page({
  title: `${post.title} | Ready To Go Travel`,
  description: post.summary,
  path: post.path,
  type: "article",
  current: "true",
  main: `<article class="news-article">
<header class="opening">
<div class="wrap text">
<p class="date">${longDate(post)}</p>
<h1>${escape(post.title)}</h1>
<p class="lead">${escape(post.summary)}</p>
</div>
</header>
<div class="band">
<div class="wrap">
<div class="prose">
${post.html}</div>
<p class="more"><a href="/news/">All news</a></p>
</div>
</div>
</article>`,
});

function legalPage(path, slug, { details, body }) {
  for (const key of ["title", "summary"]) if (!details[key]) throw new Error(`${path}: missing ${key}`);
  if (details.updated !== undefined) readDate(path, details.updated);
  const sections = markdown.lexer(body).filter((token) => token.type === "heading" && token.depth === 2);
  return page({
    title: `${details.title} | Ready To Go Travel`,
    description: details.summary,
    path: `/${slug}/`,
    main: `<header class="opening">
<div class="wrap text">
<h1>${escape(details.title)}</h1>
<p class="lead">${escape(details.summary)}</p>
</div>
</header>
<div class="band">
<div class="wrap long">
<nav class="contents" aria-labelledby="contents-title">
<h2 id="contents-title">On this page</h2>
<ul>
${sections.map(({ text }) => `<li><a href="#${slugify(text)}">${escape(text)}</a></li>`).join("\n")}
</ul>
</nav>
<div class="prose">
${longMarkdown.parse(body)}</div>
</div>
</div>`,
  });
}

// Feed readers show articles away from the site, so links need the full address.
const absolute = (html, base) =>
  html.replace(/(\s(?:href|src)=)(["'])(.*?)\2/g, (whole, name, quote, url) =>
    URL.canParse(url, base) ? `${name}${quote}${new URL(url, base).href}${quote}` : whole);

const feed = (posts) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
<title>${feedTitle}</title>
<link>${origin}/news/</link>
<description>${feedSummary}</description>
<language>en-AU</language>
<atom:link href="${origin}/news/rss.xml" rel="self" type="application/rss+xml"/>
${posts.map((post) => `<item>
<title>${escape(post.title)}</title>
<link>${origin}${post.path}</link>
<guid isPermaLink="true">${origin}${post.path}</guid>
<pubDate>${post.date.toUTCString()}</pubDate>
<description>${escape(post.summary)}</description>
<content:encoded>${escape(absolute(post.html, origin + post.path))}</content:encoded>
</item>
`).join("")}</channel>
</rss>
`;

// "none" is short for "noindex, nofollow".
function isNoindex(html) {
  const check = (node) => {
    if (node.tagName === "meta") {
      const { name, content } = Object.fromEntries(node.attrs.map((attr) => [attr.name, attr.value.trim().toLowerCase()]));
      if (name === "robots" && content?.split(/[\s,]+/).some((rule) => rule === "noindex" || rule === "none")) return true;
    }
    return node.childNodes?.some(check) ?? false;
  };
  return check(parse(html));
}

// Every page in the site except the error pages and those marked noindex. Pages without a known date get no
// lastmod, because search engines ignore the dates of a site that guesses them.
function sitemap(out, updated) {
  const paths = readdirSync(out, { recursive: true })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".html") && !/(^|\/)404\.html$/.test(file))
    .filter((file) => !isNoindex(readFileSync(join(out, file), "utf8")))
    // The Worker serves about/index.html at /about/ and about.html at /about.
    .map((file) => `/${file.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "")}`)
    .sort();
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `<url><loc>${escape(origin + path.split("/").map(encodeURIComponent).join("/"))}</loc>${updated[path] ? `<lastmod>${updated[path]}</lastmod>` : ""}</url>`).join("\n")}
</urlset>
`;
}

export function build({ content = join(root, "content"), out = join(root, "public") } = {}) {
  const posts = readPosts(join(content, "news"));
  const files = {
    "news/index.html": listPage(posts),
    "news/rss.xml": feed(posts),
  };
  // The news list has no date: article dates do not show when the list itself changed.
  const updated = {};
  for (const post of posts) {
    files[`news/${post.slug}/index.html`] = postPage(post);
    updated[post.path] = post.updated;
  }

  const legalPages = ["privacy", "terms"];
  for (const slug of legalPages) {
    const path = join(content, `${slug}.md`);
    if (!existsSync(path)) continue;
    const document = readDocument(path);
    files[`${slug}/index.html`] = legalPage(path, slug, document);
    updated[`/${slug}/`] = document.details.updated;
  }

  // Everything has been read and checked, so it is safe to replace the last build.
  for (const dir of ["news", ...legalPages]) rmSync(join(out, dir), { recursive: true, force: true });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(out, file)), { recursive: true });
    writeFileSync(join(out, file), text);
  }
  writeFileSync(join(out, "sitemap.xml"), sitemap(out, updated));
  return posts.length;
}

if (import.meta.main) console.log(`Built ${build()} news article(s).`);
