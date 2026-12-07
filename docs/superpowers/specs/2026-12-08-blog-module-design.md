# Blog & Articles Module — Design

Date: 8 Dec 2026 · Owner: Tiaya Fotseu Josue · Status: **draft, awaiting owner approval**
Source brief: `docs/superpowers/specs/2026-12-08-blog-module-brief.md` (owner's text, verbatim), referred to below as **the brief** (§ numbers = brief sections).
Builds on: `docs/superpowers/specs/2026-11-06-talking-drum-portfolio-design.md` (visual identity, constraints) and the live system (Amplify app `d2edrxdeaouf1j`, CDK stack `TalkingDrumStack`).

Calls marked **[call]** were made by the builder and not discussed with the owner; the owner can overturn any of them.

---

## 1. Intent

The challenge is over. The portfolio is now Josue's long-term home on the web, showing him as a **community leader and builder**. From now on he **writes and publishes his articles in his own admin editor, on his own site**, and people read his articles and see his work there, without going to another platform. External platforms (dev.to and others) are only **inspiration for the experience**, not a source of content and not a place he posts to.

The blog is therefore:
- **his publishing platform.** He writes, illustrates and publishes from the admin editor (or starts from a `.md` file on his computer), without touching code.
- **a reading experience** inspired by DEV Community and AWS Skill Builder, **in exactly the same look as the rest of the portfolio**. It is a section of the portfolio, not a separate site.
- **a small community** around his writing: readers sign in, like and comment, and can see who else is in the conversation.
- **his own audience.** Subscribers get an email or browser notification when he publishes, so the audience he builds belongs to him and not to a platform.

## 2. Product analysis (PM view)

### 2.1 Who it serves

| Persona | Wants | Implication |
|---|---|---|
| **Josue (author/admin)** | Write in the editor, drop images in, optionally start from a `.md` file, save drafts, publish in one click | Admin editor is the most important screen |
| **Reader from a shared link** (LinkedIn/WhatsApp/X) | Fast article page on a phone over 3G, clean reading, code that's readable | Article pages must be pre-built HTML with correct share previews; light, no 3D |
| **Community member** (students he mentors, AWS community) | Like, comment, see who else is engaged | Lightweight sign-in (Google or email code), public profile card, simple comments |
| **Subscriber** | Hear about new posts in topics they care about, unsubscribe easily | Category-filtered notifications, one-click unsubscribe, consent records |
| **Recruiter / organiser** | See depth of knowledge quickly | Categories, series and search make the body of work browsable |

### 2.2 Success looks like
1. Josue publishes an article from `/admin/` in under 2 minutes of clicks, and it is live with a correct LinkedIn preview within ~5 minutes, with no code change and no git push.
2. Uploading a `.md` file fills title, description and body (formatting and images preserved) in a few seconds, ready to edit and publish.
3. A reader on a mid-range phone opens an article and can read it in < 2.5 s (LCP), Lighthouse mobile ≥ 90 perf / ≥ 95 a11y on `/blog/` and an article page.
4. A visitor moving between the portfolio and the blog can't tell where one ends: same colours, type, nav, footer and motion.
5. A subscriber who chose only *DevOps* is never notified about a *Networking* post.

### 2.3 Gaps in the brief that this design fills (to make it complete and robust)

| Gap | Added | Why |
|---|---|---|
| Drafts vs. live content (brief §10.4) | An article keeps a **draft copy** and a **published copy**. Editing a live article never changes the public page until "Update published article". | Half-written edits must never reach readers |
| Not losing unsaved text | The editor keeps a copy of unsaved changes in the browser and warns before leaving the page with unsaved changes; "Save as Draft" refuses to overwrite a newer save from another tab **[call]** | Small safety net; full autosave is not in the revised brief |
| Cover image | Optional cover image field (cards in brief §2.1 need a "featured image") | Cards and share previews |
| URL slug | Slug generated from the title, editable until first publish, then **locked** | Changing a URL after sharing breaks every link |
| Images inside an uploaded `.md` file | Images the file links from the web get a **"Copy to my storage"** button; images with a local path (e.g. `./img/diagram.png`) get an "Upload this image" picker. Both end up in his S3 bucket | Every published image is served from his own storage, so it never breaks when another site changes, and the CSP stays strict |
| Canonical URL | Blog pages always declare themselves as the original (self-canonical) | His site is the home of his writing |
| One person, two sign-in methods | Google and email-code sign-ins with the same verified email are **one account**: a Cognito pre-sign-up Lambda links the identities (`AdminLinkProviderForUser`) **[call]** | Otherwise one person gets two profiles and can like twice |
| Double opt-in | Email subscriptions are confirmed by a link before any newsletter is sent | Required for SES good standing and spam-folder avoidance; proves consent |
| One-click unsubscribe | Every email carries an unsubscribe link and `List-Unsubscribe` / `List-Unsubscribe-Post` headers | Gmail/Yahoo bulk-sender requirements |
| Notifying before the page exists | Notifications go out only after the new page actually returns 200 | Rebuild takes ~4 min; a link that 404s is a bad first impression |
| Comment notifications to the author | New comment → email to Josue via SNS (works today without SES) | He needs to answer and moderate |
| Comment moderation | Authors can delete their own comment; the admin can delete any comment **[call]** | Minimum protection against spam and abuse on a public page |
| Account deletion | A signed-in user can delete their account; comments become "Deleted user" | Privacy basics |
| Privacy page | `/privacy/` listing what is stored and why | Needed for Google sign-in consent screen and subscription consent |
| RSS feed | `/blog/rss.xml` | Lets readers and other platforms follow the blog; zero cost |
| Personal data in articles | Publish-time warning if the body matches the PII patterns; build PII scan excludes `out/blog/` (articles may contain AWS example keys) | Keeps the existing PII guard without blocking legit technical content |
| Spam/abuse | Sign-in required to like/comment; per-user comment rate limit; subscribe form honeypot + per-IP rate limit | Cheap protection without paid WAF |
| Domain dependency | Email features are built and tested now but **switched on only after the domain is bought and SES production access is granted** (Phase 9) | SES approval and deliverability need a domain the owner controls |

### 2.4 Non-goals (this module)
- Multiple authors, guest posts, editorial workflow, scheduled publishing.
- Liquid/embed tags (YouTube, CodePen, …) — imported ones degrade to links.
- Comment images, reactions other than "like", direct messages, follower graphs, job/recruiting features (brief §6.3).
- Paid newsletter, analytics dashboards beyond per-article counts, A/B tests.
- Full-text search on comments.
- Offline reading / PWA caching (a manifest is added only so iPhone users can enable push).

### 2.5 Anti-goals (failure even if it "works")
- Losing a draft, or a half-written edit appearing publicly.
- Publishing or notifying anyone without an explicit click.
- Any XSS path: article, comment, profile or imported Markdown executing script.
- Exposing a subscriber's or user's email publicly without their opt-in.
- Breaking the existing site (drum, 3D, Lighthouse scores, canary).
- A blog that looks like a different website from the portfolio.

### 2.6 Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| SES production access refused | Medium | Google sign-in and browser push don't need SES; retry with a domain, DKIM, DMARC and a clear use case (Phase 9) |
| iPhone readers can't get push unless the site is on their Home Screen | Certain | Explain it in the form; email covers them |
| Rebuild fails → new article not live | Low | Old site stays live (Amplify keeps last good build); admin shows build status; Amplify build-failure email alert |
| Amplify build minutes grow with every publish | Low | ~4 min/publish ≈ $0.04 at $0.01/build-min (free tier/credits depend on account age) |
| Spam comments | Medium | Sign-in required, rate limits, admin delete, email alert per comment |
| Cost creep | Low | Estimate < $3/month before domain (§10); existing $5 budget alarms stay |

## 3. Constraints (inherited + new)

- Keep everything that works: Next.js 16 static export on Amplify `WEB`, CDK v2 TypeScript in `infra/`, `us-east-1`, default AWS profile, Vitest + Playwright + axe, palette/fonts/emblem, accessibility rules (WCAG 2.2 AA, reduced motion), PII guard, CSP headers in `customHttp.yml`.
- `TalkingDrumStack` keeps all its resources; the blog gets its own stack. Two small, deliberate edits to it: the canary script also checks `/blog/`, and the `ops-alerts` topic ARN is exported (CfnOutput/SSM parameter) so `BlogStack` can import it with `Topic.fromTopicArn` for its alarms.
- No AWS credentials or secrets in frontend code; all authorization enforced in Lambda.
- Content facts about Josue still come from `plan.md`; article content comes from Josue via the admin.
- Domain: none yet. Owner buys one **after** this module is built and tells us where; Phase 9 then wires it up and files the SES production request.
- No deadline pressure: quality over speed, one module at a time, each phase ends working end to end.

## 4. Approaches considered (decided)

| | How an article page exists | Verdict |
|---|---|---|
| **A. Rebuild on publish + serverless backend** | Publish → DynamoDB → Lambda starts an Amplify build → pages regenerate as static HTML (~4 min). Everything live (counts, likes, comments, accounts, admin) talks to the API from the browser. | **Chosen by owner (8 Dec 2026).** Best SEO and share previews, no server cost, keeps the working site untouched. Cost: ~4-min publish delay; editor preview is instant. |
| B. Switch Amplify to server rendering | Instant publish | Amplify SSR supports Next.js 12–15 (AWS docs "Amplify support for Next.js", checked 8 Dec 2026); site runs 16 → downgrade or self-host. Migration risk + monthly compute. Rejected. |
| C. Render articles only in the browser | Instant, simplest | Weak Google indexing, blank LinkedIn/WhatsApp/X previews — defeats the purpose. Rejected. |

How A meets brief §10 items 1–3 ("do not hardcode articles", "retrieve articles from the backend", "store persistently"): no article is ever in the source code or git. Articles live only in DynamoDB (images in S3). Every publish pulls them from the backend API into fresh pages, and everything that changes while a page is open (views, likes, comments, unpublished state) is fetched from the backend when the page loads.

Other decided calls:
- **Database: DynamoDB single table** **[call]** — already in the stack, ~$0, conditional writes enforce "one like per user" and unique slugs. A relational DB would cost $15–45/month minimum.
- **Search: Pagefind** **[call]** — index generated at build over the article pages, searched in the browser, loads only when the search box is used, supports category filters. Free and fast.
- **Auth: Amazon Cognito (Essentials tier) with managed login** **[call]** — Google as identity provider; passwordless email one-time code. Managed login is required for Cognito's built-in passwordless UI. Branded to the palette.

## 5. Architecture

```
                          ┌──────────────────────── Amplify Hosting (static, CloudFront) ───────────────────────┐
Reader / Josue ──HTTPS──▶ │ / (portfolio) · /blog/ · /blog/<slug>/ · /blog/series/<slug>/ · /blog/rss.xml        │
                          │ /admin/ (client app) · /account/ · /privacy/ · /sw.js · /_pagefind/                   │
                          └───────────────▲─────────────────────────────────────────────────────────────────────┘
                                          │ amplify:StartJob (rebuild on publish/unpublish)
                                          │ build fetches GET /blog/export (published articles)
Browser ──JWT──▶ API Gateway HTTP API "blog-api" (JWT authorizer = Cognito) ──▶ Lambdas
                    │                                                         blog-public    (reads, views, stats)
Browser ──▶ Cognito managed login ◀─ Google IdP                                blog-user      (me, profile, likes, comments)
   (auth code + PKCE)    (email OTP via SES — Phase 9)                        blog-admin     (articles, series, taxonomy, images, subscribers, rebuild)
                                                                              blog-subscribe (subscribe, confirm, preferences, unsubscribe)
                    DynamoDB "Blog" (single table, 2 GSIs, TTL)  ◀────────────┘
                    S3 "blog-media" (private) ──▶ CloudFront (OAC) ──▶ images in articles
                    SQS "blog-notify" (+DLQ) ──▶ blog-notify Lambda ──▶ SES (email, Phase 9) · Web Push (VAPID)
                    SNS "blog-author-alerts" ──▶ Josue's email (new comments)
                    CloudWatch alarms ──▶ existing ops-alerts topic
```

- New CDK stack **`BlogStack`** in the same CDK app (`infra/lib/blog-stack.ts`), own HTTP API (separate throttling, authorizer and blast radius from the drum). `TalkingDrumStack` stays as is. **[call]**
- Five Lambdas grouped by privilege (Node 22, arm64, 256 MB, esbuild-bundled), each with only the IAM it needs. **[call]**
- Secrets: Google client secret in Secrets Manager (Cognito IdP needs a `SecretValue`); VAPID private key and HMAC unsubscribe key in SSM Parameter Store SecureString.

### 5.1 Publish flow
1. Josue clicks **Publish** → `POST /admin/articles/{id}/publish` → Lambda validates, copies `draft` → `published`, sets `publishedAt` (first time), locks slug, writes `PUBLISH_PENDING` build marker, calls `amplify:StartJob` (RELEASE, app `d2edrxdeaouf1j`, branch `main`). If "Notify subscribers" is ticked (default on for first publish, off for updates), it enqueues `{articleId}` on `blog-notify`.
2. Amplify build: `web/scripts/fetch-blog.mjs` (npm `prebuild`) calls `GET /blog/export` (uncached, strongly-consistent reads, so the article just published is always included) → writes `web/.blog/blog.json` (gitignored). On Amplify (`AWS_BRANCH` set) **if the API is unreachable or returns non-200, the build fails** → the previous site stays live. Locally, or with `BLOG_FIXTURE=1`, it copies `web/e2e/fixtures/blog.json` instead, so `npm run build` works offline. Next.js `generateStaticParams` builds `/blog/<slug>/`, series and category pages. Because `output: 'export'` fails on a dynamic route that returns no params, each dynamic route emits a `__empty__` placeholder param when its list is empty; that page renders "Nothing here yet", is `noindex`, and is left out of the sitemap, RSS and search. Postbuild runs Pagefind over `out/blog/**/*.html` (output `out/pagefind/`); sitemap and RSS are generated from `blog.json`.
3. Admin UI polls `GET /admin/build` (wraps `amplify:ListJobs` for branch `main`, latest job) and shows *Building… / Live ✓ / Build failed*.
4. `blog-notify` worker (timeout 15 min; queue visibility timeout 15 min, as Lambda requires ≥ function timeout): `GET <SITE_URL>/blog/<slug>/` must return 200. If not, it calls `ChangeMessageVisibility(60 s)` and reports the message as a batch item failure, so it comes back in a minute. maxReceiveCount 20 (≈ 20 min), then DLQ + alarm. Once the page is live it sends notifications (§9).
5. Unpublish: status → `unlisted`, rebuild. Until the rebuild lands (~4 min) the old page is still served; its client script calls `GET /blog/articles/{slug}/stats` → 404 → page shows "This article is no longer available" over the body. **[call]**
6. Git pushes to `main` also rebuild with the latest articles, so code deploys and content stay in sync.

Local dev and e2e use `BLOG_FIXTURE=1`, which loads `web/e2e/fixtures/blog.json` instead of calling the API (deterministic tests, same as `build-e2e.mjs` does for the drum).

## 6. Data model (DynamoDB table `Blog`, on-demand, PITR on, RETAIN)

Keys `pk`/`sk` (strings). `GSI1` (`gsi1pk`/`gsi1sk`) and `GSI2` (`gsi2pk`/`gsi2sk`). TTL attribute `ttl`.

| Entity | pk | sk | GSI | Notes |
|---|---|---|---|---|
| Article | `ART#<id>` | `META` | GSI1: `STATUS#<draft\|published\|unlisted>` / `<publishedAt\|updatedAt>`; GSI2 (published and in a series): `SERIES#<seriesId>` / `<position padded>` | `id` = ULID. Top level: `slug, status, version, publishedAt, updatedAt, notifiedAt?`. **Every editable field lives in two copies**: `draft{title, description, body, coverImage?, categories[1–3], tags[0–4], seriesId?, seriesPosition?, savedAt}` and `published{…same, readingMinutes}`. "Save as Draft" writes only `draft`. Publish/Update copies `draft` → `published` and sets GSI2 keys from `published`. The export and every public read use only `published`, so a git push never exposes draft edits to tags, cover or series |
| Slug lock | `SLUG#<slug>` | `SLUG` | — | Conditional put → unique slugs |
| Stats | `ART#<id>` | `STATS` | — | `views, readers, likes, comments` (atomic `ADD`) |
| Like | `ART#<id>` | `LIKE#<userSub>` | GSI1: `USER#<sub>` / `LIKE#<at>` | Conditional put `attribute_not_exists` → one like per user; stats updated in the same `TransactWriteItems` |
| Comment | `ART#<id>` | `CMT#<createdAt>#<id>` | GSI1: `USER#<sub>` / `CMT#<at>` | `body, authorSub, createdAt`. Query newest-first with a cursor; delete removes the item and decrements `comments` in one transaction |
| Series | `SERIES#<id>` | `META` | GSI1: `SERIES` / `<name>` | `name, slug, description?` |
| Category | `TAXO` | `CAT#<slug>` | — | `name, order`. Seeded with the 7 from brief §2.3 |
| Tag | `TAXO` | `TAG#<slug>` | — | `name, count` |
| User profile | `USER#<sub>` | `PROFILE` | — | `name, picture?, headline?, profession?, role?, country?, city?, provider, emailPublic=false, email (private), createdAt` |
| Image | `ART#<id>` | `IMG#<key>` | — | `s3Key, url, width, height, bytes, contentType, uploadedAt` |
| Subscriber | `SUB#<id>` | `META` | GSI1: `SUBSTATUS#<pending\|active\|unsubscribed>` / `<createdAt>`; GSI2: `SUBEMAIL#<sha256(email)>` / `SUB` | `name, email, country?, city?, status (student\|professional)?, profession?, scope (all\|categories), categories[], channels{email{optedIn, confirmedAt?}, push{optedIn}}, consents[{channel, granted, at, textVersion, source}]` |
| Push subscription | `SUB#<id>` | `PUSH#<sha256(endpoint)>` | — | `endpoint, keys, createdAt` |
| Notification sent | `NOTIF#<articleId>` | `<subId>#<channel>` | — | Idempotency: conditional put before sending |
| View dedupe | `VIEW#<artId>#<visitorHash>` | `V` | — | TTL 30 min → a refresh within 30 min doesn't count |
| Reader | `READER#<artId>#<visitorHash>` | `R` | — | First time → `readers += 1` |
| Rate limit | `RL#<scope>#<who>` | `<window>` | — | Counter with TTL |

Integrity rules enforced in code with conditional writes/transactions: unique slug, one like per user, series position unique within a series (re-numbered on reorder in one transaction), a user can only edit their own profile and delete their own comments.

## 7. API (`blog-api`, HTTP API; JSON; CORS = site origin + localhost:3000/4321; methods GET/POST/PUT/PATCH/DELETE; allowed headers `content-type, authorization, if-match`; exposed header `etag`)

Auth column: — public · U signed-in user (JWT) · A admin (JWT and `cognito:groups` contains `admin`, checked in Lambda).

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /blog/export` | — | All published articles (`published` copies only) + series + taxonomy, for the build. Uncached, strongly-consistent reads |
| `GET /blog/stats?ids=a,b,…` | — | Counts for cards (≤ 50 ids) |
| `GET /blog/articles/{slug}/stats` | — | Counts for one article; 404 if not published |
| `POST /blog/articles/{id}/view` | — | `{visitorId}` → dedupe, increments views/readers |
| `GET /blog/articles/{id}/likes?cursor=` | — | People who liked (profile cards, 50/page) |
| `GET /blog/articles/{id}/comments?cursor=` | — | 20 comments/page, newest first, with author profile cards |
| `GET /users/{sub}` | — | Public profile card (never email unless `emailPublic`) |
| `GET /me` · `PUT /me` · `DELETE /me` | U | Own profile (lazy-created on first `GET /me`) · edit · delete account |
| `PUT /blog/articles/{id}/like` · `DELETE …/like` | U | Like/unlike (idempotent) |
| `POST /blog/articles/{id}/comments` | U | `{body}` ≤ 2,000 chars; 5/min, 50/day per user |
| `DELETE /comments/{articleId}/{commentId}` | U (owner) / A | Delete own comment; admin deletes any |
| `GET/POST /admin/articles` · `GET/PUT/DELETE /admin/articles/{id}` | A | List (all statuses, with stats) · create · read · save draft (`If-Match: <version>` → 409 if a newer save exists) · delete never-published article |
| `POST /admin/articles/{id}/publish` · `/unpublish` | A | §5.1 |
| `GET/POST/PUT/DELETE /admin/series[/{id}]`, `PUT /admin/series/{id}/order` | A | Series CRUD + reorder |
| `GET/POST/PUT/DELETE /admin/categories[/{slug}]`, `GET/DELETE /admin/tags[/{slug}]` | A | Taxonomy |
| `POST /admin/images/upload-url` | A | `{articleId, contentType, bytes}` → presigned **POST** (key fixed, `content-length-range` 1 B–5 MB, exact Content-Type, 5-min expiry) |
| `POST /admin/images/import` | A | `{articleId, url}` → Lambda fetches https image ≤ 5 MB, `image/*` only, 5 s timeout → S3 ("Copy to my storage" for web images in an uploaded `.md`) |
| `GET /admin/build` | A | Latest Amplify job status |
| `GET /admin/subscribers?status=&category=&channel=&q=&cursor=` · `GET/DELETE /admin/subscribers/{id}` | A | Subscriber management (50/page) |
| `POST /subscribe` | — | Form → creates/updates subscriber (same response whether or not the email exists); honeypot; 3/hour per IP hash |
| `GET /subscribe/confirm?token=` | — | Confirms email channel |
| `GET/PUT /subscribe/preferences?token=` · `POST /subscribe/unsubscribe?token=` | — (HMAC token) | Manage/unsubscribe without an account; also the one-click `List-Unsubscribe-Post` target |
| `POST /subscribe/push` | — (token) | Store/replace a push subscription |

Throttling (stage defaults) **[call]**: 10 rps / burst 50; `POST /subscribe` and comment routes 2 rps / burst 5; `GET /blog/export` 1 rps.

## 8. Frontend

### 8.1 Routes (all statically exported; dynamic data fetched client-side)

| Route | Content |
|---|---|
| `/blog/` | Header (title, Subscribe button), search box, category chips (multi-select off — one category at a time + "All"), article cards (12 rendered statically, "Load more" from `/blog/index.json`), live counts per card |
| `/blog/<slug>/` | Article (§8.3) |
| `/blog/series/<slug>/` | Series overview: name, description, ordered parts |
| `/blog/category/<slug>/` | Pre-rendered category listing (SEO); same UI as `/blog/` with the chip active |
| `/blog/rss.xml`, sitemap entries | Generated at build |
| `/admin/` | Admin app: Articles · Series · Categories & tags · Subscribers (sidebar built to accept more modules later) |
| `/admin/edit/?id=<id>` | Editor (query param because the page is static) |
| `/account/` | Sign-in landing (callback), profile settings, delete account |
| `/subscribe/manage/?token=` | Preferences / unsubscribe |
| `/privacy/` | Privacy notice |

Portfolio integration: nav gets `[ BLOG ]` → `/blog/` (on non-home pages, section links become `/#about` etc.); the Community section's "Writing" list shows the 3 latest blog articles from `blog.json`, linking internally; footer gets Blog + Privacy links. `robots.txt` disallows `/admin/` and `/account/`; those pages are `noindex`.

### 8.2 Look and feel
- **The blog is the portfolio, not a separate site.** Exactly the same colours as every other page: **ink background, bone (off-white) text, copper accents**, ash for secondary text, and `--signal` used only as it is today. No new palette and no light "reading mode". Same fonts (Anton for big titles, Inter Tight for text, JetBrains Mono for labels, nav, dates and counts), same emblem, nav, footer, sound toggle, focus ring and button styles.
- Same motion language as the rest of the site: Lenis smooth scroll, `data-reveal` line reveals, nav hover/click sounds, all off under reduced motion. The only thing that stays on the home page is the 3D drum (it is the hero's feature, and keeps article pages fast).
- Readability inside that identity: article text column `max-width: 70ch`, Inter Tight 18–20 px / line-height 1.7 in bone on ink; headings in Inter Tight bold (Anton for the article title only, like section titles elsewhere); code blocks on a slightly raised ink surface with JetBrains Mono and a highlight theme built from the palette (copper, copper-hi, bone, ash); tables and quotes use the site's existing ruled-row and copper-rule styles.
- Card and page layouts take *structure* from DEV Community and AWS Skill Builder; nothing is copied, and everything is drawn in the portfolio's style.

### 8.3 Article page
Title, description, author chip (emblem/headshot, name, headline), published date, "Updated <date>" if updated after publish, reading time (words ÷ 230), category chips, tags, counts (views · readers · likes · comments).
Series box (if any): "This article is part of the **<series>** series", "Part N of M", collapsible ordered list with the current part highlighted, Previous / Next links; also repeated at the bottom.
Body: pre-rendered HTML (§8.5). Heading anchors.
Engagement bar (sticky on desktop side, bottom bar on mobile): Like (count; opens sign-in if signed out), "Liked by" list (avatars → profile card popover), Comments count (jumps to comments), Share.
Share: `navigator.share` when available (phone share sheet → WhatsApp etc.); otherwise buttons: Copy link, LinkedIn, X, WhatsApp, Facebook, Email — plain intent URLs, no third-party scripts.
Related: up to 3, computed at build (shared tags ×2 + shared categories, excluding same series, newest wins ties).
Comments (§8.6). JSON-LD `BlogPosting`, OG/Twitter tags with cover image (fallback `/og.png`), canonical URL.

### 8.4 Admin editor (DEV Community editor as functional reference)
Layout, top to bottom: **Write | Preview** tabs · cover image (upload/remove) · Title · Description (word counter, max 150 words) · toolbar · body `<textarea>` · Tags · Categories · Series · action bar.
- **Body editor = Markdown `<textarea>` + formatting toolbar** **[call]** (the same model DEV Community uses; light, accessible, and Markdown stays the source of truth). Toolbar: H1, H2, H3 (H4–H6 typed by hand), bold, italic, strikethrough, highlight (`==text==`), ordered list, unordered list, quote, link, inline code, code block (language prompt), table (3×3 template), image (upload), divider. Each button wraps the selection or inserts at the cursor and keeps focus; undo works via `document.execCommand('insertText')` fallback to `setRangeText`. Shortcuts: Ctrl/⌘+B, I, K, Shift+K (code block). Typing Markdown and toolbar actions mix freely.
- **Preview** renders with the exact same pipeline and CSS as the public page (`<ArticleBody html>`), so the published page matches.
- **Images**: toolbar button, paste, or drag-drop → client-side resize to max 1600 px wide WebP (GIFs uploaded as-is to keep animation) → presigned POST to S3 → inserts `![alt text](https://<media-cdn>/articles/<id>/<uuid>.webp)` at the cursor (placeholder `![Uploading…]()` while in flight; replaced or removed on error with a visible message). Accepted: JPEG, PNG, WebP, GIF; ≤ 5 MB after resize; SVG rejected.
- **Upload `.md`**: an "Upload Markdown file" button on the article list (creates a new draft) and inside an empty editor. Parsing is done by the Markdown parser, not AI. Standard YAML front matter fills fields when present: `title, description, tags, categories, cover_image, series`. Any other keys, including `published`, are ignored, and uploading never publishes. With no front-matter title, the first `# H1` becomes the title and is removed from the body. No description → the field stays empty with a prompt to write one. Tags are matched to existing tags case-insensitively; new ones are created on save. `series` is matched by name, or "Create new series" is pre-selected. Images linked from the web show a banner, "N images are hosted elsewhere — Copy to my storage", which calls `/admin/images/import` and rewrites the URLs. Images with a local path are listed with "Upload this image" pickers. After upload, the article is edited and published exactly like one written in the editor.
- **Tags**: combobox with autocomplete from existing tags, Enter/comma to create, max 4, lowercase `a-z0-9-`. **Categories**: 1–3 checkboxes from the admin-managed list. **Series**: radio *Standalone* / *Existing series* (select) / *New series* (name + optional description); new part goes last by default; order editable in Series manager (up/down buttons, keyboard accessible).
- **Saving** **[call]**: "Save as Draft" saves to the server (indicator *Saving… / Saved 12:04 / Save failed — try again*). Unsaved changes are also copied to `localStorage` (key `blog.draft.<id>`) as you type, and leaving the page with unsaved changes asks for confirmation. On open, if the browser copy differs from the server draft: "Restore unsaved changes from this device?". Saves send `If-Match: version`; if another tab saved a newer version first, a 409 shows "This draft was changed elsewhere — Reload it / Overwrite with mine". Saving only ever writes `draft`.
- **Actions**: *Save draft* (forces save), *Publish* (first time; confirms slug + "Notify subscribers" checkbox), *Update published article* (when live and draft differs), *Unpublish*, *Delete draft* (never-published only). Publish runs a check, both in the editor and again in the Lambda: title, description (≤150 words), ≥1 category, body non-empty, no images still uploading, **every image (body and cover) on the media CDN**, so the editor offers "Copy to my storage" for any that aren't (this keeps CSP `img-src` tight). It also gives a PII-pattern warning that can be overridden.
- Article list: status filter, title, category, series/part, published date, views, readers, likes, comments, build status badge.

### 8.5 Markdown pipeline (one module, `web/src/lib/markdown.ts`, used at build and in the editor preview)
`unified` → `remark-parse` → `remark-gfm` (tables, strikethrough, task lists, autolinks) → small `==highlight==` → `<mark>` plugin → `remark-rehype` (no raw HTML pass-through **[call]**) → `rehype-sanitize` (GitHub schema + `mark`, code `className` for languages, `img` only `https:` sources) → `rehype-slug` + autolink headings → `rehype-highlight` (after sanitize, so its spans are trusted) → links get `rel="noopener noreferrer"` and external ones `target="_blank"` → HTML string.
Raw HTML in Markdown is **not rendered** (escaped). This also blocks `<script>`, `onerror=`, `javascript:` URLs. A test corpus of XSS payloads must render inert. Public pages ship only the HTML, not the renderer.
Comments use a **restricted** pipeline: paragraphs, bold, italic, inline code, code blocks, links (`rel="nofollow ugc noopener"`); no images, no headings, no tables.

### 8.6 Accounts and engagement UI
- "Sign in" (nav, like button, comment box) → Cognito managed login (Google button + email code). Auth code + PKCE via `oidc-client-ts` **[call]** (well-tested library rather than hand-written OAuth). Access/ID token in memory, refresh token in `localStorage` with Cognito refresh-token rotation on.
- First sign-in → `/account/` invites optional profile fields (profession, role, headline, country, city, "show my email on my profile" off by default); Google name/picture pre-filled. Name for email users is collected at sign-up (required attribute).
- Profile card popover (from likers list and comments): picture or initials, name, headline, profession/role, country; email only if public. No link to a full profile page (not a social network). **[call]**
- Comments (brief §7.2): one clean list, newest first **[call]**, 20 per page with "Load more"; total count in the heading. Each comment shows the avatar, name and headline (clicking opens the profile card), time ("2 h ago", exact date on hover) and the text. The comment box sits above the list; signed-out readers see "Sign in to comment" and can still read everything. Delete is available on your own comments, and on all comments for the admin. Replies/threads are not built (not in the revised brief).

### 8.7 Subscribe UI
Subscribe button on `/blog/` and on every article (end of body) → dialog: name*, email*, country, city, Student / Working professional (→ job title field), topics: *Everything* or chosen categories, channels: ☐ Email updates ☐ Browser notifications (each with its own consent text), honeypot field. Browser notifications → `Notification.requestPermission()` only after the click, then `pushManager.subscribe` with the VAPID public key. On iPhone outside Home Screen mode: explain "Add to Home Screen to get notifications here, or choose email". **Until Phase 9 the email channel is hidden** and the dialog offers browser notifications only, with "Email updates coming soon". **[call]**

## 9. Notifications
- Trigger: first publish with "Notify subscribers" ticked (manual option on later updates).
- `blog-notify` worker (SQS batch 1): checks the page is live, queries active subscribers (GSI1 `SUBSTATUS#active`), keeps those with scope `all` or overlapping categories, and for each channel writes the `NOTIF#` idempotency item then sends:
  - **Email** (Phase 9): SES `SendEmail`, simple branded HTML + text, article title/description/link, footer with preferences + unsubscribe links, `List-Unsubscribe` headers. Throttled to the SES account rate.
  - **Push**: `web-push` with VAPID; payload `{title, body, url}`; `404/410` responses delete that push subscription.
- `ponytail:` one worker loops over subscribers; fine to ~2,000 subscribers within the 15-min Lambda limit. Upgrade path: fan out one SQS message per 100 subscribers.
- Service worker `/sw.js`: only `push` and `notificationclick` handlers (no caching). Minimal `manifest.webmanifest` for iOS Home Screen push.
- Consent: each channel records `{granted, at, textVersion, source}`; withdrawal appends a record. Unsubscribe sets the channel off; "remove me entirely" deletes the record and keeps only a hashed suppression entry.

## 10. Security, privacy, cost

- **AuthZ in Lambda** for every write; admin = Cognito group `admin` (Josue's account added once by CLI after his first Google sign-in). JWT authorizer on all `U`/`A` routes.
- **CSP update** in `customHttp.yml`: `connect-src` + blog API host, Cognito domain, media bucket's S3 regional endpoint (presigned POST target), media CloudFront domain (image import preview); `img-src` + media CloudFront domain + `lh3.googleusercontent.com` (Google avatars) + `blob:` (already there; upload placeholders); `script-src` + `'wasm-unsafe-eval'` (Pagefind); `form-action` + Cognito domain; `worker-src 'self'`. `/admin/*` additionally `X-Robots-Tag: noindex`. In the editor preview, images not yet on the media CDN are blocked by CSP by design; the preview shows them as a "Copy to my storage" placeholder.
- **S3**: private, Block Public Access on, OAC-only CloudFront access, SSE-S3, CORS allows POST from site origins only. Keys never come from the client (server generates them). `ponytail:` orphaned images (uploaded then removed from text) are kept; cleanup job later if storage grows.
- **Input limits**: title ≤ 150 chars, description ≤ 150 words, body ≤ 200 KB, comment ≤ 2,000 chars, profile fields ≤ 120 chars, request bodies ≤ 256 KB (admin) / 8 KB (others).
- **Privacy**: emails never in public responses unless opted in; IPs and visitor IDs stored only as salted SHA-256 hashes with TTL; `/privacy/` explains it; account and subscription deletion supported.
- **PII guard**: `check-pii` keeps scanning `src/` and `out/` but skips `out/blog/**`, `out/pagefind/**` and `web/.blog/`; the editor warns at publish instead.
- **Monitoring**: alarms → existing `ops-alerts` (imported by ARN) for each Lambda's errors, API 5xx, `blog-notify` DLQ depth > 0; Amplify build-failure email notification; the existing canary also checks `/blog/` (200 + marker text). No second canary (saves ~$0.74/month).
- **Cost estimate (before domain)**: Cognito Essentials free ≤ 10k MAU; DynamoDB/Lambda/API/SQS ~$0; S3 + CloudFront free tier; Secrets Manager $0.40; Amplify build minutes within free tier → **< $1–3/month**. SES after Phase 9: $0.10 per 1,000 emails. Existing $5 budget stays.

## 11. Testing
- Vitest unit: markdown pipeline (rendering parity cases + XSS corpus), `.md` upload parsing (with/without front matter, H1 fallback, local and web images), toolbar transforms, unsaved-changes backup + 409 handling, series ordering, related-articles scoring, view dedupe, every Lambda handler with `aws-sdk-client-mock` (authZ matrix: anonymous/user/other-user/admin per route; conditional-write failures; validation), stack assertions.
- Playwright (fixture build + mocked API via `page.route`): blog index/search/filter combo, article page incl. series nav and share, admin editor flows (write, toolbar, preview parity, `.md` upload, image upload against mocked presign, save draft + reload restore, publish/update/unpublish), like/unlike/comment/delete with a fake signed-in session, subscribe dialog, axe on all new routes, reduced-motion run, and a visual check that blog pages use the same palette as `/`.
- Live smoke after each phase deploy: real publish → page live → counts work; real push notification to a test browser.

## 12. Phasing (each ends working end to end; reviewer gate after each)

| Phase | Delivers | Ends when |
|---|---|---|
| **5 — Publishing pipeline** | `BlogStack` (table, media bucket + CloudFront, Cognito pool + Google IdP + `admin` group, blog-api, blog-admin + blog-public basics, rebuild trigger), markdown pipeline, admin app (articles list, editor, preview, toolbar, images, `.md` upload, tags/categories/series, save draft, publish/update/unpublish, build status), basic `/blog/` list and `/blog/<slug>/` page in the portfolio's look | Josue writes an article in `/admin/` with images, saves a draft, previews, publishes, and it is live at `/blog/<slug>/` with a correct link preview; a second article started from a `.md` file publishes the same way |
| **6 — Reader experience** | Full blog index (cards, counts, search, category filters + pages), article page complete (series box, related, views/readers, share, JSON-LD/OG), series pages, RSS, sitemap, nav/footer/Writing integration, admin stats, privacy page, canary check | Lighthouse targets met; every bullet of brief §2.1–§4.2 has a passing e2e test |
| **7 — Accounts & engagement** | blog-user Lambda, pre-sign-up account-linking Lambda, sign-in UI, profiles + cards, likes + likers list, comments + delete/moderation, account deletion, author comment alerts; email OTP built and tested with SES sandbox-verified addresses only | A Google user likes and comments; others see their profile card; Josue gets an alert and can delete a comment |
| **8 — Subscriptions & notifications** | blog-subscribe + blog-notify, subscribe dialog, preferences/unsubscribe pages, service worker + push, subscriber admin; email channel built but hidden | A push subscriber to *DevOps* gets a notification for a DevOps post and none for a Networking post |
| **9 — Domain & email go-live** *(starts when Josue buys the domain)* | Amplify custom domain, SES domain identity (DKIM, custom MAIL FROM, DMARC), SES production-access request, Cognito email via SES + email OTP on, email subscriptions + newsletters on, all URLs/CSP/CORS/OAuth redirect updated | Email sign-in and email notifications work for any address |

## 13. Owner actions (cannot be done by the agent)
1. **Google Cloud OAuth client** (Phase 5): create a "Web application" OAuth client in Google Cloud Console with the redirect URI we give you; send the client ID; put the secret into Secrets Manager with the command we give you (never paste it into chat or git).
2. First sign-in to `/admin/` with Google, so we can add your account to the `admin` group.
3. Confirm SNS subscription emails for comment alerts (Phase 7).
4. Buy the domain and tell us registrar + name (Phase 9); approve the SES production request text before it is sent.

## 14. Left to the builder
Exact component breakdown, file names beyond those stated, CSS details within the visual identity, Lambda code structure, test file layout, ULID/hash helpers, pagination cursor format, email HTML template design.

## 15. Requirements traceability (revised brief, 8 Dec 2026 → this design → phase)

| Brief § | Requirement | Design § | Phase |
|---|---|---|---|
| 1 | Interactive platform inside the portfolio, admin without code changes, uses existing architecture/design | 1, 4, 5, 8.2 | 5–8 |
| 2.1 | Blog homepage, cards (title, description, date, category, tags, image, views, likes, comments), responsive | 8.1, 8.3, 7 (`/blog/stats`) | 5 (basic), 6 |
| 2.2 | Search by title, keywords, tags, content | 4 (Pagefind), 8.1 | 6 |
| 2.3 | Category filters, admin-managed categories (add/edit/remove), search + filter combined | 6 (Category), 7 (`/admin/categories`), 8.1 | 5 (admin), 6 (filters) |
| 3.1 | Article info: title, description, author, published, updated, reading time, categories, tags, views, likes, comments | 8.3 | 5 (basic), 6 |
| 3.2 | Like, like count, likers list, read/add comments, comment count, share (copy link, social, messaging) | 8.3, 8.6, 7 | 6 (share), 7 |
| 3.3 | Views counter; total views vs unique readers | 6 (View/Reader), 7 (`/view`) | 6 |
| 3.4 | Related articles, series previous/next, recommendations | 8.3 | 6 |
| 4.1 | Standalone / existing series / new series by name; automatic association | 8.4 (Series), 6 (Series) | 5 |
| 4.2 | "Part of … series" notice, all parts, current part, prev/next, series overview page, auto-append, works from any entry point | 8.1, 8.3 | 6 |
| 5 | Manage Blog in admin; create, edit, preview, publish, unpublish; DEV editor as reference; portfolio identity | 8.4 | 5 |
| 5.1 | Title, description ≤ 150 words, Markdown body + formatting controls (H1–H3, bold, italic, strikethrough, highlight, lists, quote, link, inline code, code block with highlighting, table, image, divider), live preview, write/preview switch, preview = published | 8.4, 8.5 | 5 |
| 5.2 | `.md` upload → title/description/body, front matter, formatting and images kept, manual description, never auto-publish, edit then publish, parser not AI | 8.4 (Upload `.md`) | 5 |
| 5.3 | Tags: select, create, multiple, remove | 8.4 (Tags) | 5 |
| 5.4 | Series selection after tags | 8.4 (Series) | 5 |
| 5.5 | Image upload to S3 via backend-authorized presigned upload, inserted at cursor, in preview and published, order preserved, metadata in DB not files, validation, size limits, errors | 7 (`/admin/images/*`), 8.4 (Images), 6 (Image), 10 | 5 |
| 5.6 | Save as Draft, Publish, Update Published, Unpublish; draft vs published; only published public | 5.1, 6 (Article), 8.4 (Actions) | 5 |
| 6.1 | Google sign-in via Cognito; passwordless email (name + email, code) | 4, 8.6 | 7 (Google + sandbox OTP), 9 (OTP for everyone) |
| 6.2 | Optional profile fields, editable later, Google info pre-filled | 6 (User profile), 8.6 | 7 |
| 6.3 | Profile preview (name, picture, headline, profession/position, country), email private unless opted in, not a recruiting platform | 8.6, 7 (`/users/{sub}`) | 7 |
| 7.1 | Like/unlike, count, no duplicates, likers list, profile preview | 6 (Like), 7, 8.3 | 7 |
| 7.2 | Post and read comments, commenter preview, count, clean UX | 6 (Comment), 8.6 | 7 |
| 8.1 | Subscribe button + form (required name/email; optional country, city, student/professional + job title) | 8.7 | 8 |
| 8.2 | All content or selected categories; category-matched notifications | 6 (Subscriber), 9 | 8 |
| 8.3 | Independent push and email consent, native permission prompt, desktop + mobile, unsubscribe and update preferences | 8.7, 9 | 8 (push), 9 (email) |
| 9.1 | Manage Blog: list, create, import `.md`, edit, preview, publish, drafts, unpublish, tags/categories, series, engagement stats | 8.1 (`/admin/`), 8.4, 7 | 5 (stats in 6) |
| 9.2 | Manage Subscribers: list, name/email, profile info, categories, preferences, status, remove; dashboard extensible | 7 (`/admin/subscribers`), 8.1 | 8 |
| 10 (1–3) | No hardcoded articles, retrieved from backend, stored persistently | 4, 5.1 | 5 |
| 10 (4) | Draft and published handled separately | 6 (Article) | 5 |
| 10 (5) | Secure image uploads | 7, 10 | 5 |
| 10 (6–8) | AuthN/AuthZ enforced in backend; admin-only article writes; users act within permissions | 7 (Auth column), 10 | 5, 7 |
| 10 (9) | Subscriber preferences and consent stored | 6 (Subscriber), 9 | 8 |
| 10 (10) | Scalable, maintainable | 5, 6, 11 | all |
| 10 (close) | Inspect codebase first, no duplicate services, no unnecessary tech, no breaking changes | 3, 4, 5 | all |
