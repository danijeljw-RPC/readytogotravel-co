# readytogotravel.co

The corporate website of Ready To Go Travel: company information, partnerships and contact. It is plain HTML, CSS and a small script, with news articles written in Markdown, served by the Cloudflare Worker `rtgt-corporate-launch`.

The traveller product, `readytogo.travel`, is in [readytogo-travel](https://github.com/danijeljw-RPC/readytogo-travel). The two repositories are independent. This site was split out of that repository in December 2026, with its history.

## Layout

- `public/` — the pages, styles, font and drawings. The header and footer are repeated in every page, so change them in each file and in `scripts/page.html`; `npm test` checks that they match. New pages are added to the sitemap by the build.
- `content/news/` — the news articles.
- `content/privacy.md` — the privacy policy. Its source is `docs/australian-market-legal-pack/12-privacy-policy.md` in readytogo-travel; change it there first.
- `scripts/build.mjs` — makes `public/news/` from the articles (the pages and the RSS feed), `public/privacy/` and `public/terms/` from the corresponding Markdown files in `content/`, and `public/sitemap.xml` from every page except `404.html` and any marked `noindex`. `npm run dev` and `npm run deploy` run it for you. The output is not committed.
- `src/index.js` — the Worker. It serves `public/` and handles `POST /api/subscribe`.
- `schema.sql` — the signup table and the database login the site uses.

## Publish a news article

Add a file to `content/news/` named with the date and a short address, such as `2026-01-31-short-title.md`:

```markdown
---
title: The headline
summary: One sentence, shown in the news list and the feed.
date: 2026-01-31
draft: true
---

The article, in Markdown.
```

Remove `draft: true` when it is ready, then deploy. The article appears at `/news/short-title/`, in the list at `/news/` and in the feed at `/news/rss.xml`. Keep the file name after publishing: changing it changes the address, and feed readers show the article as new. A future date does not delay an article.

After a significant change to a published article, the privacy policy or the terms, set `updated: 2026-02-15` in the details at the top. The sitemap gives that date to search engines.

## Email signup

A `<form class="signup" data-site="corporate">` posts to `/api/subscribe`, which saves the address in `corporate.launch_signups`. The hidden `company` field is a spam trap and must stay empty and hidden.

The table is in the `rtgt-prod` PostgreSQL database on PlanetScale, which the traveller product also uses. The site connects through its own Hyperdrive connection, `rtgt-corporate`, as the `corporate_site` role. That role can only add signups and cannot reach any other schema.

## Run locally

With Node 26 and Docker:

```bash
npm ci
docker run -d --name rtgt-corporate-test -e POSTGRES_PASSWORD=test -p 127.0.0.1:55433:5432 postgres:18-alpine
psql postgres://postgres:test@127.0.0.1:55433/postgres -f schema.sql
psql postgres://postgres:test@127.0.0.1:55433/postgres -c "alter role corporate_site password 'local'"
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://corporate_site:local@127.0.0.1:55433/postgres
npm run dev
```

To look at the pages without signup, `npm run build && python3 -m http.server -d public` is enough.

## Deploy

```bash
npm ci
npm run deploy
```

After changing `schema.sql`, run it against `rtgt-prod` with a migrations login before deploying.

To change the site's database password, set a new one on `corporate_site`, then update the connection with `npx wrangler hyperdrive update 635a706dcd4a44fbb484e13ea67846f8`. If the database moves, update the same connection.
