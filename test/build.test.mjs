import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { build } from "../scripts/build.mjs";

const post = (title, date, body = "Hello.", extra = "") =>
  `---\ntitle: ${title}\nsummary: About ${title}\ndate: ${date}\n${extra}---\n\n${body}\n`;

function site(files) {
  const dir = mkdtempSync(join(tmpdir(), "rtgt-"));
  const content = join(dir, "content");
  const out = join(dir, "public");
  mkdirSync(join(content, "news"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(content, "news", name), text);
  return { content, out, read: (path) => readFileSync(join(out, path), "utf8"), has: (path) => existsSync(join(out, path)) };
}

// Parses with a real XML parser and returns the feed's items.
const parseFeed = (xml) => JSON.parse(execFileSync("python3", ["-c", `
import sys, json, xml.etree.ElementTree as E
c = E.fromstring(sys.stdin.buffer.read()).find("channel")
print(json.dumps([{e.tag.split("}")[-1]: e.text for e in i} for i in c.findall("item")]))
`], { input: xml, encoding: "utf8" }));

test("publishes pages, feed and sitemap, newest first", () => {
  const s = site({
    "2026-01-05-older.md": post("Older", "2026-01-05"),
    "2026-02-10-newer.md": post("Newer", "2026-02-10"),
  });
  build(s);
  const items = parseFeed(s.read("news/rss.xml"));
  assert.deepEqual(items.map((i) => i.title), ["Newer", "Older"]);
  assert.equal(items[0].pubDate, "Tue, 10 Feb 2026 00:00:00 GMT");
  assert.equal(items[0].link, "https://readytogotravel.co/news/newer/");
  assert.equal(items[0].guid, items[0].link);
  const list = s.read("news/index.html");
  assert.ok(list.indexOf("/news/newer/") < list.indexOf("/news/older/"));
  assert.match(s.read("news/newer/index.html"), /10 February 2026/);
  assert.match(s.read("sitemap.xml"), /news\/older\//);
});

test("drafts are not published anywhere", () => {
  const s = site({ "2026-01-05-secret.md": post("Secret", "2026-01-05", "Hidden.", "draft: true\n") });
  build(s);
  assert.equal(s.has("news/secret/index.html"), false);
  for (const file of ["news/index.html", "news/rss.xml", "sitemap.xml"]) assert.doesNotMatch(s.read(file), /secret/i);
  assert.deepEqual(parseFeed(s.read("news/rss.xml")), []);
});

test("special characters survive in the page and the feed", () => {
  const s = site({ "2026-01-05-odd.md": post(`Fish & "chips" <b>`, "2026-01-05", "A & B ]]> <br> done $& $1") });
  build(s);
  assert.match(s.read("news/odd/index.html"), /<h1>Fish &amp; &quot;chips&quot; &lt;b&gt;<\/h1>/);
  assert.match(s.read("news/odd/index.html"), /done \$&(amp;)? \$1/);
  const [item] = parseFeed(s.read("news/rss.xml"));
  assert.equal(item.title, `Fish & "chips" <b>`);
  assert.match(item.encoded, /A &amp; B/);
});

test("feed links are absolute", () => {
  const s = site({ "2026-01-05-links.md": post("Links", "2026-01-05", "[Contact](/contact/) ![Cat](/assets/cat.png)") });
  build(s);
  const [item] = parseFeed(s.read("news/rss.xml"));
  assert.match(item.encoded, /href="https:\/\/readytogotravel\.co\/contact\/"/);
  assert.match(item.encoded, /src="https:\/\/readytogotravel\.co\/assets\/cat\.png"/);
});

test("feed links written relative to the article are absolute too", () => {
  const body = `[Older](../older/) ![Cat](cat.png) [Part](#part) [Mail](mailto:a@example.com) [Out](https://example.com/?a=1&b=2) <a href='../raw/'>Raw</a> [CDN](//cdn.example.com/x)`;
  const s = site({ "2026-01-05-links.md": post("Links", "2026-01-05", body) });
  build(s);
  const [item] = parseFeed(s.read("news/rss.xml"));
  const urls = [...item.encoded.matchAll(/(?:href|src)=(["'])(.*?)\1/g)].map((match) => match[2]);
  assert.deepEqual(urls, [
    "https://readytogotravel.co/news/older/",
    "https://readytogotravel.co/news/links/cat.png",
    "https://readytogotravel.co/news/links/#part",
    "mailto:a@example.com",
    "https://example.com/?a=1&amp;b=2",
    "https://readytogotravel.co/news/raw/",
    "https://cdn.example.com/x",
  ]);
  assert.match(s.read("news/links/index.html"), /href="\.\.\/older\/"/);
});

test("a deleted post is removed on the next build", () => {
  const s = site({ "2026-01-05-one.md": post("One", "2026-01-05") });
  build(s);
  writeFileSync(join(s.content, "news", "2026-01-05-one.md"), post("One", "2026-01-05", "x", "draft: true\n"));
  build(s);
  assert.equal(s.has("news/one/index.html"), false);
});

for (const [name, files, message] of [
  ["missing title", { "2026-01-05-a.md": post("", "2026-01-05") }, /missing title/],
  ["impossible date", { "2026-02-30-a.md": post("A", "2026-02-30") }, /date/],
  ["date that differs from the file name", { "2026-01-05-a.md": post("A", "2026-01-06") }, /date/],
  ["bad file name", { "Hello World.md": post("A", "2026-01-05") }, /file name/],
  ["duplicate slug", { "2026-01-05-a.md": post("A", "2026-01-05"), "2026-01-06-a.md": post("B", "2026-01-06") }, /same address/],
  ["mistyped draft value", { "2026-01-05-a.md": post("A", "2026-01-05", "x", "draft: yes\n") }, /draft/],
]) {
  test(`stops on a ${name}`, () => {
    const s = site(files);
    assert.throws(() => build(s), message);
    assert.equal(s.has("news"), false);
  });
}

test("builds the privacy policy with section links and scrolling tables", () => {
  const s = site({});
  writeFileSync(join(s.content, "privacy.md"), "---\ntitle: Privacy policy\nsummary: How we handle it\n---\n\nIntro.\n\n## 1. Who we are & why\n\n| A | B |\n| --- | --- |\n| one | two |\n\n## 2. Contact\n\nEnd.\n");
  build(s);
  const html = s.read("privacy/index.html");
  for (const id of ["1-who-we-are-why", "2-contact"]) {
    assert.ok(html.includes(`href="#${id}"`) && html.includes(`id="${id}"`), id);
  }
  assert.match(html, /<div class="table"[^>]*tabindex="0"[^>]*><table>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/readytogotravel\.co\/privacy\/">/);
});

test("the header and footer match on every page", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const parts = (html) => ["header", "footer"].map((tag) =>
    html.match(new RegExp(`<${tag} class="site-${tag}">[\\s\\S]*?</${tag}>`))[0].replace(/ aria-current="[^"]*"/g, ""));
  const expected = parts(read("scripts/page.html"));
  for (const page of ["index.html", "contact/index.html", "404.html"]) assert.deepEqual(parts(read(`public/${page}`)), expected, page);
});

test("publishes both legal pages and the refund links used by RePass Cloud", () => {
  const s = site({});
  build({ content: join(import.meta.dirname, "../content"), out: s.out });
  const privacy = s.read("privacy/index.html");
  assert.ok(privacy.includes('rel="canonical" href="https://readytogotravel.co/privacy/"'));
  assert.ok(privacy.includes("eSIM Go Limited"));
  const html = s.read("terms/index.html");
  assert.ok(html.includes('rel="canonical" href="https://readytogotravel.co/terms/"'));
  for (const id of ["travel-refunds", "esim-refunds"]) {
    assert.ok(html.includes(`href="#${id}"`) && html.includes(`id="${id}"`));
  }
});

test("one sitemap lists every page, with the dates we know", () => {
  const s = site({
    "2026-01-05-older.md": post("Older", "2026-01-05", "Hello.", "updated: 2026-03-01\n"),
    "2026-02-10-newer.md": post("Newer", "2026-02-10"),
    "2026-02-11-secret.md": post("Secret", "2026-02-11", "Hidden.", "draft: true\n"),
  });
  writeFileSync(join(s.content, "terms.md"), "---\ntitle: Terms\nsummary: Terms\nupdated: 2026-01-02\n---\n\nHello.\n");
  mkdirSync(join(s.out, "contact"), { recursive: true });
  mkdirSync(join(s.out, "hidden"), { recursive: true });
  writeFileSync(join(s.out, "index.html"), "<h1>Home</h1>");
  writeFileSync(join(s.out, "404.html"), "<h1>Lost</h1>");
  writeFileSync(join(s.out, "contact/index.html"), "<h1>Contact</h1>");
  writeFileSync(join(s.out, "hidden/index.html"), `<meta name="robots" content="noindex">`);
  build(s);
  const entries = [...s.read("sitemap.xml").matchAll(/<url><loc>https:\/\/readytogotravel\.co(.*?)<\/loc>(?:<lastmod>(.*?)<\/lastmod>)?<\/url>/g)]
    .map((match) => [match[1], match[2]]);
  assert.deepEqual(entries, [
    ["/", undefined],
    ["/contact/", undefined],
    ["/news/", undefined],
    ["/news/newer/", "2026-02-10"],
    ["/news/older/", "2026-03-01"],
    ["/terms/", "2026-01-02"],
  ]);
});

test("stops on an impossible updated date", () => {
  const s = site({ "2026-01-05-a.md": post("A", "2026-01-05", "x", "updated: 2026-02-30\n") });
  assert.throws(() => build(s), /not a real date/);
});

test("stops on a blank updated date", () => {
  const article = site({ "2026-01-05-a.md": post("A", "2026-01-05", "x", "updated:\n") });
  assert.throws(() => build(article), /not a real date/);
  const legal = site({});
  writeFileSync(join(legal.content, "terms.md"), "---\ntitle: Terms\nsummary: Terms\nupdated:\n---\n\nHello.\n");
  assert.throws(() => build(legal), /not a real date/);
});

// Builds a site holding only these pages and returns the sitemap's addresses, read with a real XML parser.
function sitemapOf(pages) {
  const s = site({});
  for (const [file, html] of Object.entries(pages)) {
    mkdirSync(dirname(join(s.out, file)), { recursive: true });
    writeFileSync(join(s.out, file), html);
  }
  build(s);
  return JSON.parse(execFileSync("python3", ["-c", `
import sys, json, xml.etree.ElementTree as E
print(json.dumps([e.text for e in E.fromstring(sys.stdin.buffer.read()).iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]))
`], { input: s.read("sitemap.xml"), encoding: "utf8" }))
    .map((url) => url.replace("https://readytogotravel.co", "")).filter((path) => path !== "/news/");
}

test("the sitemap lists standalone pages at the address the Worker serves, without error pages", () => {
  assert.deepEqual(sitemapOf({
    "about.html": "<h1>About</h1>",
    "guides/packing.html": "<h1>Packing</h1>",
    "404.html": "<h1>Lost</h1>",
    "guides/404.html": "<h1>Lost</h1>",
  }), ["/about", "/guides/packing"]);
});

test("the sitemap reads noindex from the robots tag however it is written", () => {
  assert.deepEqual(sitemapOf({
    "reordered/index.html": "<meta content='noindex' name='robots'>",
    "capitals/index.html": `<META NAME="Robots" CONTENT="nofollow, NOINDEX">`,
    "unquoted/index.html": "<meta name=robots content=noindex>",
    "none/index.html": `<meta name="robots" content="none">`,
    "comment/index.html": `<!-- <meta name="robots" content="noindex"> --><h1>Shown</h1>`,
    "image/index.html": `<meta name="robots" content="noimageindex"><h1>Shown</h1>`,
  }), ["/comment/", "/image/"]);
});

test("the sitemap encodes addresses", () => {
  assert.deepEqual(sitemapOf({
    "travel&tips/index.html": "<h1>Tips</h1>",
    "a #1/index.html": "<h1>One</h1>",
  }), ["/a%20%231/", "/travel%26tips/"]);
});
