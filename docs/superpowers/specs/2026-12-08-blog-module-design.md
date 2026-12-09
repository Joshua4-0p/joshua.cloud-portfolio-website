# Blog & Articles Module — Design

Date: 8 Dec 2026 · Owner: Tiaya Fotseu Josue · Status: **approved by owner 8 Dec 2026**
Source brief: `docs/superpowers/specs/2026-12-08-blog-module-brief.md` (owner's final text, verbatim), referred to below as **the brief** (§ numbers = brief sections).
Builds on: `docs/superpowers/specs/2026-11-06-talking-drum-portfolio-design.md` (visual identity, constraints) and the live system (Amplify app `d2edrxdeaouf1j`, CDK stack `TalkingDrumStack`).

Calls marked **[call]** were made by the builder and not discussed with the owner; the owner can overturn any of them.

---

## 1. Intent

The challenge is over. The portfolio is now Josue's long-term home on the web, showing him as a **community leader and builder**. From now on he **writes and publishes his articles in his own admin editor, on his own site**. People read his articles and see his work there, without going to another platform, and he no longer posts on dev.to. DEV Community, LinkedIn, X and AWS Skill Builder are **inspiration for the experience** only.

The articles he already has on dev.to come over **once**, without retyping, through a small export helper (§8.4). From then on, everything is written in the admin editor.

The blog is therefore:
- **his publishing platform.** He writes, illustrates and publishes from the admin editor (or starts from a `.md` file), without touching code and without ever losing work.
- **a reading experience** inspired by DEV Community and AWS Skill Builder, **in exactly the same look as the rest of the portfolio**. It is a section of the portfolio, not a separate site.
- **a small community** around his writing: readers sign in, like, comment and reply in threads, and can see who else is in the conversation.
- **his own audience.** Subscribers get an email or browser notification when he publishes, so the audience he builds belongs to him and not to a platform.

## 2. Product analysis (PM view)

### 2.1 Who it serves

| Persona | Wants | Implication |
|---|---|---|
| **Josue (author/admin)** | Write in the editor, drop images in, never lose work, bring existing dev.to articles over without retyping, publish in one click | Admin editor is the most important screen; autosave, offline recovery and conflict safety are non-negotiable |
| **Reader from a shared link** (LinkedIn/WhatsApp/X) | Fast article page on a phone over 3G, clean reading, readable code | Article pages must be pre-built HTML with correct share previews; light, no 3D |
| **Community member** (students he mentors, AWS community) | Like, comment, reply, see who else is engaged | Lightweight sign-in (Google or email code), public profile card, threaded comments |
| **Subscriber** | Hear about new posts in topics they care about, unsubscribe easily | Category-filtered notifications, one-click unsubscribe, consent records |
| **Recruiter / organiser** | See depth of knowledge quickly | Categories, series and search make the body of work browsable |

### 2.2 Success looks like
1. Josue publishes an article from `/admin/` in under 2 minutes of clicks. It is live with a correct LinkedIn preview within ~5 minutes, with no code change and no git push.
2. All his existing dev.to articles arrive as drafts with their text, formatting, tags, series, original dates and images (copied to his own storage) in one run of the export helper plus one upload per file. Nothing is retyped.
3. No written text is ever lost, whether the browser closes, the page refreshes, the network drops or two tabs are open.
4. A reader on a mid-range phone opens an article and can read it in < 2.5 s (LCP); Lighthouse mobile ≥ 90 perf / ≥ 95 a11y on `/blog/` and an article page.
5. A visitor moving between the portfolio and the blog can't tell where one ends: same colours, type, nav, footer and motion.
6. A subscriber who chose only *DevOps* is never notified about a *Networking* post.

### 2.3 What this design adds to the brief (to make it complete and robust)

| Addition | What | Why |
|---|---|---|
| Separate draft and live copies (brief §5.8, §10 item 4) | An article keeps a **draft copy** and a **published copy**. Autosave and editing only touch the draft; a live article changes only on "Update published article" | Autosave must never leak half-written edits to readers |
| Cover image | Optional cover image field (cards in brief §2.1 need a "featured image") | Cards and share previews |
| URL slug | Slug generated from the title, editable until first publish, then **locked** | Changing a URL after sharing breaks every link |
| Original publish date | An "Originally published" date, taken from the file's `date` front matter or set by hand, shown as the publication date | Articles brought over from dev.to keep their real history |
| dev.to export helper | `web/scripts/devto-export.mjs <username>` pulls all his published dev.to articles (public dev.to API, `body_markdown`) into `.md` files with front matter (`title, description, tags, cover_image, series, date`), which he uploads in the editor **[call]** | He asked for a no-retype migration; it reuses the `.md` upload, so no extra feature to maintain |
| Images inside an uploaded `.md` file | Images linked from the web: **"Copy to my storage"** button. Images with a local path (`./img/x.png`): "Upload this image" picker. Both end in his S3 bucket | Published images never depend on another site, and the CSP stays strict |
| Canonical URL | Blog pages always declare themselves as the original (self-canonical). Optional owner step: set `canonical_url` on the old dev.to copies to the blog URL | Search credit goes to his site |
| One person, two sign-in methods | Google and email-code sign-ins with the same verified email are **one account**: a Cognito pre-sign-up Lambda links the identities (`AdminLinkProviderForUser`) **[call]** | Otherwise one person gets two profiles and can like twice |
| Double opt-in | Email subscriptions are confirmed by a link before any newsletter is sent | SES good standing, spam-folder avoidance, proof of consent |
| One-click unsubscribe | Every email carries an unsubscribe link and `List-Unsubscribe` / `List-Unsubscribe-Post` headers | Gmail/Yahoo bulk-sender requirements |
| Notifying only when the page exists | Notifications go out only once the new page returns 200 | The rebuild takes ~4 min; a 404 link is a bad first impression |
| Comment alerts to the author | New comment or reply → email to Josue via SNS (works today without SES) | He needs to answer and moderate |
| Account deletion | A signed-in user can delete their account; their comments show as "Deleted user" | Privacy basics |
| Privacy page | `/privacy/` listing what is stored and why | Required by Google sign-in's consent screen and by subscription consent |
| RSS feed | `/blog/rss.xml` | Readers and other tools can follow the blog; zero cost |
| Personal data in articles | Publish-time warning if the body matches the PII patterns; build PII scan skips `out/blog/` (articles may contain AWS example keys) | Keeps the existing PII guard without blocking real technical content |
| Spam/abuse | Sign-in required to like/comment; per-user comment rate limit; subscribe form honeypot + per-IP rate limit | Cheap protection without a paid WAF |
| Domain dependency | Email features are built and tested now and **switched on after the domain is bought and SES production access is granted** (Phase 9) | SES approval and deliverability need a domain he controls |

### 2.4 Non-goals (this module)
- Multiple authors, guest posts, editorial workflow, scheduled publishing.
- Liquid/embed tags (YouTube, CodePen, …): any found in an uploaded file are listed as a warning and rendered as plain links.
- Comment images, reactions other than "like", direct messages, follower graphs, job/recruiting features (brief §6.3).
- Paid newsletter, analytics dashboards beyond per-article counts, A/B tests.
- Search inside comments.
- Offline reading / PWA caching (a manifest is added only so iPhone users can enable push).
- Posting to dev.to or any other platform from the blog.

### 2.5 Anti-goals (failure even if it "works")
- Losing written text, or a half-written edit appearing publicly.
- Publishing, or notifying anyone, without an explicit click.
- Any XSS path: an article, comment, profile or uploaded Markdown executing script.
- Showing a subscriber's or user's email publicly without their opt-in.
- Admin functions reachable by an ordinary user (brief §11).
- Breaking the existing site (drum, 3D, Lighthouse scores, canary).
- A blog that looks like a different website from the portfolio.
- Mock data or UI-only demos in the shipped site (brief §11). Fixtures exist only inside tests.

### 2.6 Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| SES production access refused | Medium | Google sign-in and browser push don't need SES; retry with a domain, DKIM, DMARC and a clear use case (Phase 9) |
| iPhone readers can't get push unless the site is on their Home Screen | Certain | Explain it in the form; email covers them |
| Rebuild fails → new article not live | Low | Old site stays live (Amplify keeps last good build); admin shows build status; build-failure email alert |
| Amplify build minutes grow with every publish | Low | ~4 min/publish ≈ $0.04 at $0.01/build-min (free tier/credits depend on account age) |
| dev.to API changes or rate-limits the export | Low | One-off run; the script retries slowly; any article can still be copied as `.md` by hand |
| Spam comments | Medium | Sign-in required, rate limits, admin delete, email alert per comment |
| Cost creep | Low | Estimate < $3/month before domain (§10); existing $5 budget alarms stay |

## 3. Constraints (inherited + new)

- Keep everything that works: Next.js 16 static export on Amplify `WEB`, CDK v2 TypeScript in `infra/`, `us-east-1`, default AWS profile, Vitest + Playwright + axe, palette/fonts/emblem, accessibility rules (WCAG 2.2 AA, reduced motion), PII guard, CSP headers in `customHttp.yml`.
- `TalkingDrumStack` keeps all its resources; the blog gets its own stack. Two small, deliberate edits to it: the canary script also checks `/blog/`, and the `ops-alerts` topic ARN is exported (CfnOutput) so `BlogStack` can import it with `Topic.fromTopicArn` for its alarms.
- No AWS credentials or secrets in frontend code; all authorization enforced in Lambda.
- Content facts about Josue still come from `plan.md`; article content comes from Josue via the admin.
- Domain: none yet. Owner buys one **after** this module is built and tells us where; Phase 9 then wires it up and files the SES production request.
- No deadline pressure: quality over speed, one module at a time, each phase ends working end to end.

### 3.1 Codebase assessment (brief §10.1)

| Brief asks about | What exists today | Consequence |
|---|---|---|
| Frontend | Next.js 16 App Router, static export, Tailwind v4 tokens, GSAP/Lenis motion, Web Audio, R3F 3D drum; single page + `/how-it-works/` | Blog pages are new routes in the same app, reusing Nav, Footer, tokens, motion, SoundPill |
| Backend | One CDK stack: HTTP API `/drum` → one Lambda → DynamoDB counter + SNS fan-out (email + SQS), canary, alarms, $5 budget | Reuse CDK app, patterns (NodejsFunction arm64, log retention, throttling, alarms → `ops-alerts`); new `BlogStack` |
| Database / data access | DynamoDB (single item), AWS SDK v3 document client, conditional/atomic updates | DynamoDB single-table for the blog, same SDK and test style (`aws-sdk-client-mock`) |
| Authentication | **None** | Cognito is new (§4) |
| Admin dashboard | **None** | `/admin/` is new, built so more sections can be added later |
| API conventions | JSON, `{"error": "..."}` on 4xx/5xx, client never throws (`telegraph.ts`), 3 s timeout, silent failure for non-essential calls | Same conventions in `blog-client.ts` |
| Deployment / env | Amplify auto-builds `main`; `NEXT_PUBLIC_DRUM_API` env var; `customHttp.yml` headers; `build-e2e.mjs` builds against a fake API | Add `NEXT_PUBLIC_BLOG_API`, `NEXT_PUBLIC_COGNITO_*`, `NEXT_PUBLIC_MEDIA_CDN`; e2e build uses fixtures + mocked API |

## 4. Approaches considered (decided)

| | How an article page exists | Verdict |
|---|---|---|
| **A. Rebuild on publish + serverless backend** | Publish → DynamoDB → Lambda starts an Amplify build → pages regenerate as static HTML (~4 min). Everything live (counts, likes, comments, accounts, admin) talks to the API from the browser. | **Chosen by owner (8 Dec 2026).** Best SEO and share previews, no server cost, keeps the working site untouched. Cost: ~4-min publish delay; the editor preview is instant. |
| B. Switch Amplify to server rendering | Instant publish | Amplify SSR supports Next.js 12–15 (AWS docs "Amplify support for Next.js", checked 8 Dec 2026); site runs 16 → downgrade or self-host. Migration risk + monthly compute. Rejected. |
| C. Render articles only in the browser | Instant, simplest | Weak Google indexing, blank LinkedIn/WhatsApp/X previews — defeats the purpose. Rejected. |

How A meets brief §11 and §10 ("no hardcoded articles", "dynamic content platform", "persist correctly"): no article is ever in the source code or git. Articles live only in DynamoDB (images in S3). Every publish pulls them from the backend API into fresh pages, and everything that changes while a page is open (views, likes, comments, replies, unpublished state) is fetched from the backend when the page loads.

Other decided calls:
- **Database: DynamoDB single table** **[call]**: already in the stack, ~$0, conditional writes enforce "one like per user" and unique slugs. A relational DB would cost $15–45/month minimum. Brief §10.3's entities and relationships map to items and indexes in §6.
- **Search: Pagefind** **[call]**: index generated at build over the article pages, searched in the browser, loads only when the search box is used, supports category filters. Free and fast.
- **Auth: Amazon Cognito (Essentials tier) with managed login** **[call]**: Google as identity provider; passwordless email one-time code. Managed login is what provides Cognito's built-in passwordless UI. Branded to the palette.

## 5. Architecture

```
                          ┌──────────────────────── Amplify Hosting (static, CloudFront) ───────────────────────┐
Reader / Josue ──HTTPS──▶ │ / (portfolio) · /blog/ · /blog/<slug>/ · /blog/series/<slug>/ · /blog/rss.xml        │
                          │ /admin/ (client app) · /account/ · /privacy/ · /sw.js · /pagefind/                    │
                          └───────────────▲─────────────────────────────────────────────────────────────────────┘
                                          │ amplify:StartJob (rebuild on publish/update/unpublish)
                                          │ build fetches GET /blog/export (published articles)
Browser ──JWT──▶ API Gateway HTTP API "blog-api" (JWT authorizer = Cognito) ──▶ Lambdas
                    │                                                         blog-public    (reads, views, stats)
Browser ──▶ Cognito managed login ◀─ Google IdP                                blog-user      (me, profile, likes, comments, replies)
   (auth code + PKCE)    (email OTP via SES — Phase 9)                        blog-admin     (articles, series, taxonomy, images, subscribers, rebuild)
                         pre-sign-up Lambda (account linking)                 blog-subscribe (subscribe, confirm, preferences, unsubscribe)
                    DynamoDB "Blog" (single table, 2 GSIs, TTL)  ◀────────────┘
                    S3 "blog-media" (private) ──▶ CloudFront (OAC) ──▶ images in articles
                    SQS "blog-notify" (+DLQ) ──▶ blog-notify Lambda ──▶ SES (email, Phase 9) · Web Push (VAPID)
                    SNS "blog-author-alerts" ──▶ Josue's email (new comments/replies)
                    CloudWatch alarms ──▶ existing ops-alerts topic
```

- New CDK stack **`BlogStack`** in the same CDK app (`infra/lib/blog-stack.ts`), own HTTP API (separate throttling, authorizer and blast radius from the drum). **[call]**
- Five Lambdas grouped by privilege plus the pre-sign-up trigger (Node 22, arm64, 256 MB, esbuild-bundled), each with only the IAM it needs. **[call]**
- Secrets: Google client secret in Secrets Manager (the Cognito IdP needs a `SecretValue`); VAPID private key and HMAC unsubscribe key in SSM Parameter Store SecureString.

### 5.1 Publish flow
1. Josue clicks **Publish** → `POST /admin/articles/{id}/publish` → Lambda validates, copies `draft` → `published`, sets `publishedAt` (first time; or the "Originally published" date), locks the slug, calls `amplify:StartJob` (RELEASE, app `d2edrxdeaouf1j`, branch `main`). If "Notify subscribers" is ticked (default on for first publish, off for updates and for articles with an "Originally published" date), it enqueues `{articleId}` on `blog-notify`.
2. Amplify build: `web/scripts/fetch-blog.mjs` (npm `prebuild`) calls `GET /blog/export` (uncached, strongly-consistent reads, so the article just published is always included) → writes `web/.blog/blog.json` (gitignored). On Amplify (`AWS_BRANCH` set), **if the API is unreachable or returns non-200 the build fails**, and the previous site stays live. Locally, or with `BLOG_FIXTURE=1`, it copies `web/e2e/fixtures/blog.json` instead, so `npm run build` and e2e work offline (fixtures never ship). Next.js `generateStaticParams` builds `/blog/<slug>/`, series and category pages. Because `output: 'export'` fails on a dynamic route that returns no params, each dynamic route emits a `__empty__` placeholder when its list is empty; that page says "Nothing here yet", is `noindex`, and is left out of the sitemap, RSS and search. Postbuild runs Pagefind over `out/blog/**/*.html` (output `out/pagefind/`); sitemap and RSS are generated from `blog.json`.
3. Admin UI polls `GET /admin/build` (wraps `amplify:ListJobs` for branch `main`, latest job) and shows *Building… / Live ✓ / Build failed*.
4. `blog-notify` worker (timeout 15 min; queue visibility timeout 15 min, as Lambda requires ≥ function timeout): `GET <SITE_URL>/blog/<slug>/` must return 200. If not, it calls `ChangeMessageVisibility(60 s)` and reports a batch item failure, so the message returns in a minute. maxReceiveCount 20 (≈ 20 min), then DLQ + alarm. Once the page is live it sends notifications (§9).
5. Unpublish: status → `unlisted`, rebuild. Until the rebuild lands (~4 min) the old page is still served; its client script calls `GET /blog/articles/{slug}/stats` → 404 → page shows "This article is no longer available" over the body. **[call]**
6. Git pushes to `main` also rebuild with the latest articles, so code deploys and content stay in sync.

## 6. Data model (DynamoDB table `Blog`, on-demand, PITR on, RETAIN)

Keys `pk`/`sk` (strings). `GSI1` (`gsi1pk`/`gsi1sk`) and `GSI2` (`gsi2pk`/`gsi2sk`). TTL attribute `ttl`.

| Entity (brief §10.3) | pk | sk | GSI | Notes |
|---|---|---|---|---|
| Article | `ART#<id>` | `META` | GSI1: `STATUS#<draft\|published\|unlisted>` / `<publishedAt\|updatedAt>`; GSI2 (published and in a series): `SERIES#<seriesId>` / `<position padded>` | `id` = ULID. Top level: `slug, status, authorSub, version, publishedAt, originallyPublishedAt?, updatedAt, notifiedAt?`. **Every editable field lives in two copies**: `draft{title, description, body, coverImage?, categories[1–3], tags[0–4], seriesId?, seriesPosition?, savedAt}` and `published{…same, readingMinutes}`. Autosave writes only `draft`. Publish/Update copies `draft` → `published` and sets GSI2 keys from `published`. The export and every public read use only `published`, so a git push never exposes draft edits |
| Slug lock | `SLUG#<slug>` | `SLUG` | — | Conditional put → unique slugs |
| Stats (view statistics) | `ART#<id>` | `STATS` | — | `views, readers, likes, comments` (atomic `ADD`) |
| Like | `ART#<id>` | `LIKE#<userSub>` | GSI1: `USER#<sub>` / `LIKE#<at>` | Conditional put `attribute_not_exists` → one like per user per article; stats updated in the same `TransactWriteItems` |
| Comment / reply | `ART#<id>` | `CMT#<rootCreatedAt>#<rootId>#<path>` | GSI1: `USER#<sub>` / `CMT#<at>` | `id, parentId?, rootId, depth (1–3), body, authorSub, createdAt, updatedAt?, deleted?`. `path` = the chain of `createdAt#id` from root to this comment, so one Query returns a page of threads with every reply already in tree order. Parent must exist in the same article; `depth ≤ 3` |
| Series | `SERIES#<id>` | `META` | GSI1: `SERIES` / `<name>` | `name, slug, description?`; articles reach it via GSI2, ordered by position |
| Category | `TAXO` | `CAT#<slug>` | — | `name, order`; seeded with the 7 from brief §2.3; article↔category stored as `categories[]` on the article copy |
| Tag | `TAXO` | `TAG#<slug>` | — | `name, count`; article↔tag stored as `tags[]` on the article copy |
| User profile | `USER#<sub>` | `PROFILE` | — | `name, picture?, headline?, profession?, role?, country?, city?, provider, emailPublic=false, email (private), createdAt` |
| Article image | `ART#<id>` | `IMG#<key>` | — | `s3Key, url, width, height, bytes, contentType, uploadedAt` |
| Subscriber | `SUB#<id>` | `META` | GSI1: `SUBSTATUS#<pending\|active\|unsubscribed>` / `<createdAt>`; GSI2: `SUBEMAIL#<sha256(email)>` / `SUB` | `name, email, country?, city?, userStatus (student\|professional)?, profession?, scope (all\|categories), categories[], channels{email{optedIn, confirmedAt?}, push{optedIn}}, consents[{channel, granted, at, textVersion, source}]` |
| Push subscription | `SUB#<id>` | `PUSH#<sha256(endpoint)>` | — | `endpoint, keys, createdAt` |
| Notification sent | `NOTIF#<articleId>` | `<subId>#<channel>` | — | Idempotency: conditional put before sending |
| View dedupe | `VIEW#<artId>#<visitorHash>` | `V` | — | TTL 30 min → a refresh within 30 min doesn't count |
| Reader | `READER#<artId>#<visitorHash>` | `R` | — | First time → `readers += 1` |
| Rate limit | `RL#<scope>#<who>` | `<window>` | — | Counter with TTL |

Integrity rules enforced with conditional writes/transactions: unique slug; one like per user per article; a reply's parent exists in the same article and its depth stays ≤ 3; series position unique within a series (re-numbered on reorder in one transaction); a user can only edit their own profile and edit/delete their own comments.

## 7. API (`blog-api`, HTTP API; JSON; CORS = site origin + localhost:3000/4321; methods GET/POST/PUT/PATCH/DELETE; allowed headers `content-type, authorization, if-match`; exposed header `etag`)

Auth column: — public · U signed-in user (JWT) · A admin (JWT and `cognito:groups` contains `admin`, checked in Lambda).

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /blog/export` | — | All published articles (`published` copies only) + series + taxonomy, for the build. Uncached, strongly-consistent reads |
| `GET /blog/stats?ids=a,b,…` | — | Counts for cards (≤ 50 ids) |
| `GET /blog/articles/{slug}/stats` | — | Counts for one article; 404 if not published |
| `POST /blog/articles/{id}/view` | — | `{visitorId}` → dedupe, increments views/readers |
| `GET /blog/articles/{id}/likes?cursor=` | — | People who liked (profile cards, 50/page) |
| `GET /blog/articles/{id}/comments?cursor=` | — | 10 threads/page, newest thread first, each with all its replies in tree order and author profile cards |
| `GET /users/{sub}` | — | Public profile card (never email unless `emailPublic`) |
| `GET /me` · `PUT /me` · `DELETE /me` | U | Own profile (created on first `GET /me`) · edit · delete account |
| `PUT /blog/articles/{id}/like` · `DELETE …/like` | U | Like/unlike (idempotent) |
| `POST /blog/articles/{id}/comments` | U | `{body, parentId?}` ≤ 2,000 chars; 5/min, 50/day per user |
| `PATCH /comments/{articleId}/{commentId}` · `DELETE …` | U (owner) / A | Edit own (marked "edited"); delete own (shows "[deleted]" if it has replies, otherwise removed); admin deletes any |
| `GET/POST /admin/articles` · `GET/PUT/DELETE /admin/articles/{id}` | A | List (all statuses, with stats) · create · read · save draft (autosave and manual; `If-Match: <version>` → 409 if a newer save exists) · delete never-published article |
| `POST /admin/articles/{id}/publish` · `/unpublish` | A | §5.1 (publish also serves "Update published article") |
| `GET/POST/PUT/DELETE /admin/series[/{id}]`, `PUT /admin/series/{id}/order` | A | Series CRUD + reorder |
| `GET/POST/PUT/DELETE /admin/categories[/{slug}]`, `GET/DELETE /admin/tags[/{slug}]` | A | Taxonomy |
| `POST /admin/images/upload-url` | A | `{articleId, contentType, bytes}` → presigned **POST** (server-chosen key, `content-length-range` 1 B–5 MB, exact Content-Type, 5-min expiry) |
| `POST /admin/images/import` | A | `{articleId, url}` → Lambda fetches an https image ≤ 5 MB, `image/*` only, 5 s timeout → S3 ("Copy to my storage") |
| `GET /admin/build` | A | Latest Amplify job status |
| `GET /admin/subscribers?status=&category=&channel=&q=&cursor=` · `GET/PUT/DELETE /admin/subscribers/{id}` | A | Subscriber management (50/page): view, change channels/status, remove |
| `POST /subscribe` | — | Form → creates/updates subscriber (same response whether or not the email exists); honeypot; 3/hour per IP hash |
| `GET /subscribe/confirm?token=` | — | Confirms the email channel |
| `GET/PUT /subscribe/preferences?token=` · `POST /subscribe/unsubscribe?token=` | — (HMAC token) | Manage/unsubscribe without an account; also the one-click `List-Unsubscribe-Post` target |
| `POST /subscribe/push` | — (token) | Store/replace a push subscription |

Throttling (stage defaults) **[call]**: 10 rps / burst 50; `POST /subscribe` and comment routes 2 rps / burst 5; `GET /blog/export` 1 rps; `PUT /admin/articles/{id}` 5 rps (autosave).

## 8. Frontend

### 8.1 Routes (all statically exported; live data fetched client-side)

| Route | Content |
|---|---|
| `/blog/` | Header (title, Subscribe button), search box, category chips (one category at a time + "All"), article cards (12 rendered statically, "Load more" from `/blog/index.json`), live counts per card. Search and category filter combine |
| `/blog/<slug>/` | Article (§8.3) |
| `/blog/series/<slug>/` | Series overview: name, description, ordered parts |
| `/blog/category/<slug>/` | Pre-rendered category listing (SEO); same UI as `/blog/` with the chip active |
| `/blog/rss.xml`, sitemap entries | Generated at build |
| `/admin/` | Admin app: Articles · Series · Categories & tags · Subscribers (sidebar built to accept more modules later). Unreachable for non-admins: the page shows "Not authorised" and every admin API rejects them |
| `/admin/edit/?id=<id>` | Editor (query param because the page is static) |
| `/account/` | Sign-in landing (callback), profile settings, delete account |
| `/subscribe/manage/?token=` | Preferences / unsubscribe |
| `/privacy/` | Privacy notice |

Portfolio integration: the nav gets `[ BLOG ]` → `/blog/` (on non-home pages, section links become `/#about` etc.); the Community section's "Writing" list shows the 3 latest blog articles from `blog.json`, linking internally; the footer gets Blog + Privacy links. `robots.txt` disallows `/admin/` and `/account/`; those pages are `noindex`.

### 8.2 Look and feel
- **The blog is the portfolio, not a separate site.** Exactly the same colours as every other page: **ink background, bone (off-white) text, copper accents**, ash for secondary text, and `--signal` used only as it is today. No new palette and no light reading mode. Same fonts (Anton for big titles, Inter Tight for text, JetBrains Mono for labels, nav, dates and counts), same emblem, nav, footer, sound toggle, focus ring and button styles.
- Same motion language as the rest of the site: Lenis smooth scroll, `data-reveal` line reveals, nav hover/click sounds, all off under reduced motion. Only the 3D drum stays on the home page alone (it is the hero's feature, and article pages stay fast).
- Readability inside that identity: article text column `max-width: 70ch`, Inter Tight 18–20 px / line-height 1.7 in bone on ink; headings in Inter Tight bold (Anton for the article title only, like section titles elsewhere); code blocks on a slightly raised ink surface in JetBrains Mono, with a highlight theme built from the palette (copper, copper-hi, bone, ash); tables and quotes use the site's existing ruled-row and copper-rule styles.
- Card and page layouts take *structure* from DEV Community and AWS Skill Builder; nothing is copied, and everything is drawn in the portfolio's style.
- Loading, empty, success and error states for every list and action (brief §10.5): skeleton cards, "No articles in this category yet", "No comments yet — start the conversation", toasts for saved/posted/deleted, inline retry on failure.

### 8.3 Article page
Title, description, author chip (headshot, name, headline), publication date (or original date), "Updated <date>" if updated after publish, estimated reading time (words ÷ 230), category chips, tags, counts (views · readers · likes · comments).
Series box (if any): "This article is part of the **<series>** series", "Part N of M", collapsible ordered list with the current part highlighted, Previous / Next links; also repeated at the bottom. Order follows the series position, not publication dates.
Body: pre-rendered HTML (§8.5). Heading anchors.
Engagement bar (sticky at the side on desktop, bottom bar on mobile): Like (count; opens sign-in if signed out), "Liked by" list (avatars → profile card popover), Comments count (jumps to comments), Share.
Share: `navigator.share` when available (phone share sheet → WhatsApp etc.); otherwise buttons: Copy link, LinkedIn, X, WhatsApp, Facebook, Email — plain intent URLs, no third-party scripts.
Related: up to 3, computed at build (shared tags ×2 + shared categories, excluding the same series, newest wins ties).
Comments (§8.6). JSON-LD `BlogPosting`, OG/Twitter tags with the cover image (fallback `/og.png`), self-canonical URL.

### 8.4 Admin editor (DEV Community editor as functional reference)
Layout, top to bottom: **Write | Preview** tabs · save indicator · cover image (upload/remove) · Title · Description (word counter, max 150 words) · toolbar · body · Tags · Categories · Series · "Originally published" date (optional) · action bar.
- **Body = Markdown `<textarea>` + formatting toolbar** **[call]** (the same model DEV Community uses; light, accessible, Markdown stays the source of truth). Method 1: type Markdown directly. Method 2: toolbar buttons H1, H2, H3 (H4–H6 by hand), bold, italic, strikethrough, highlight (`==text==`), ordered list, unordered list, quote, link, inline code, code block (language prompt), table (3×3 template), image (upload), divider. Each button wraps the selection or inserts at the cursor, keeps focus, and is undoable (`execCommand('insertText')`, falling back to `setRangeText`). Shortcuts: Ctrl/⌘+B, I, K, Shift+K (code block). Both methods mix freely: type Markdown, select text, click Bold, keep typing.
- **Live preview** renders with the exact same pipeline and CSS as the public page (`<ArticleBody html>`), so the published page matches.
- **Images**: toolbar button, paste, or drag-drop → client-side resize to max 1600 px wide WebP (GIFs uploaded as-is to keep animation) → presigned POST to S3 → inserts `![alt text](https://<media-cdn>/articles/<id>/<uuid>.webp)` at the cursor (placeholder `![Uploading…]()` while in flight; replaced, or removed with a visible message on error). Accepted: JPEG, PNG, WebP, GIF; ≤ 5 MB after resize; SVG rejected. Metadata saved as an Image item; the file lives only in S3.
- **Upload `.md`**: an "Upload Markdown file" button on the article list (creates a new draft) and inside an empty editor. Parsed by the Markdown parser, not AI. YAML front matter fills fields when present: `title, description, tags, categories, cover_image, series, date` (→ "Originally published"). Any other keys, including `published`, are ignored; uploading never publishes. No front-matter title → the first `# H1` becomes the title and is removed from the body. No description → the field stays empty with a prompt to write one. Tags are matched to existing tags case-insensitively; new ones are created on save. `series` is matched by name, or "Create new series" is pre-selected. Images linked from the web → banner "N images are hosted elsewhere — Copy to my storage" (calls `/admin/images/import`, rewrites URLs). Images with a local path → listed with "Upload this image" pickers. `{% … %}` liquid tags → listed in a warning; rendered as plain links. After upload, the article is edited and published exactly like one written in the editor.
- **dev.to export helper** (one-off, run locally): `node web/scripts/devto-export.mjs joshuaer [outDir]` lists his published articles via `GET https://dev.to/api/articles?username=…` (paged), fetches each one's `body_markdown` from `GET /api/articles/{id}`, and writes `outDir/<slug>.md` (default `devto-export/`, gitignored) with front matter `title, description, tags, cover_image, series, date`. He then uploads each file (several files at once supported) and clicks "Copy to my storage" for the images. Nothing is published automatically.
- **Tags**: combobox with autocomplete from existing tags, Enter/comma to create, × to remove, max 4, lowercase `a-z0-9-`. **Categories**: 1–3 checkboxes from the admin-managed list. **Series**: radio *Standalone* / *Existing series* (select) / *New series* (name + optional description); a new part goes last by default; order is editable in the Series manager (up/down buttons, keyboard accessible).
- **Automatic draft saving** (brief §5.7):
  - Every change (title, description, body, tags, categories, series, cover, image references) is copied to `localStorage` right away (key `blog.draft.<id>`). A new, never-saved article gets its id from `POST /admin/articles` on the first keystroke.
  - Server save after **1.5 s without typing** (and at most every 10 s while typing continuously) via `PUT /admin/articles/{id}` with `If-Match: <version>`.
  - Indicator: *Saving… / Saved 12:04 ✓ / Offline — saved on this device / Save failed — retrying* (error state visible and announced).
  - Network loss → changes stay on the device; retries with backoff and immediately on the browser's `online` event, then shows *Synced*.
  - On open: if the device copy is newer than the server's `savedAt` and different, offer "Restore unsaved changes from this device?" with a preview.
  - **Conflict** (409: another tab or device saved a newer version) → dialog *Keep mine (overwrite)* / *Load the newer version* / *Compare side by side*. Never silent.
  - Leaving the page with unsynced changes asks for confirmation.
  - Autosave writes only `draft`, never `published`.
- **Actions**: *Save draft* (saves now), *Publish* (first time; confirms slug + "Notify subscribers" checkbox), *Update published article* (shown when live and the draft differs from the live copy), *Unpublish*, *Delete* (never-published only). Publish runs a check in the editor and again in the Lambda: title, description (≤ 150 words), ≥ 1 category, body not empty, no images still uploading, **every image (body and cover) on the media CDN** (the editor offers "Copy to my storage" for any that aren't; this keeps CSP `img-src` tight), plus a PII-pattern warning that can be overridden.
- **Article list** (brief §9.1): clear status badges and filter tabs *Drafts / Published / Unpublished*, plus "Published · unpublished changes" when a live article has newer draft edits; columns title, category, series/part, date, views, readers, likes, comments; build status; buttons New article, Upload Markdown.

### 8.5 Markdown pipeline (one module, `web/src/lib/markdown.ts`, used at build and in the editor preview)
`unified` → `remark-parse` → `remark-gfm` (tables, strikethrough, task lists, autolinks) → small `==highlight==` → `<mark>` plugin → `remark-rehype` (no raw HTML pass-through **[call]**) → `rehype-sanitize` (GitHub schema + `mark`, code `className` for languages, `img` only `https:` sources) → `rehype-slug` + heading autolinks → `rehype-highlight` (after sanitize, so its spans are trusted) → links get `rel="noopener noreferrer"`, and external ones `target="_blank"` → HTML string.
Raw HTML in Markdown is **not rendered** (escaped). This also blocks `<script>`, `onerror=` and `javascript:` URLs. A test corpus of XSS payloads must render inert. Public pages ship only the HTML, not the renderer.
Comments use a **restricted** pipeline: paragraphs, bold, italic, inline code, code blocks, links (`rel="nofollow ugc noopener"`); no images, headings or tables.

### 8.6 Accounts and engagement UI
- "Sign in" (nav, like button, comment box) → Cognito managed login (Google button + email code). Auth code + PKCE via `oidc-client-ts` **[call]** (a well-tested library rather than hand-written OAuth). Access/ID tokens in memory; refresh token in `localStorage` with Cognito refresh-token rotation on.
- First sign-in → `/account/` invites the optional profile fields (profession, current position/role, headline, country, city, "show my email on my profile" off by default); Google name and picture pre-filled. Email-code users give their full name at sign-up (required attribute). All fields editable later.
- Profile card popover (from the likers list, comments and replies): picture or initials, name, headline, profession/role, country; email only if made public. No full profile page (this is not a social network or recruiting platform). **[call]**
- **Threaded comments** (brief §7.2):
  - Newest thread first **[call]**, 10 threads per page with "Load more"; total count (comments + replies) in the heading.
  - Replies are indented under their parent with a copper thread line, up to **3 levels** (comment → reply → reply to reply). "Reply" on a level-3 comment adds a sibling at level 3 starting with `@Name`, so threads never get deeper.
  - Each comment shows the avatar, name, headline (all open the profile card), date/time ("2 h ago", exact date on hover), text, and a **Reply** action; plus **Edit/Delete** on your own ("edited" marker) and **Delete** on any for the admin.
  - A deleted comment that has replies shows "[deleted]" so the thread stays readable.
  - The reply box opens inline under the comment. Signed-out readers can read everything and see "Sign in to comment".

### 8.7 Subscribe UI
Subscribe button on `/blog/` and at the end of every article → dialog: name*, email*, country, city, Student / Working professional (→ job title field), topics: *Everything* or chosen categories, channels: ☐ Email updates ☐ Browser notifications (each with its own consent text; nothing pre-ticked), honeypot field. Browser notifications → `Notification.requestPermission()` only after the click, then `pushManager.subscribe` with the VAPID public key. On iPhone outside Home Screen mode: "Add to Home Screen to get notifications here, or choose email". **Until Phase 9 the email channel is hidden**; the dialog offers browser notifications only, with "Email updates coming soon". **[call]**

## 9. Notifications
- Trigger: first publish with "Notify subscribers" ticked (optional on later updates).
- `blog-notify` worker (SQS batch 1): checks the page is live, queries active subscribers (GSI1 `SUBSTATUS#active`), keeps those with scope `all` or overlapping categories, and for each channel they opted into, writes the `NOTIF#` idempotency item, then sends:
  - **Email** (Phase 9): SES `SendEmail`, simple branded HTML + text, article title/description/link, footer with preferences + unsubscribe links, `List-Unsubscribe` headers. Throttled to the SES account rate.
  - **Push**: `web-push` with VAPID; payload `{title, body, url}`; `404/410` responses delete that push subscription.
- `ponytail:` one worker loops over subscribers; fine up to ~2,000 subscribers within the 15-min Lambda limit. Upgrade path: fan out one SQS message per 100 subscribers.
- Service worker `/sw.js`: only `push` and `notificationclick` handlers (no caching). Minimal `manifest.webmanifest` for iOS Home Screen push.
- Consent records: each channel stores `{granted, at, textVersion, source}`; a withdrawal appends a record. Unsubscribe turns the channel off; "remove me entirely" deletes the record and keeps only a hashed suppression entry. Nothing is ever sent to a channel without a recorded grant.

## 10. Security, privacy, cost

- **Authorization in Lambda** for every write; admin = Cognito group `admin` (Josue's account added once by CLI after his first Google sign-in). JWT authorizer on all `U`/`A` routes. Users can't modify another user's profile or comments (owner check on every write).
- **CSP update** in `customHttp.yml`: `connect-src` + blog API host, Cognito domain, the media bucket's S3 regional endpoint (presigned POST target), media CloudFront domain; `img-src` + media CloudFront domain + `lh3.googleusercontent.com` (Google avatars) + `blob:` (already there; upload placeholders); `script-src` + `'wasm-unsafe-eval'` (Pagefind); `form-action` + Cognito domain; `worker-src 'self'`. `/admin/*` additionally gets `X-Robots-Tag: noindex`. In the editor preview, images not yet in his storage are blocked by CSP by design and shown as a "Copy to my storage" placeholder.
- **S3**: private, Block Public Access on, CloudFront-only access (OAC), SSE-S3, CORS allows POST from site origins only. Keys are chosen by the server, never the client. `ponytail:` orphaned images (uploaded then removed from the text) are kept; add a cleanup job if storage grows.
- **Input limits**: title ≤ 150 chars, description ≤ 150 words, body ≤ 200 KB, comment ≤ 2,000 chars, profile fields ≤ 120 chars, request bodies ≤ 256 KB (admin) / 8 KB (others).
- **Privacy**: emails never in public responses unless opted in; IPs and visitor IDs stored only as salted SHA-256 hashes with TTL; `/privacy/` explains it; account and subscription deletion supported.
- **PII guard**: `check-pii` keeps scanning `src/` and `out/` but skips `out/blog/**`, `out/pagefind/**` and `web/.blog/`; the editor warns at publish instead.
- **Monitoring**: alarms → existing `ops-alerts` (imported by ARN) for each Lambda's errors, API 5xx, `blog-notify` DLQ depth > 0; Amplify build-failure email notification; the existing canary also checks `/blog/` (200 + marker text). No second canary (saves ~$0.74/month).
- **Cost estimate (before domain)**: Cognito Essentials free ≤ 10k MAU; DynamoDB/Lambda/API/SQS ~$0; S3 + CloudFront free tier; Secrets Manager $0.40; Amplify builds ~$0.04 per publish → **< $1–3/month**. SES after Phase 9: $0.10 per 1,000 emails. Existing $5 budget stays.

## 11. Testing
- **Vitest unit**: markdown pipeline (rendering parity cases + XSS corpus); `.md` upload parsing (with/without front matter, H1 fallback, `date`, local and web images, liquid tags); dev.to export mapping (API JSON → front matter); toolbar transforms; autosave state machine (debounce, max interval, offline queue, `online` resync, restore prompt, 409 conflict); comment tree building and depth rule; series ordering; related-articles scoring; view dedupe; every Lambda handler with `aws-sdk-client-mock` (authZ matrix: anonymous / user / other user / admin per route; conditional-write failures; validation); stack assertions.
- **Playwright** (fixture build + mocked API via `page.route`):
  - Reader: blog index, search + category filter together, article page incl. series nav and share.
  - Editor: write, toolbar + typed Markdown mixed, preview parity, `.md` upload, image upload against a mocked presign, autosave + reload restore, offline then online resync, conflict dialog, publish / update / unpublish, drafts vs published badges.
  - Engagement: like/unlike, comment, reply, reply-to-reply, edit/delete own, with a fake signed-in session; admin pages refuse a non-admin session.
  - Subscribe dialog: no permission prompt before the click.
  - axe on all new routes, the reduced-motion run, and a check that blog pages use the same palette tokens as `/`.
- **Live smoke** after each phase deploy: real publish → page live → counts work; real push notification to a test browser.

## 12. Phasing (each ends working end to end; reviewer gate after each)

| Phase | Delivers | Ends when |
|---|---|---|
| **5 — Publishing pipeline** | `BlogStack` (table, media bucket + CloudFront, Cognito pool + Google IdP + `admin` group, blog-api, blog-admin + blog-public basics, rebuild trigger), markdown pipeline, admin app (article list with draft/published badges, editor, toolbar, live preview, images, `.md` upload, dev.to export helper, tags/categories/series, automatic draft saving with offline recovery and conflicts, publish/update/unpublish, build status), basic `/blog/` list and `/blog/<slug>/` page in the portfolio's look | Josue writes an article with images in `/admin/`, closes the tab mid-sentence, reopens without loss, publishes, and it is live at `/blog/<slug>/` with a correct link preview; his dev.to articles are exported and uploaded as drafts with their images in his storage |
| **6 — Reader experience** | Full blog index (cards, counts, search, category filters + pages), article page complete (series box, related, views/readers, share, JSON-LD/OG), series pages, RSS, sitemap, nav/footer/Writing integration, admin engagement stats, privacy page, canary check | Lighthouse targets met; every bullet of brief §2.1–§4.2 has a passing e2e test |
| **7 — Accounts & engagement** | blog-user Lambda, pre-sign-up account-linking Lambda, sign-in UI, profiles + cards, likes + likers list, threaded comments with replies (3 levels), edit/delete own, admin moderation, account deletion, author comment alerts; email OTP built and tested with SES sandbox-verified addresses only | A Google user likes, comments and replies to a reply; others see their profile card; Josue gets an alert and can delete a comment |
| **8 — Subscriptions & notifications** | blog-subscribe + blog-notify, subscribe dialog, preferences/unsubscribe pages, service worker + push, subscriber admin; email channel built but hidden | A push subscriber to *DevOps* gets a notification for a DevOps post and none for a Networking post |
| **9 — Domain & email go-live** *(starts when Josue buys the domain)* | Amplify custom domain, SES domain identity (DKIM, custom MAIL FROM, DMARC), SES production-access request, Cognito email via SES + email OTP on, email subscriptions + newsletters on, all URLs/CSP/CORS/OAuth redirects updated | Email sign-in and email notifications work for any address |

## 13. Owner actions (cannot be done by the agent)
1. **Google Cloud OAuth client** (Phase 5): create a "Web application" OAuth client in Google Cloud Console with the redirect URI we give you; send the client ID; put the secret into Secrets Manager with the command we give you (never paste it into chat or git).
2. First sign-in to `/admin/` with Google, so we can add your account to the `admin` group.
3. Run the dev.to export helper and upload the files (Phase 5; we can run the export for you, the uploads are yours).
4. Confirm SNS subscription emails for comment alerts (Phase 7).
5. Buy the domain and tell us registrar + name (Phase 9); approve the SES production request text before it is sent.
6. Optional: set `canonical_url` on your old dev.to posts to the new blog URLs.

## 14. Left to the builder
Exact component breakdown, file names beyond those stated, CSS details within the visual identity, Lambda code structure, test file layout, ULID/hash helpers, pagination cursor format, email HTML template design.

## 15. Requirements traceability (final brief, 8 Dec 2026 → this design → phase)

| Brief § | Requirement | Design § | Phase |
|---|---|---|---|
| 1 | Interactive platform inside the portfolio; admin without code changes; integrates with existing architecture, design, auth, database, backend | 1, 3.1, 4, 5, 8.2 | 5–8 |
| 2.1 | Blog homepage; cards (title, description, date, category, tags, image, views, likes, comments); responsive; only published public | 8.1, 8.3, 6 (Article), 7 (`/blog/stats`) | 5 (basic), 6 |
| 2.2 | Search by title, keywords, tags, content | 4 (Pagefind), 8.1 | 6 |
| 2.3 | Category filters; categories add/edit/remove in admin; search + filter together | 6 (Category), 7 (`/admin/categories`), 8.1 | 5 (admin), 6 (filters) |
| 3.1 | Title, description, author, published, last updated, reading time, categories, tags, views, likes, comments | 8.3 | 5 (basic), 6 |
| 3.2 | Like, like count, likers, read/add comments, **reply**, comment count, share (copy link, social, messaging) | 8.3, 8.6, 7 | 6 (share), 7 |
| 3.3 | Views counter; total vs unique readers; no inflation from refreshes | 6 (View dedupe, Reader), 7 (`/view`) | 6 |
| 3.4 | Related articles; series prev/next; recommendations | 8.3 | 6 |
| 4.1 | Standalone / existing / new series by name; automatic association; no manual linking | 8.4 (Series), 6 (Series) | 5 |
| 4.2 | "Part of … series" notice, all parts, current part, prev/next, series overview, auto-append, ordering independent of dates | 8.1, 8.3, 6 (GSI2 position) | 6 |
| 5 | Manage Blog in admin; create/edit/preview/publish/unpublish; DEV editor researched as reference; portfolio identity | 8.4; DEV editor guide reviewed 8 Dec 2026 (front matter, ≤ 4 tags, series by name, image upload snippet, preview) | 5 |
| 5.1 | Title; description ≤ 150 words; Markdown typing + toolbar (H1–H3, bold, italic, strikethrough, highlight, lists, quote, link, inline code, code block, table, image, divider) working together; correct rendering | 8.4, 8.5 | 5 |
| 5.2 | Live preview, write/preview switch, preview = published (formatting, headings, links, images, code, highlighting, tables, lists, quotes) | 8.4 (Preview), 8.5 | 5 |
| 5.3 | `.md` upload → title/description/body; front matter; formatting + images kept; manual description; never auto-publish; edit then publish; parser not AI | 8.4 (Upload `.md`, dev.to helper) | 5 |
| 5.4 | Tags: select, create, multiple, remove | 8.4 (Tags) | 5 |
| 5.5 | Series selection after tags | 8.4 (Series) | 5 |
| 5.6 | Image upload to S3 via presigned upload; inserted at cursor; preview + published; order preserved; metadata in DB, file in S3; no credentials in frontend; validation, size limits, errors | 7 (`/admin/images/*`), 8.4 (Images), 6 (Article image), 10 | 5 |
| 5.7 | Automatic draft saving of all fields + image refs; indicator, confirmation, error; debounce; backend persistence; offline local copy + resync; conflict handling without silent overwrite; never auto-publishes | 8.4 (Automatic draft saving), 6 (Article `version`), 7 (`If-Match`) | 5 |
| 5.8 | Save as Draft, Publish, Update Published, Unpublish; drafts vs published; only published public | 5.1, 6 (Article), 8.4 (Actions) | 5 |
| 6.1 | Google sign-in via Cognito; passwordless email (name + email, code) | 4, 5, 8.6 | 7 (Google + sandbox OTP), 9 (OTP for everyone) |
| 6.2 | Optional profile fields, editable later, Google info pre-filled | 6 (User profile), 8.6 | 7 |
| 6.3 | Profile preview (name, picture, headline, profession/position, country); email private unless opted in; not a recruiting platform | 8.6, 7 (`/users/{sub}`) | 7 |
| 7.1 | Like/unlike, count, no duplicates, likers list, profile preview | 6 (Like), 7, 8.3 | 7 |
| 7.2 | Threaded comments: post, read, reply, replies under parents, profile preview, count, Reply action, parent-child kept, depth limit, shows name/picture/headline/content/date/Reply, edit/delete own, admin moderation | 6 (Comment / reply), 7, 8.6 | 7 |
| 8.1 | Subscribe button + form (required name/email; optional country, city, student/professional + job title) | 8.7 | 8 |
| 8.2 | All content or selected categories; category-matched notifications | 6 (Subscriber), 9 | 8 |
| 8.3 | Independent push and email consent; native permission prompt; desktop + mobile; unsubscribe and update preferences; consent records honoured | 8.7, 9, 6 (Subscriber `consents`) | 8 (push), 9 (email) |
| 9.1 | Manage Blog: list, create, import `.md`, edit, preview, publish, drafts, unpublish, tags/categories, series, engagement stats; drafts clearly distinguished | 8.1 (`/admin/`), 8.4 (Article list), 7 | 5 (stats in 6) |
| 9.2 | Manage Subscribers: list, name/email, profile info, categories, preferences, status, manage/remove; dashboard extensible; no unrelated modules | 7 (`/admin/subscribers`), 8.1 | 8 |
| 10.1 | Codebase assessment (frontend, backend, DB, auth, AWS, admin, reusable parts, API conventions, deployment) | 3.1 | done (this doc) |
| 10.2 | Recommended architecture (Cognito + Google, passwordless, DB, series records, Markdown editor/parser, S3 presigned, likes, parent-child comments, email, Web Push, debounced drafts with local recovery) | 4, 5, 6, 8.4, 9 | 5–9 |
| 10.3 | Entities and relationships; constraints and indexes | 6 (every brief entity mapped; integrity rules) | 5–8 |
| 10.4 | Backend authZ, admin-only article/subscriber management, own-profile/own-comment rules, no duplicate likes, private data, file validation, secure uploads, Markdown/HTML sanitising, XSS, no secrets in frontend | 7 (Auth column), 8.5, 10 | 5, 7, 8 |
| 10.5 | Responsive, scalable, maintainable, secure, accessible, SEO, consistent design; pagination; loading/empty/success/error states | 7 (cursors), 8.1–8.3, 8.2 (states), 10, 11 | all |
| 11 | Integrated, end-to-end, no mock data in the site, no admin exposure, no public drafts, no auto-publish on import, no consent-less notifications, no private-data exposure, persistence | 2.5, 4, 5.1, 8.4, 8.7, 9, 10 | all |

## 16. Change after approval (owner, 9 Dec 2026): the admin is its own site

The owner doesn't want the admin to be a predictable route like `/admin/`. Attackers look for that path first and then go after the login page.

- **Separate Amplify app.** The admin is a second Amplify app built from the same repo and the same `web` folder, with `SITE_TARGET=admin`. Next `pageExtensions` keeps the two builds apart: admin pages are `*.admin.tsx`, so the portfolio build never contains them.
- **Address.** Until the domain is bought, the admin lives at its own `amplifyapp.com` URL. After that, it moves to a subdomain whose name doesn't say "admin" (Phase 9).
- **Nothing in the portfolio points to it.** The portfolio's HTML, JS, robots.txt, sitemap and headers contain no admin path, link or API URL.
- **Separate API and sign-in.** Admin calls go to a separate HTTP API, `blog-admin-api`. Its JWT authorizer accepts only a separate admin Cognito app client, which is Google-only and calls back only to the admin URL. The Lambda still checks the `admin` group.
- **Addresses stay out of git.** The repo is public, so the admin URL, admin app ID, admin API URL and admin client ID are never committed.
- **This is an extra layer, not the main protection.** The main protection is unchanged:
  - The admin has no password to guess, because sign-in is Google only. The owner's Google account (with 2-Step Verification) is the key.
  - The server checks the admin group on every call.

  Hiding the address only cuts down on automated scanning. Anyone who reads the public repo learns that an admin site exists, but not where it is.
