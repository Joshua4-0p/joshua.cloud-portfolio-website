# The Talking Drum Portfolio — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Josue's Awwwards-grade, 3D, sound-rich portfolio on AWS Amplify Hosting with a real serverless Drum Telegraph, and submit it to the AWS Student Builder Challenge before the deadline.

**Architecture:** A Next.js static export (`web/`) hosted on Amplify Hosting (platform `WEB`) renders every section as static HTML; the 3D drum scene, GSAP motion and Web Audio sound are progressive layers on top. A separate AWS CDK stack (`infra/`, us-east-1) provides `GET/POST /drum` (API Gateway HTTP API → Lambda → DynamoDB counter + SNS fan-out to email and SQS) plus monitoring and budgets. The site works fully if the API or WebGL is missing.

**Tech Stack:** Next.js (latest, App Router, TypeScript) · Tailwind CSS v4 · GSAP 3.13+ (`@gsap/react`, ScrollTrigger, SplitText) · Lenis · three + @react-three/fiber + @react-three/drei · Web Audio API · Vitest · Playwright · @axe-core/playwright · AWS CDK v2 (TypeScript) · Node.js 22 Lambda (arm64) · AWS SDK v3.

**Spec:** `docs/superpowers/specs/2026-11-06-talking-drum-portfolio-design.md` (approved). **Content source of truth:** `plan.md`. Older PRD (`docs/03-…`) acceptance criteria AC-H1, AC1–AC12 apply where the spec doesn't override them.

## Timeline & phase gates (WAT, Fri 6 Nov 2026)

| Phase | Tasks | Gate (must be true before the next phase) | Target |
|---|---|---|---|
| 1 Safety net | 1–4 | Live Amplify URL serves all content + 2D drum with 8 messages; reviewer approved | 13:00 |
| 2 Cloud | 5–7 | `POST /drum` works from the live site; SNS email + SQS receive it; canary green; `/how-it-works/` live | 15:00 |
| 3 Wow | 8–9 | 3D hero + drum stage, fan-out animation, sound design, motion — all with fallbacks | 17:30 |
| 4 Ship | 10–11 | QA green, screenshots, GIF, write-up ready; **feature freeze 18:00**; owner submits by **22:00** | 21:00 |

**Overrun rule:** if a phase is late, cut the remaining unbuilt Phase-3 items (in this order: Stage-Mode clave → magnetic buttons → marquee velocity → fan-out packets → 3D hero teaser). Never cut Phase 1, 2, or 4. Hard deadline Sat 7 Nov 08:59 WAT.

**Git rule:** work on local `main`; **push to `origin main` only at the end of a phase after its reviewer approves** (Amplify auto-deploys every push). Commit after each task.

## Global Constraints

- Hosting: AWS Amplify Hosting, platform `WEB`, Next `output: 'export'`, `images.unoptimized: true`, `trailingSlash: true`; monorepo `appRoot: web`, artifacts `out`.
- AWS: default AWS CLI profile, region `us-east-1`; CDK v2 TypeScript in `infra/`; no Amplify Gen 2 backend.
- Repo: `Joshua4-0p/joshua.cloud-portfolio-website` (public). Never commit `assets/`, `docs/design-references/`, `.env*`.
- Content: every fact from `plan.md` only. LinkedIn-sourced facts in plan.md override the CV. No invented skills, numbers, roles or quotes.
- Never publish: ID number, date of birth, phone/WhatsApp numbers, home address, CGPA, the original CV.
- Hint text exactly: `The drum has a message for you — tap it` (real `<a href="#drum">`, static HTML, visible above the fold at 360×640 and 1280×720).
- Tagline exactly: `Before SNS, there was the drum.`
- Cultural framing exactly: `inspired by the talking-drum and slit-drum traditions of Cameroon and West & Central Africa`. Name no specific people's tradition.
- Secret phrase `LLHL` (● ● ○ ●). Low pad key `F`, high pad key `J`, only while focus is inside `#drum`.
- Palette tokens: `--ink #0B0B0C`, `--bone #F2EDE4`, `--copper #C8743C`, `--copper-hi #E8A06A`, `--ash #8A8580`, `--signal #4FD1C5` (signal only for AWS-delivery states). Text contrast ≥ 4.5:1.
- Fonts via `next/font/google`: Anton (display), Inter Tight (body), JetBrains Mono (labels/nav/notation).
- No gates: no START / "enter with sound" screen, no blocking loader, no scroll-jacking. Sound off by default, never before a user gesture. No audio files.
- `prefers-reduced-motion`: no Lenis, no reveals, no pulse, no 3D animation (static poster), sound still works.
- Budgets: critical path ≤ 200 KB gz without the 3D chunk; 3D chunk ≤ 350 KB gz, lazy; drum JS (excl. three) ≤ 40 KB gz. Lighthouse mobile: perf ≥ 90, a11y/best-practices/SEO ≥ 95.
- API: `GET /drum` → `200 {"count": number}`; `POST /drum` body `{"phrase": "^[LH]{4}$"}` → `200 {"count": number, "messageId": string}`; anything else → `400 {"error": "invalid phrase"}`. Client timeout 3000 ms; failures are silent.
- Mood-board images and reference screenshots are inspiration only: never copy their text, assets, logos or signature effects; never ship them.
- One creative feature only (The Talking Drum). No theme switcher, terminal, game, or chatbot.

## Review Focus

1. **Double-firing hits** — a touch tap fires `pointerdown` and then `click`; a key press while a pad is focused fires `keydown` and the button's `click`. Each physical hit must count exactly once. → Task 3 test `pad hit counts once per pointer tap and once per key press`.
2. **API down, slow, or blocked (CORS/CSP)** — the drum must still decode instantly and show no error; the delivery line and counter just don't appear. → Task 7 tests `sendPhrase returns null on timeout/HTTP 500/network error`, and Task 10 e2e `drum works with API blocked`.
3. **Storage unavailable** (Safari private mode, blocked site data) — `localStorage` throws; the drum and sound toggle must still work for the session. → Task 3 test `storage helpers swallow exceptions`.
4. **The 9th phrase and beyond** — after all 8 messages are decoded, further phrases replay messages from #1 in order (progress stays 8/8); never crash or show an empty card. → Task 3 test `after 8 decodes the next phrase replays message 0`.
5. **Hostile POST bodies** — non-JSON, missing/extra-long/lowercase phrase, 10 KB body, wrong method. Lambda must return 400 without touching DynamoDB or SNS. → Task 5 tests `rejects invalid bodies without side effects`.

---

## File map

```
amplify.yml                         monorepo build spec
web/
  next.config.ts  package.json  vitest.config.ts  playwright.config.ts  customHttp.yml
  scripts/export-images.mjs          sharp: ../assets → public/images/*.webp
  scripts/check-pii.mjs              grep src/ and out/ for never-publish strings (exit 1 on hit)
  public/images/  public/og.png  public/favicon.svg  public/robots.txt  public/sitemap.xml
  src/content/site.ts                ALL copy, typed (from plan.md)
  src/lib/drum-engine.ts             pure phrase/decode state machine
  src/lib/storage.ts                 safe localStorage helpers
  src/lib/telegraph.ts               API client (sendPhrase, getCount)
  src/lib/audio.ts                   Web Audio synth (singleton)
  src/lib/motion.ts                  GSAP/Lenis setup + reduced-motion helpers
  src/app/layout.tsx  page.tsx  globals.css  not-found.tsx  how-it-works/page.tsx
  src/components/Nav.tsx  SoundPill.tsx  Emblem.tsx  MagneticButton.tsx  ProjectCover.tsx
  src/components/sections/{Hero,About,Superpowers,Work,Recognition,Community,Contact,Footer}.tsx
  src/components/drum/{DrumSection,Pads,MessageCard,MessageList}.tsx
  src/components/three/{SlitDrum,Stage,FanOut,DrumCanvas}.tsx  (lazy chunk)
  src/**/*.test.ts                   vitest unit tests
  e2e/*.spec.ts                      Playwright
infra/
  bin/app.ts  lib/talking-drum-stack.ts  lambda/drum.ts  lambda/drum.test.ts  test/stack.test.ts
docs/submission/project-post.md  docs/submission/screenshots/  docs/submission/demo.gif
README.md
```

---

## Phase 1 — Safety net (target live by 13:00)

### Task 1: Scaffold, design system, content module, images

**Files:**
- Create: `web/` (via create-next-app), `web/src/content/site.ts`, `web/src/content/site.test.ts`, `web/src/app/globals.css`, `web/src/app/layout.tsx`, `web/src/components/Emblem.tsx`, `web/scripts/export-images.mjs`, `web/scripts/check-pii.mjs`, `web/public/favicon.svg`, `web/public/robots.txt`, `amplify.yml`, `web/customHttp.yml`

**Interfaces:**
- Produces `site.ts` exports (exact names; later tasks import these):
  - `profile: { name: string; shortName: string; titlesPrimary: string[]; titlesSecondary: string[]; status: string; location: string; tagline: string; hint: string; email: string; links: { linkedin: string; github: string; devto: string; repo: string }; builderCenterHandle: string; aboutStory: string /* ≤120 words */ }`
  - `experience: { org: string; role: string; period: string; summary: string }[]`
  - `superpowers: { index: string /* "00-1" */; title: string; skills: string[]; proofs: { label: string; href: string }[] }[]` (5 columns: Cloud & Serverless · Security & Resilience · DevOps & Monitoring · Full-Stack · People)
  - `projects: { slug: string; name: string; period: string; problem: string; role: string; stack: string[]; decisions: string; outcome: string; links: { label: string; href: string }[]; learning: boolean; tags: string[] }[]` (6, in plan.md order)
  - `moreProjects: string[]`
  - `achievements: { name: string; issuer: string; date: string; href?: string }[]` (AWS Certified Cloud Practitioner first)
  - `community: { org: string; role: string; period: string; summary: string }[]`
  - `talks: { title: string; host: string; date: string; format: string }[]`
  - `writing: { title: string; date: string; href: string }[]`
  - `photos: { src: string; alt: string; caption: string }[]`
  - `DRUM_MESSAGES: readonly string[]` (exactly the 8 from plan.md, in order), `PUNCHLINE: string`, `SECRET_PHRASE = 'LLHL'`, `CULTURAL_FRAMING: string`, `LAST_UPDATED = '6 Nov 2026'`
- Produces CSS tokens (Global Constraints palette) and Tailwind theme mapping `ink/bone/copper/copper-hi/ash/signal`, font CSS variables `--font-display`, `--font-body`, `--font-mono`.
- Produces `<Emblem className? />`: original SVG line-art — a fist holding two crossed drumsticks inside a ring with a geometric band. Drawn from scratch; must not trace mood-board images.

- [ ] **Step 1: Scaffold.** From repo root: `npx create-next-app@latest web --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --no-turbopack`. Add deps: `npm i gsap @gsap/react lenis three @react-three/fiber @react-three/drei` and dev deps `npm i -D vitest jsdom @playwright/test @axe-core/playwright sharp serve`. Set `next.config.ts`: `output: 'export'`, `images: { unoptimized: true }`, `trailingSlash: true`. Add scripts: `"test": "vitest run"`, `"e2e": "playwright test"`, `"pii": "node scripts/check-pii.mjs"`, `"images": "node scripts/export-images.mjs"`, `"preview": "serve out -l 4321"`.
- [ ] **Step 2: Write failing test `web/src/content/site.test.ts`**

```ts
import { DRUM_MESSAGES, SECRET_PHRASE, profile, projects, achievements } from './site';
test('exactly 8 drum messages, each ≤140 chars, no placeholders', () => {
  expect(DRUM_MESSAGES).toHaveLength(8);
  for (const m of DRUM_MESSAGES) { expect(m.length).toBeLessThanOrEqual(140); expect(m).not.toMatch(/TODO|TBD|\[|lorem/i); }
});
test('pinned copy', () => {
  expect(profile.hint).toBe('The drum has a message for you — tap it');
  expect(profile.tagline).toBe('Before SNS, there was the drum.');
  expect(SECRET_PHRASE).toBe('LLHL');
});
test('six projects in plan.md order; DocuSmart has no repo link', () => {
  expect(projects.map(p => p.slug)).toEqual(['his','dailyreport-ai','afripay','docusmart','apache-nagios','talking-drum']);
  expect(projects.find(p => p.slug === 'docusmart')!.links).toEqual([]);
});
test('AWS certification listed first', () => { expect(achievements[0].name).toBe('AWS Certified Cloud Practitioner'); });
```
- [ ] **Step 3: Run `npm test` in `web/`** → FAIL (module missing).
- [ ] **Step 4: Write `site.ts` from plan.md**, verbatim facts. `aboutStory`: Bafoussam → Dschang → Buea → cloud, bilingual home, drums since Lower Sixth; ≤120 words. `talking-drum` project `links` = `[{label:'Repo', href:'https://github.com/Joshua4-0p/joshua.cloud-portfolio-website'}]`.
- [ ] **Step 5: `npm test`** → PASS.
- [ ] **Step 6: Images.** `export-images.mjs` reads `../assets`, applies EXIF rotation, writes WebP (quality 78) at widths 640 and 1280 to `public/images/<name>-<w>.webp` for: `headshot-blue-suit.png`→`headshot`, `speaker-green-suit.png`→`speaker`, `flyer-unbreakable-cloud-2026-10-31.jpg`→`flyer` (crop the bottom 22% to remove the QR/register bar), `PXL_20260117_130945347.MP.jpg`→`odc-talk-1`, `PXL_20260117_130948486.MP.jpg`→`odc-talk-2`, `IMG-20260117-WA0016.jpg`→`odc-talk-3`, `IMG_3145.jpg`→`community-day-2026`, `IMG-20260727-WA0030.jpg`→`community-day-booth`. Run `npm run images`; confirm 16 files, each < 250 KB.
- [ ] **Step 7: PII guard.** The real values must never appear in the repo, so `check-pii.mjs` uses only generic patterns: Cameroon phone numbers `/(?:\+?237[\s-]?)?6\d{8}/`, slash dates `/\b\d{2}\/\d{2}\/(19|20)\d{2}\b/`, `/CGPA/i`, `/date of birth|place of birth|whatsapp/i`, and long uppercase ID-like tokens `/\b[A-Z0-9]{18,}\b/`. It additionally reads exact strings, one per line, from an **untracked** `web/.pii-local.txt` if that file exists (add `.pii-local.txt` to `.gitignore`; the owner/orchestrator fills it locally from the CV — never paste the values into any tracked file, prompt or commit). Scans `src/` and (if present) `out/` text files; exit 1 listing file:line hits. Run `npm run pii` → exit 0.
- [ ] **Step 8: Design system.** `globals.css`: tokens, base `body{background:var(--ink);color:var(--bone)}`, focus ring `2px solid var(--copper)` offset 3px, `.sr-only`, reduced-motion block disabling transitions/animations. `layout.tsx`: fonts, `<html lang="en">`, metadata (title `Tiaya Fotseu Josue — Cloud & DevOps Engineer`, description, Open Graph/Twitter with `/og.png`, canonical placeholder updated in Task 4), JSON-LD `Person` (name, jobTitle, url, sameAs LinkedIn/GitHub/dev.to — no phone/address). `favicon.svg` = Emblem. `robots.txt` allows all.
- [ ] **Step 9: Build files.** `amplify.yml`:

```yaml
version: 1
applications:
  - appRoot: web
    frontend:
      phases:
        preBuild:
          commands: ['nvm install 22', 'nvm use 22', 'npm ci']
        build:
          commands: ['npm run build', 'npm run pii']
      artifacts: { baseDirectory: out, files: ['**/*'] }
      cache: { paths: ['node_modules/**/*'] }
```
`web/customHttp.yml`: for pattern `**/*` set `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://*.execute-api.us-east-1.amazonaws.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. (Task 7 narrows `connect-src` to the real API host.)
- [ ] **Step 10: `npm run build`** → `web/out/index.html` exists. Commit: `feat(web): scaffold, design tokens, content module, optimised images`.

### Task 2: All content sections (static, final visual identity, no 3D)

Before building each section, open its reference screenshots in `docs/design-references/<site>/` (desktop + mobile) and follow spec §6 "take / change" columns. Copy structure and pacing only.

**Files:**
- Create: `web/src/components/{Nav,MagneticButton,ProjectCover}.tsx`, `web/src/components/sections/{Hero,About,Superpowers,Work,Recognition,Community,Contact,Footer}.tsx`, `web/src/lib/motion.ts`, `web/e2e/content.spec.ts`, `web/playwright.config.ts`
- Modify: `web/src/app/page.tsx`

**Interfaces:**
- Consumes: everything from `site.ts`; `Emblem`.
- Produces: section ids `hero, about, superpowers, work, achievements, community, drum, contact` (drum placeholder `<section id="drum">` with heading + no-JS description + `<details>` listing all 8 messages, filled by Task 3); `MagneticButton({ href, children, className })` (magnetic only on `(pointer: fine)`, no-op under reduced motion); `ProjectCover({ project })` (typographic cover: name in Anton, tags, emblem glyph, ink/copper); `motion.ts` exports `initMotion(): () => void` (Lenis + ScrollTrigger + SplitText line reveals on `[data-reveal]`; returns cleanup; returns no-op under reduced motion).
- Hero right-side copy: `titlesPrimary` large, `titlesSecondary` small. Hero left pill = hint link to `#drum` with Emblem and an 8 s pulse ring (CSS, disabled under reduced motion). Marquee text `TIAYA FOTSEU JOSUE — ` repeated, CSS animation. Hero centre: a static poster area reserved for the 3D drum (Task 8) — until then an SVG silhouette of a slit drum in copper.
- Nav: `[ ABOUT ] [ SUPERPOWERS ] [ WORK ] [ DRUM ] [ CONTACT ]` in mono; skip link "Skip to content" first; after 120 px scroll collapses into a round menu button; mobile (<768 px) round button opens a full-screen menu (focus-trapped, `Esc` closes).
- Work: `list • grid` toggle (buttons with `aria-pressed`); default list ≥1024 px, grid below. List rows: big name, tags right; cover preview follows the cursor with a round "View" (pointer:fine only). Click/Enter on a row/card expands an inline case-study panel (`<details>`-like disclosure with `aria-expanded`): problem · my role · stack · decisions · outcome · links; "Learning project" badge when `learning`.
- Recognition: ruled rows icon · name · superscript date · ↗ link (Olha pattern). Community: experience timeline (DIGISOL, Cloud Builders Africa, Educloud Academy, Codveda), roles, talk (flyer + speaker photo), photo strip with captions, Writing list (3 dev.to articles), Builder Center handle as text.
- Contact: huge `LET'S BUILD`, headshot chip, magnetic "Get in touch" (`mailto:`), pill links email/LinkedIn/GitHub/dev.to, live Buea time (`Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Douala',hour:'2-digit',minute:'2-digit'})`, rendered client-side, static fallback "WAT, UTC+1"). Footer: repo link, `How this site is built` → `/how-it-works/`, `Last updated 6 Nov 2026`, `© 2026 Tiaya Fotseu Josue`.

- [ ] **Step 1: Write failing e2e `web/e2e/content.spec.ts`** (Playwright against `npm run preview` via `webServer` in config, baseURL `http://localhost:4321`):

```ts
test('every section is in static HTML (JS disabled)', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false }); const page = await ctx.newPage();
  await page.goto('/');
  for (const id of ['hero','about','superpowers','work','achievements','community','drum','contact'])
    await expect(page.locator(`section#${id} h2, section#${id} h1`).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'The drum has a message for you — tap it' })).toHaveAttribute('href', '#drum');
  await expect(page.locator('#drum details li')).toHaveCount(8);
});
test('hint above the fold at 360x640 and 1280x720', async ({ page }) => {
  for (const s of [{width:360,height:640},{width:1280,height:720}]) {
    await page.setViewportSize(s); await page.goto('/');
    const box = await page.getByRole('link', { name: /The drum has a message/ }).boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(s.height);
  }
});
test('no horizontal scroll at 360px; nav link reaches its section', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 }); await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: /menu/i }).click();
  await page.getByRole('link', { name: /WORK/ }).click();
  await expect(page.locator('section#work')).toBeInViewport();
});
```
- [ ] **Step 2: `npm run build && npx playwright install chromium && npm run e2e`** → FAIL.
- [ ] **Step 3: Build the sections** per the interface notes and spec §5–6. Every text node comes from `site.ts`. All images have meaningful `alt`. `<h1>` = name in Hero; each section `<h2>`.
- [ ] **Step 4: `npm run build && npm run e2e && npm run pii`** → PASS, exit 0.
- [ ] **Step 5: Visual check.** Playwright screenshots at 1440×900 and 390×844 of each section into `web/e2e/__shots__/` (gitignored); compare side by side with the matching reference screenshots; fix spacing/scale until the pacing matches.
- [ ] **Step 6: Commit** `feat(web): all portfolio sections in final visual identity`.

### Task 3: Talking Drum core (2D, accessible, sound basics)

**Files:**
- Create: `web/src/lib/drum-engine.ts`, `web/src/lib/drum-engine.test.ts`, `web/src/lib/storage.ts`, `web/src/lib/storage.test.ts`, `web/src/lib/audio.ts`, `web/src/components/SoundPill.tsx`, `web/src/components/drum/{DrumSection,Pads,MessageCard,MessageList}.tsx`, `web/e2e/drum.spec.ts`
- Modify: `web/src/app/page.tsx` (replace drum placeholder, keep its no-JS `<noscript>`/`<details>` content)

**Interfaces:**
- `drum-engine.ts`:
  - `type Tone = 'L' | 'H'`
  - `interface DrumState { phrase: Tone[]; decoded: number[]; nextIndex: number; lastHitAt: number; stageUnlocked: boolean; stage: boolean }`
  - `initialState(decoded?: number[]): DrumState`
  - `hit(s: DrumState, tone: Tone, now: number): { state: DrumState; decoded?: { index: number; phrase: string; secret: boolean; replay: boolean } }` — if `now - s.lastHitAt > 2000` the partial phrase resets before adding; on the 4th tone it emits `decoded` for `nextIndex`, adds it to `decoded` (unique), advances `nextIndex = (nextIndex+1) % 8`, clears the phrase; `replay = decoded already contained index`; `secret = phrase === SECRET_PHRASE`; `stageUnlocked` becomes true when `decoded.length >= 3` or `secret`; a secret phrase also sets `stage = true`.
  - `enterStage(s): DrumState` (only if unlocked), `exitStage(s): DrumState`, `revealAll(s): DrumState` (decoded = 0..7, unlocked, stage = true — used by `?mode=stage`).
  - `toNotation(phrase: string): string` — `L`→`●`, `H`→`○`.
- `storage.ts`: `loadDecoded(): number[]`, `saveDecoded(d: number[]): void`, `loadSound(): boolean`, `saveSound(on: boolean): void` — keys `td.decoded`, `td.sound`; every access in try/catch; invalid JSON → defaults.
- `audio.ts` (singleton, lazily creates one `AudioContext` on first call from a user gesture): `audio.isSupported(): boolean`, `audio.isOn(): boolean`, `audio.setOn(on: boolean): void`, `audio.drum(tone: Tone): void`, `audio.click(): void`, `audio.hover(): void`, `audio.swell(): void`, `audio.chime(): void`, `audio.startClave(): void`, `audio.stopClave(): void`. In this task implement `drum` and `chime` and `setOn`; others are no-op stubs filled in Task 9. Drum voice: sine at 110 Hz (L) / 165 Hz (H), pitch bend −15% over 120 ms, gain envelope 4 ms attack / 300 ms exp decay, plus 30 ms band-passed noise transient (1.2 kHz, Q 2) for the wood knock; master gain 0.25.
- `DrumSection` props: `{ initialMode: 'normal' | 'stage' }`; reads `?mode=` client-side (`drum` → scroll to `#drum`, `stage` → `revealAll`). Exposes `onDecoded?: (d) => void` hook point consumed by Task 7 (telegraph) and Task 8 (3D): implement as a tiny event bus `web/src/lib/drum-bus.ts` with `emitHit(tone)`, `emitDecoded(d)`, `onHit(cb) → unsubscribe`, `onDecoded(cb) → unsubscribe`, `emitDelivered(info: { messageId: string; count: number })`, `onDelivered(cb)`.
- UI (spec §7): two `<button>` pads `aria-label="Low drum"` / `"High drum"` ≥ 64×64 px on mobile; visual feedback via a CSS class set on `pointerdown` (same frame); keys `F`/`J` handled by a `keydown` listener on the section element only (ignore when `e.target` is an input/textarea or has modifiers); notation row; progress `N / 8 messages decoded`; stamped `MessageCard` (index, notation, message, punchline + link `/how-it-works/` on the first card ever shown, slot for the delivery line); `aria-live="polite"` region announcing each message; "Read the messages" button toggling `MessageList` (decoded messages as text); "Enter Stage Mode" button when unlocked; Stage Mode = `data-stage="on"` on `<html>` switching tokens to a warm stage palette + all 8 messages viewable; exit via "✕ Back to the quiet site", `Esc` inside the section, or any nav link click; `SoundPill` fixed bottom-right (`aria-pressed`, label "Sound on/off"), mirrored in footer; "Sound not supported" note when `!audio.isSupported()`; framing line `CULTURAL_FRAMING`.

- [ ] **Step 1: Write failing unit tests `drum-engine.test.ts`**

```ts
const play = (s, tones: string, t0 = 0) => { let r; [...tones].forEach((c, i) => { r = hit(r?.state ?? s, c as Tone, t0 + i * 200); }); return r; };
test('4 hits decode message 0 then 1, in order', () => {
  const a = play(initialState(), 'LHLH'); expect(a.decoded).toMatchObject({ index: 0, phrase: 'LHLH', secret: false, replay: false });
  const b = play(a.state, 'HHHH', 2000); expect(b.decoded!.index).toBe(1);
});
test('partial phrase resets after 2 s idle', () => {
  let r = hit(initialState(), 'L', 0); r = hit(r.state, 'L', 100);
  r = hit(r.state, 'H', 2201); expect(r.state.phrase).toEqual(['H']);
});
test('secret phrase LLHL unlocks and enters stage', () => {
  const r = play(initialState(), 'LLHL'); expect(r.decoded!.secret).toBe(true); expect(r.state.stage).toBe(true);
});
test('stage unlocks after 3 decodes', () => {
  let s = initialState(); for (let i = 0; i < 3; i++) s = play(s, 'HLHH', i * 3000).state;
  expect(s.stageUnlocked).toBe(true); expect(s.stage).toBe(false);
});
test('after 8 decodes the next phrase replays message 0', () => {
  let s = initialState(); for (let i = 0; i < 8; i++) s = play(s, 'HHLH', i * 3000).state;
  const r = play(s, 'HHLH', 99999); expect(r.decoded).toMatchObject({ index: 0, replay: true }); expect(r.state.decoded).toHaveLength(8);
});
test('revealAll shows everything in stage', () => { const s = revealAll(initialState()); expect(s.decoded).toHaveLength(8); expect(s.stage).toBe(true); });
test('toNotation', () => expect(toNotation('LLHL')).toBe('●●○●'));
```
`storage.test.ts`: `storage helpers swallow exceptions` — stub `globalThis.localStorage` whose methods throw; `loadDecoded()` → `[]`, `saveDecoded([1])` doesn't throw, `loadSound()` → `false`; invalid JSON in `td.decoded` → `[]`.
- [ ] **Step 2: `npm test`** → FAIL.
- [ ] **Step 3: Implement `drum-engine.ts`, `storage.ts`, `drum-bus.ts`.** → `npm test` PASS.
- [ ] **Step 4: Write failing e2e `drum.spec.ts`**

```ts
test('first message within one phrase, keyboard + pointer', async ({ page }) => {
  await page.goto('/#drum');
  const low = page.getByRole('button', { name: 'Low drum' }), high = page.getByRole('button', { name: 'High drum' });
  await low.click(); await high.click(); await low.click(); await high.click();
  await expect(page.getByText('1 / 8 messages decoded')).toBeVisible();
  await expect(page.getByText('Before SNS, there was the drum.', { exact: false }).first()).toBeVisible();
});
test('pad hit counts once per pointer tap and once per key press', async ({ page }) => {
  await page.goto('/#drum'); await page.getByRole('button', { name: 'Low drum' }).focus();
  await page.keyboard.press('Enter'); await page.keyboard.press('f');
  await expect(page.getByTestId('notation')).toHaveText('●●');
});
test('F/J ignored outside the drum section', async ({ page }) => {
  await page.goto('/'); await page.keyboard.press('f'); await page.goto('/#drum');
  await expect(page.getByTestId('notation')).toHaveText('');
});
test('?mode=stage shows all 8 and exits with Esc', async ({ page }) => {
  await page.goto('/?mode=stage'); await expect(page.locator('html')).toHaveAttribute('data-stage', 'on');
  await page.getByRole('button', { name: 'Read the messages' }).click();
  await expect(page.getByTestId('message-list').locator('li')).toHaveCount(8);
  await page.getByRole('button', { name: 'Low drum' }).focus(); await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveAttribute('data-stage', 'on');
});
```
- [ ] **Step 5: Implement `audio.ts` (drum, chime, setOn), `SoundPill`, drum components.** Prevent double counting: handle hits on `pointerdown` (record `pointerType`), and on `click` only when `event.detail === 0` (keyboard activation); the section `keydown` for F/J calls the same `onHit`. Persist `decoded` and sound with `storage.ts`.
- [ ] **Step 6: `npm run build && npm run e2e`** → PASS. Manually: tap on a phone-sized viewport, sound on, check the tone is soft and has no click.
- [ ] **Step 7: Commit** `feat(drum): talking drum core — engine, pads, messages, stage mode, sound`.

### Task 4: How-it-works page, 404, SEO files, Amplify app, first deploy

**Files:**
- Create: `web/src/app/how-it-works/page.tsx`, `web/src/app/not-found.tsx`, `web/public/sitemap.xml`, `web/public/og.png` (1200×630: emblem + name + tagline, rendered via a Playwright screenshot of a hidden `/og` route or drawn with sharp from SVG; then delete the route), `web/e2e/pages.spec.ts`, `README.md` (replace)
- Modify: `web/src/app/layout.tsx` (canonical/OG URL)

**Interfaces:**
- Produces the live URL `https://main.<appId>.amplifyapp.com` — record it in `docs/submission/urls.md` (create) as `SITE_URL=…` and `AMPLIFY_APP_ID=…`; Tasks 6, 7, 10, 11 read it from there.
- `/how-it-works/` (static, same visual language): inline SVG architecture diagram (Visitor → Amplify Hosting (CloudFront) → static site; browser → API Gateway HTTP API → Lambda → DynamoDB + SNS → {Email, SQS village-archive}; Synthetics canary → CloudWatch alarm → SNS ops-alerts; Budgets; GitHub → Amplify CI/CD), services table (service · purpose · est. monthly cost: Amplify Hosting ~$0, API Gateway ~$0, Lambda ~$0 free tier, DynamoDB ~$0, SNS ~$0, SQS ~$0, Synthetics hourly ~$0.74, Budgets $0), security headers list, monitoring, links to repo `web/` and `infra/`. Phase-1 version marks the API path "deploying in Phase 2" only in a code comment — the page copy describes the final architecture, which is live by 15:00, before submission.
- 404: "This page missed the beat" + link home. (Static `not-found.tsx`; Amplify rewrite serves it.)

- [ ] **Step 1: Failing e2e `pages.spec.ts`**: `/how-it-works/` has `h1` containing `How this site is built` and an `svg[role="img"]` with `aria-label`; a table lists `AWS Amplify Hosting`, `Amazon API Gateway`, `AWS Lambda`, `Amazon DynamoDB`, `Amazon SNS`, `Amazon SQS`, `Amazon CloudWatch Synthetics`, `AWS Budgets`; `/nope/` shows `missed the beat`; footer link `How this site is built` resolves 200.
- [ ] **Step 2: Implement; `npm run build && npm run e2e`** → PASS. Commit `feat(web): how-it-works, 404, SEO`.
- [ ] **Step 3: README.md** — what it is, live URL placeholder, architecture image (same SVG exported to `docs/architecture.svg`), stack, AWS services, local run (`cd web && npm ci && npm run dev`; `cd infra && npm ci && npx cdk deploy`), accessibility statement, credits (fonts, libraries; "design inspired by structure/pacing of award-winning portfolios; all assets original"), MIT license (`LICENSE`), coding-agent disclosure. Commit.
- [ ] **Step 4: Push** `git push origin main`.
- [ ] **Step 5: Create the Amplify app (agent-run, owner-approved):**

```bash
TOKEN=$(gh auth token)
aws amplify create-app --region us-east-1 --name talking-drum-portfolio --platform WEB \
  --repository https://github.com/Joshua4-0p/joshua.cloud-portfolio-website --access-token "$TOKEN" \
  --environment-variables AMPLIFY_MONOREPO_APP_ROOT=web \
  --custom-rules '[{"source":"/<*>","target":"/404.html","status":"404-200"}]'
aws amplify create-branch --region us-east-1 --app-id <appId> --branch-name main --enable-auto-build --stage PRODUCTION
aws amplify start-job --region us-east-1 --app-id <appId> --branch-name main --job-type RELEASE
```
Poll `aws amplify get-job … --query job.summary.status` until `SUCCEED` (≈ 3–6 min). On `FAILED`, read the build log URL from `get-job` steps, fix, push.
- [ ] **Step 6: Verify live.** `curl -sI $SITE_URL` → `200` with the custom headers (`strict-transport-security`, `content-security-policy`); `curl -s $SITE_URL | grep -c "The drum has a message for you"` → ≥1; run `npx playwright test` with `BASE_URL=$SITE_URL` (config reads `process.env.BASE_URL ?? 'http://localhost:4321'` and skips `webServer` when set) → PASS. Update canonical/OG URLs in `layout.tsx`, `sitemap.xml`, README with `SITE_URL`; commit; push.
- [ ] **Step 7: Phase 1 review gate** (reviewer agent): spec §6–7 compliance, Global Constraints, PII grep, Review Focus items 1, 3, 4 tested. Only then Phase 2.

---

## Phase 2 — Cloud (target 15:00)

### Task 5: Drum Telegraph backend (CDK + Lambda)

**Files:**
- Create: `infra/` (`npx cdk init app --language typescript`), `infra/lib/talking-drum-stack.ts`, `infra/lambda/drum.ts`, `infra/lambda/drum.test.ts`, `infra/test/stack.test.ts`
- Modify: `infra/bin/app.ts` (env `{ region: 'us-east-1' }`, account from CLI default)

**Interfaces:**
- `drum.ts`: `export const handler = makeHandler({ ddb, sns, tableName: process.env.TABLE_NAME!, topicArn: process.env.TOPIC_ARN! })`; `export function makeHandler(deps: { ddb: DynamoDBDocumentClient; sns: SNSClient; tableName: string; topicArn: string }): (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyResultV2>`.
  - `GET /drum` → `GetCommand` on `{pk:'drums'}` → `{count}` (0 if missing).
  - `POST /drum` → reject with 400 `{"error":"invalid phrase"}` if body > 200 bytes, not JSON, or `phrase` not matching `^[LH]{4}$`; else `UpdateCommand ADD #c :one` `ReturnValues: 'UPDATED_NEW'`, then `PublishCommand` with `Subject: 'Someone just drummed at you'`, `Message: 'Someone just drummed at you: ' + notation + ' (rhythm #' + count + ')'`, `MessageAttributes: { phrase: { DataType: 'String', StringValue: phrase } }` → 200 `{count, messageId}`.
  - Any other route/method → 404. All responses `content-type: application/json`. Errors → 500 `{"error":"internal"}` (logged with `console.error`, no stack to client).
- Stack resources (spec §10): `Table` (pk string, PAY_PER_REQUEST, RETAIN), `Topic drum-telegraph`, `EmailSubscription(josuefotseu02@gmail.com)`, `Queue village-archive` (SQS-managed SSE, 4-day retention) + `SqsSubscription(rawMessageDelivery: true)`, `NodejsFunction` (Node 22, ARM_64, 128 MB, 3 s, `logRetention` or `logGroup` 14 days, env TABLE_NAME/TOPIC_ARN), `table.grantReadWriteData(fn)`, `topic.grantPublish(fn)`, `HttpApi` with CORS `allowOrigins: [SITE_URL, 'http://localhost:3000', 'http://localhost:4321']`, `allowMethods: GET, POST`, `allowHeaders: ['content-type']`; routes `GET /drum`, `POST /drum`; default stage throttling `rateLimit: 2, burstLimit: 10` (via `CfnStage` override if L2 lacks it). `CfnOutput ApiUrl`. Pass `SITE_URL` via `-c siteUrl=…`.

- [ ] **Step 1: Failing tests `drum.test.ts`** (vitest + `aws-sdk-client-mock`):
  - `GET returns count 0 when item missing` → `{count:0}`.
  - `POST LLHL increments, publishes ●●○●, returns count and messageId` (mock Update → `Attributes:{count:7}`, Publish → `MessageId:'m-1'`) → 200 `{count:7,messageId:'m-1'}`; Publish called with Message containing `●●○●` and `#7`.
  - `rejects invalid bodies without side effects` for each of: `'not json'`, `'{}'`, `'{"phrase":"llhl"}'`, `'{"phrase":"LLHLL"}'`, `'{"phrase":"LXHL"}'`, a 10 000-char body → 400 and **zero** DynamoDB/SNS calls.
  - `unknown route → 404`; `SNS failure → 500 {"error":"internal"}`.
  `stack.test.ts` (aws-cdk-lib/assertions): one `AWS::SNS::Subscription` with `Protocol: email` and one with `Protocol: sqs`; Lambda `Architectures: ['arm64']`, `Runtime: nodejs22.x`, `Timeout: 3`; table `BillingMode: PAY_PER_REQUEST`; stage throttling 2/10.
- [ ] **Step 2: `npx vitest run` / `npm test` in `infra/`** → FAIL.
- [ ] **Step 3: Implement handler and stack.** → tests PASS; `npx cdk synth -c siteUrl=$SITE_URL` succeeds.
- [ ] **Step 4: Deploy.** `npx cdk bootstrap aws://<account>/us-east-1` (skip if already bootstrapped), `npx cdk deploy TalkingDrumStack -c siteUrl=$SITE_URL --require-approval never`. Record `API_URL` in `docs/submission/urls.md`. **Tell the owner to confirm the SNS subscription email now.**
- [ ] **Step 5: Live check.** `curl -s $API_URL/drum` → `{"count":0}`; `curl -s -XPOST $API_URL/drum -H 'content-type: application/json' -d '{"phrase":"LLHL"}'` → `{"count":1,"messageId":"…"}`; `curl -s -XPOST … -d '{"phrase":"xx"}'` → 400; `aws sqs receive-message --queue-url <url>` → body contains `●●○●`. Commit `feat(infra): drum telegraph API — Lambda, DynamoDB, SNS fan-out to email + SQS`.

### Task 6: Monitoring and cost guardrails

**Files:**
- Modify: `infra/lib/talking-drum-stack.ts`, `infra/test/stack.test.ts`
- Create: `infra/canary/index.js` (only if a custom script is needed; prefer inline heartbeat code)

**Interfaces:**
- Consumes: `SITE_URL`, the stack from Task 5.
- Produces: `Topic ops-alerts` (+ email subscription), `synthetics.Canary` (latest Node.js Puppeteer/Playwright runtime available in aws-cdk-lib, schedule `rate(1 hour)`, heartbeat: open `SITE_URL`, assert HTTP 200 and that the page contains `The drum has a message for you`, artifacts bucket lifecycle 7 days), CloudWatch alarm `SuccessPercent < 100` for 1 period → `ops-alerts`, alarm on Lambda `Errors >= 1` in 5 min → `ops-alerts`, `budgets.CfnBudget` monthly COST $5 with notifications at actual > $1 (20%) and > $5 (100%) and forecast > $5, subscriber email josuefotseu02@gmail.com.

- [ ] **Step 1: Failing `stack.test.ts` additions:** one `AWS::Synthetics::Canary` with `Schedule.Expression: 'rate(1 hour)'`; two `AWS::CloudWatch::Alarm`; one `AWS::Budgets::Budget` with `BudgetLimit.Amount: 5`.
- [ ] **Step 2: Implement; `npm test`** → PASS. **Step 3: `cdk deploy`**; owner confirms the second subscription email. **Step 4:** `aws synthetics get-canary-runs --name <name> --max-results 1` → `PASSED` within ~5 min of the first run (trigger with `aws synthetics start-canary` if needed). Commit `feat(infra): hourly canary, alarms, budgets`.

### Task 7: Wire the telegraph into the site

**Files:**
- Create: `web/src/lib/telegraph.ts`, `web/src/lib/telegraph.test.ts`, `web/e2e/telegraph.spec.ts`
- Modify: `web/src/components/drum/DrumSection.tsx`, `MessageCard.tsx`, `web/customHttp.yml` (`connect-src 'self' <API host>`), `web/src/app/how-it-works/page.tsx` (show live endpoint + counter)

**Interfaces:**
- `telegraph.ts`: `sendPhrase(phrase: string, opts?: { base?: string; timeoutMs?: number; fetchImpl?: typeof fetch }): Promise<{ count: number; messageId: string } | null>`; `getCount(opts?): Promise<number | null>`. `base` defaults to `process.env.NEXT_PUBLIC_DRUM_API` (no trailing slash); empty base → `null` without fetching. `AbortController` timeout 3000 ms. Any non-2xx, network error, abort, or malformed JSON → `null`. Never throws.
- DrumSection: on `onDecoded` → `sendPhrase(d.phrase)`; on success `emitDelivered` and the card shows `Delivered via Amazon SNS · msg <first 4 chars of messageId>… · rhythm #<count>` in `--signal`; counter line `N rhythms have crossed the cloud` from `getCount()` on mount (hidden when `null`), updated from each delivery.

- [ ] **Step 1: Failing `telegraph.test.ts`:** success parses `{count,messageId}`; `sendPhrase returns null on timeout/HTTP 500/network error` (fake fetch that never resolves with `timeoutMs: 50`; `Response(…,{status:500})`; rejecting fetch; `'not json'` body); empty base → `null` and fetch not called; posts JSON body `{"phrase":"LLHL"}` with `content-type: application/json`.
- [ ] **Step 2: `npm test`** → FAIL; implement; → PASS.
- [ ] **Step 3: Failing e2e `telegraph.spec.ts`:** with `page.route('**/drum', r => r.fulfill({ json: { count: 42, messageId: 'abcd1234' } }))` playing one phrase shows `Delivered via Amazon SNS` and `rhythm #42`; with `page.route('**/drum', r => r.abort())` playing one phrase shows the message card and **no** `Delivered via` text and no counter. Build with `NEXT_PUBLIC_DRUM_API=https://example.execute-api.us-east-1.amazonaws.com` for this test. → implement → PASS.
- [ ] **Step 4: Amplify env + deploy.** `aws amplify update-app --app-id <id> --environment-variables AMPLIFY_MONOREPO_APP_ROOT=web,NEXT_PUBLIC_DRUM_API=$API_URL`; set `connect-src` to the exact API host in `customHttp.yml`; commit `feat(drum): live drum telegraph delivery + counter`; push; wait for `SUCCEED`.
- [ ] **Step 5: Live end-to-end.** On `SITE_URL`, play a phrase in a real browser (Playwright, no route mocks) → card shows `Delivered via Amazon SNS`; browser console has no CSP violation; SQS has a new message.
- [ ] **Step 6: Phase 2 review gate** (reviewer agent): IAM least privilege, input validation, CORS, CSP, Review Focus 2 and 5, costs. Then Phase 3.

---

## Phase 3 — Wow layer (target 17:30)

### Task 8: 3D slit drum, stage, fan-out (lazy, with poster fallback)

**Files:**
- Create: `web/src/components/three/{DrumCanvas,SlitDrum,Stage,FanOut}.tsx`, `web/src/lib/three-gate.ts`, `web/src/lib/three-gate.test.ts`, `web/public/images/drum-poster.webp`
- Modify: `Hero.tsx`, `DrumSection.tsx`

**Interfaces:**
- `three-gate.ts`: `shouldRender3D(env: { webgl: boolean; reducedMotion: boolean; deviceMemory?: number; cores?: number; saveData?: boolean }): boolean` → false if `!webgl || reducedMotion || saveData || (deviceMemory ?? 8) < 4 || (cores ?? 8) < 4`. `detect3DEnv(): Parameters<typeof shouldRender3D>[0]` (browser-only).
- `DrumCanvas` props `{ variant: 'hero' | 'stage'; className?: string }`, loaded with `next/dynamic(() => import(...), { ssr: false })` only when `shouldRender3D(detect3DEnv())` and after `requestIdleCallback` (fallback `setTimeout 800`); otherwise render `<img src="/images/drum-poster.webp" alt="A carved two-tone slit drum under warm stage lights">` (also the SSR/no-JS markup, so CLS is 0 — fixed aspect ratio box).
- `SlitDrum`: procedural carved log (lathe/cylinder with slight taper), slit with two lips (low lip larger), two beaters, copper/wood `MeshStandardMaterial` (no external textures); subscribes to `onHit` → the matching lip glows (`emissive` copper-hi) and the drum dips 2–3 % scale with a damped spring; clicking a lip in 3D calls the same `onHit` path as the pads (pointer only; pads remain the accessible control).
- `Stage`: dark reflective floor (`MeshReflectorMaterial` from drei, low resolution 512), two warm spotlights, soft fog; Stage Mode (`data-stage="on"`) dims ambient and warms lights.
- `FanOut` (stage variant only): on `onDelivered`, a glowing packet travels from the drum along a curve to the topic node, then splits to exactly two labelled nodes `Josue's inbox (email)` and `Village archive (SQS)` (labels via drei `Html`, mono font). On `onDecoded` without delivery, no packet.
- Hero variant: same drum smaller, slow idle rotation (±8°), label `Play me below ↓` linking `#drum`; one hit plays a note and ripples (teaser only, doesn't count toward phrases).
- Perf: `dpr={[1, 1.5]}`, `frameloop="demand"` with `invalidate()` on hits/animation, pause when off-screen (IntersectionObserver), `gl={{ antialias: true, powerPreference: 'high-performance' }}`.

- [ ] **Step 1: Failing `three-gate.test.ts`**: false for no WebGL, reduced motion, saveData, deviceMemory 2, cores 2; true for `{webgl:true,reducedMotion:false,deviceMemory:8,cores:8}` and when memory/cores undefined.
- [ ] **Step 2: Implement gate → PASS. Build scene components.** Look at `docs/design-references/04-jesse-zhou/scene-*.jpg` for lighting/mood (single object, dark stage, reflections) — do not copy its objects.
- [ ] **Step 3: Poster.** With the scene running locally, capture a 1600×1000 Playwright screenshot of the stage variant, save as `public/images/drum-poster.webp` (≤ 120 KB).
- [ ] **Step 4: Verify.** `npm run build`; check bundle: initial JS for `/` (from `.next` build output) excludes three; the lazy chunk ≤ 350 KB gz. Playwright: with `reducedMotion: 'reduce'` the poster `img` is present and no `canvas`; default context shows a `canvas` within 5 s; existing e2e suite still PASS.
- [ ] **Step 5: Commit** `feat(3d): procedural slit drum, stage, SNS fan-out, poster fallback`.

### Task 9: Sound design and motion polish

**Files:**
- Modify: `web/src/lib/audio.ts`, `web/src/lib/motion.ts`, `Nav.tsx`, `MagneticButton.tsx`, `Hero.tsx`, `DrumSection.tsx`, section components (add `data-reveal`)
- Create: `web/src/lib/audio.test.ts`

**Interfaces:**
- `audio.ts` fills the stubs (spec §8): `hover()` = 2 ms-attack 2.4 kHz sine tick, gain 0.04, throttled to one per 80 ms; `click()` = soft low tap (180 Hz, 120 ms); `swell()` = 400 ms band-passed noise (centre 800→2400 Hz sweep, gain peak 0.08) — the "running water" nav sound, fired on nav-link activation and on entering a new section via ScrollTrigger (throttled to one per 1.5 s); `chime()` = two wood notes (660 Hz then 880 Hz, 90 ms apart); `startClave()` = son-clave 3-2 at 90 BPM (woodblock 1 kHz + low drum on beat 1), `stopClave()`. All no-ops when `!isOn()`; every voice routed through master gain 0.25.
- Export `CLAVE_3_2: readonly number[]` = sixteenth-note step indices `[0, 3, 6, 10, 12]` over a 16-step bar.
- `motion.ts` completes: SplitText line reveals on `[data-reveal]`, hero marquee speed scaled by Lenis velocity (clamped 1×–4×), nav collapse on scroll, section-enter `swell()` hook. All skipped under reduced motion.
- Stage Mode enter → `startClave()` if sound on; exit → `stopClave()`.

- [ ] **Step 1: Failing `audio.test.ts`**: `CLAVE_3_2` equals `[0,3,6,10,12]`; with `AudioContext` undefined `isSupported()` is false and every method is a silent no-op (no throw); `hover()` called twice within 80 ms schedules one voice (spy on an injected fake context via `__setContextForTest`).
- [ ] **Step 2: Implement → PASS.** Wire hover/click sounds to nav links, buttons, project rows (`pointerenter` / `click`), swell to nav + section enter.
- [ ] **Step 3: Verify by ear and eye** at 1440×900 and 390×844: soft, no clipping, nothing plays before the first gesture (Playwright: load page, listen for `AudioContext` construction via `addInitScript` spy → none until a click). Reduced-motion run of the whole e2e suite → PASS.
- [ ] **Step 4: Commit** `feat(experience): sound design, reveals, marquee, stage clave`; push; wait for Amplify `SUCCEED`; smoke the live URL.
- [ ] **Step 5: Phase 3 review gate** (reviewer agent): spec §5–9, budgets, reduced motion, no gates, one-creative-feature rule, no copied reference assets.

---

## Phase 4 — Ship (QA by 18:00 freeze, submit by 22:00)

### Task 10: QA sweep and freeze

**Files:**
- Create: `web/e2e/a11y.spec.ts`, `web/e2e/links.spec.ts`, `web/scripts/lighthouse.mjs` (optional wrapper)
- Modify: whatever the sweep finds

- [ ] **Step 1: Failing/new tests.** `a11y.spec.ts`: `@axe-core/playwright` on `/`, `/how-it-works/`, `/?mode=stage` → zero `critical` and `serious` violations. `links.spec.ts`: collect every `a[href^="http"]` on `/` and `/how-it-works/`; `request.get` each (skip `linkedin.com` and `mailto:` — LinkedIn blocks bots; check it manually) → status < 400. Add e2e `drum works with API blocked` (no mocks, `page.route(API_URL + '/**', r => r.abort())`, against `SITE_URL`).
- [ ] **Step 2: Run against `SITE_URL`** (`BASE_URL=$SITE_URL npm run e2e`) → fix until PASS.
- [ ] **Step 3: Lighthouse mobile** (`npx lighthouse $SITE_URL --form-factor=mobile --only-categories=performance,accessibility,best-practices,seo --output=json --output-path=docs/submission/lighthouse.json --chrome-flags="--headless"`) → perf ≥ 90, others ≥ 95. If perf < 90: delay the 3D chunk until first interaction or scroll, lower reflector resolution, re-run.
- [ ] **Step 4: Manual checks** (record pass/fail in `docs/submission/qa.md`): securityheaders.com grade; `npm run pii` (with `web/.pii-local.txt` present locally) on `src/` and `out/` → exit 0, and `git grep -nEf web/.pii-local.txt` → nothing; LinkedIn link opens in a browser; real phone (owner): **10-second test with 3 people** (AC10) — time to first decoded message ≤ 10 s, no instructions.
- [ ] **Step 5: Commit, push, verify `SUCCEED`, tag `v1.0-submission`, push tag. FREEZE: from here `main` takes fixes only.**

### Task 11: Submission assets and write-up

**Files:**
- Create: `web/e2e/capture.spec.ts` (screenshots + video, run on demand), `docs/submission/project-post.md`, `docs/submission/screenshots/*.png`, `docs/submission/demo.gif`
- Modify: `README.md` (final URLs, screenshot, Lighthouse scores)

**Interfaces:**
- Consumes: `SITE_URL`, `API_URL`, `AMPLIFY_APP_ID`, Lighthouse JSON, QA results.

- [ ] **Step 1: Portfolio screenshots** via `capture.spec.ts` against `SITE_URL` (sound off, after fonts load), numbered: `01-hero-desktop`, `02-about`, `03-superpowers`, `04-work-list`, `05-work-case-study`, `06-recognition-community`, `07-drum-section`, `08-message-delivered` (after one phrase, shows `Delivered via Amazon SNS`), `09-stage-mode` (`?mode=stage`), `10-mobile-hero` (390×844), `11-mobile-drum`, `12-how-it-works`. ≥ 6 required; all 12 targeted.
- [ ] **Step 2: Demo GIF** ≤ 15 s, ≤ 5 MB: Playwright `recordVideo` (1280×720) of hero → hint click → 4 pad hits → delivered card → Stage Mode; convert with `npx ffmpeg-static`-provided binary (`node -e "console.log(require('ffmpeg-static'))"` for the path): `ffmpeg -i in.webm -vf "fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" docs/submission/demo.gif`. Also keep `demo.mp4` (H.264) if the GIF exceeds 5 MB.
- [ ] **Step 3: AWS evidence (owner action — needs console login; list the exact shots and redaction rule in the post draft):** Amplify app overview + deploy history + custom headers; API Gateway routes + throttling; Lambda function overview; DynamoDB table item `drums`; SNS topic with 2 subscriptions (email + SQS); SQS message received; CloudWatch Synthetics canary passing; Budgets. Redact account ID, emails, ARNs. Agent adds CLI-derived evidence meanwhile: `aws amplify get-app`, `aws cloudformation describe-stack-resources --stack-name TalkingDrumStack` summarised as a table in the post.
- [ ] **Step 4: Write `docs/submission/project-post.md`** following PRD §7 exactly: title `🥁 Josue.cloud — Before SNS, there was the drum`; live/repo/`/#drum`/`?mode=stage` links; **Submission checklist** table (D1–D6 → evidence); headings exactly `Creativity and memorability`, `Working AWS implementation`, `Communication quality`, `What I learned`, `Challenges I hit`, `Portfolio completeness and usability`; services table with exact AWS names, purpose and monthly cost; architecture diagram; every image with a text caption; originality statement (repo created 6 Nov 2026 06:24 UTC, first Amplify deploy time from `get-job`); coding-agent disclosure (plan → agents → review → deploy; one honest thing the agent got wrong and how it was fixed — take from the phase review notes); Lighthouse scores; `#student-builders`. Content facts only from plan.md.
- [ ] **Step 5: LLM dry run.** Give a fresh subagent only the post text + the rubric + the six deliverables; it must cite evidence for every criterion and deliverable. Fix gaps.
- [ ] **Step 6: Final README update, commit, push** (docs-only change; verify Amplify `SUCCEED` and site unchanged).
- [ ] **Step 7: Hand-off to owner (by 21:00):** paste-ready post, screenshot folder, GIF, AWS screenshot checklist. Owner publishes under "Your project" with `#student-builders` by **22:00 WAT**, confirms student verification, and keeps the site untouched (fixes only) through 23 Nov.
- [ ] **Step 8: Whole-branch review** (final reviewer agent) against the spec and the PRD §10 checklist.

---

# Part 2 — Blog & Articles Module (Phases 5–9)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a blog to the portfolio, in the portfolio's own look, as one module. Josue writes, imports, illustrates, autosaves and publishes from a separate, unlinked admin site without code changes. Readers search, filter, read series, like, comment in threads and share. Subscribers get category-matched browser and email notifications.

**Architecture:** Same Next.js 16 static export on Amplify. Publishing writes to a new DynamoDB table and starts an Amplify rebuild, which fetches `GET /blog/export` and pre-renders `/blog/**` (≈4 min to live). Everything live (counts, likes, comments, accounts, admin, autosave) calls a new HTTP API `blog-api` (Cognito JWT authorizer) backed by Lambdas in a new CDK stack `BlogStack`. Images go to a private S3 bucket behind CloudFront via presigned POST. Notifications go through SQS → a worker → Web Push, and → SES after Phase 9.

**Tech Stack (added to Part 1):**
- Web: `unified`, `remark-parse`, `remark-gfm`, `remark-rehype`, `rehype-sanitize`, `rehype-slug`, `rehype-autolink-headings`, `rehype-highlight`, `rehype-stringify`, `yaml`, `oidc-client-ts`, `pagefind` (dev).
- Infra: `@aws-sdk/client-s3`, `@aws-sdk/s3-presigned-post`, `@aws-sdk/client-amplify`, `@aws-sdk/client-sqs`, `@aws-sdk/client-cognito-identity-provider`, `@aws-sdk/client-sesv2`, `@aws-sdk/client-ssm`, `web-push`.
- AWS: Amazon Cognito (Essentials, managed login, Google IdP), Amazon S3, Amazon CloudFront, Amazon SQS, Amazon SES (Phase 9), AWS Secrets Manager, SSM Parameter Store.

**Spec:** `docs/superpowers/specs/2026-12-08-blog-module-design.md` (approved 8 Dec 2026). **Requirements:** `docs/superpowers/specs/2026-12-08-blog-module-brief.md` (owner's final brief, verbatim). Design §15 maps every brief section to a phase. Executors read the spec section a task cites before starting it.

## Part 2 rules

- Work on local `main`. Commit after each task. **Push to `origin main` only at the end of a phase, after its reviewer approves** (Amplify auto-deploys every push).
- From Task 16 on, every Amplify build needs `NEXT_PUBLIC_BLOG_API` set on the Amplify app. Set it before the Phase 5 push.
- Owner actions (design §13) are flagged **OWNER** in the steps; never fake them. The agent finishes all of its own work in the phase first. At the end of the phase (after the push) it gives the owner **one numbered list of every OWNER action in that phase, each with click-by-click steps**, and waits for them. Only an action that blocks the rest of the phase is asked for on the spot.
- **The admin site's address is never written to the repo** (the repo is public). Its URL, Amplify app ID, admin API URL and admin client ID live only in AWS (Amplify env vars, stack outputs) and are passed to CDK at deploy as `-c adminUrl=…` (never saved to `cdk.context.json`). `urls.md` says `ADMIN: not recorded here`.
- Record every new output in `docs/submission/urls.md`: `BLOG_API_URL`, `MEDIA_CDN`, `MEDIA_BUCKET`, `USER_POOL_ID`, `COGNITO_DOMAIN`, `COGNITO_CLIENT_ID`, `VAPID_PUBLIC_KEY`.
- Phase 9 is **blocked** until the owner says the domain is bought.

## Global Constraints (Part 2)

- Blog uses the **exact** portfolio palette and fonts: ink `#0B0B0C` background, bone `#F2EDE4` text, copper `#C8743C` / copper-hi `#E8A06A` accents, ash `#8A8580`, signal `#4FD1C5` only for AWS-delivery states; Anton / Inter Tight / JetBrains Mono. No light reading mode, no new palette. Same Nav, Footer, SoundPill, motion (Lenis, `data-reveal`, nav sounds), all off under reduced motion. No 3D on blog pages.
- **The admin is a separate site, never a route of the portfolio** (owner decision, 9 Dec 2026). It is a second Amplify app (same repo, same `web` folder, env `SITE_TARGET=admin`) on its own URL. `next.config.ts` sets `pageExtensions` to `['tsx','ts']` for the portfolio and `['admin.tsx','admin.ts']` for the admin, so admin pages are `*.admin.tsx` files the portfolio build never sees. The portfolio's HTML, JS, robots.txt, sitemap and headers contain no admin page, link, path or API URL. Admin calls go to a separate HTTP API (`blog-admin-api`) whose JWT authorizer accepts only the admin Cognito app client; the Lambda still checks the `admin` group. Admin pages carry `noindex, nofollow` and a neutral title.
- No article content in git or source code. Articles live only in DynamoDB; the build reads them from `GET /blog/export`. Fixtures (`web/e2e/fixtures/blog.json`) are used only when `BLOG_FIXTURE=1` or when `AWS_BRANCH` is unset (local), and never ship.
- On Amplify (`AWS_BRANCH` set) the build **fails** if `GET /blog/export` fails.
- Every editable article field has a `draft` copy and a `published` copy. Autosave and "Save draft" write only `draft`. Public reads and the export read only `published`.
- Nothing publishes, and nothing notifies, without an explicit click. Uploading `.md` never publishes.
- Limits: title ≤ 150 chars; description ≤ 150 words; body ≤ 200 KB; tags ≤ 4, `^[a-z0-9-]{1,30}$`; categories 1–3; comment ≤ 2,000 chars; profile fields ≤ 120 chars; request body ≤ 256 KB (admin) / 8 KB (others); image ≤ 5 MB, JPEG/PNG/WebP/GIF only, SVG rejected.
- Comments nest at most **3 levels**. A reply to a level-3 comment becomes a level-3 sibling (same `parentId` as the target) whose body starts with `@<Name> `.
- Autosave: debounce **1500 ms**, max wait **10000 ms**, `localStorage` key `blog.draft.<id>`, `If-Match: <version>` → 409 on conflict.
- Views: dedupe window **30 min** per visitor per article; readers counted once per visitor per article; visitor id = random UUID in `localStorage` key `blog.visitor`, hashed server-side (salted SHA-256), never stored raw.
- API errors are `{"error": "<code>"}` with codes `invalid`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `internal`. Admin = JWT `cognito:groups` contains `admin`, checked in Lambda.
- Lambdas: Node 22, arm64, 256 MB (notify: 512 MB, 15 min), log retention 14 days, esbuild via `NodejsFunction`, `makeHandler(deps)` pattern as in `infra/lambda/drum.ts`.
- Rules shared by web and Lambdas live **once**, in the dependency-free `web/src/lib/blog/rules.ts`; Lambdas import it by relative path (esbuild bundles it).
- Email features stay hidden/disabled until Phase 9 (`NEXT_PUBLIC_EMAIL_ENABLED` unset; Lambda env `EMAIL_ENABLED=false`).
- Accessibility: WCAG 2.2 AA; every new route passes axe with zero serious/critical; full keyboard path through the editor, toolbar, comments and dialogs.
- Lighthouse mobile on `/blog/` and one article: perf ≥ 90, a11y/best-practices/SEO ≥ 95. The home page keeps its Part 1 scores.

## Review Focus (Part 2)

1. **Autosave race:** the owner keeps typing while a save is in flight, or a slow save returns after newer edits. Expected: the newer edits are saved next, the indicator never says "Saved" for text the server doesn't have, and nothing is lost. → Task 19 test `edits made during an in-flight save are sent next and not marked saved early`.
2. **Authorization bypass:** a signed-in non-admin calls `/admin/*`; a valid portfolio-site token is sent to the admin API; a user PATCHes or DELETEs someone else's comment; a preferences token for subscriber A is replayed against B. Expected: 403/404, no write. → Task 14 `non-admin JWT gets 403 on every admin route`, Task 28 `cannot edit or delete another user's comment`, Task 30 `token for one subscriber cannot read or change another`.
3. **Hostile content:** `<script>`, `onerror=`, `javascript:` links, raw HTML, or hostile YAML front matter (aliases, non-string fields) in an article, an uploaded `.md`, a comment or a profile field. Expected: rendered inert, or ignored. → Task 13 `XSS corpus renders inert`, Task 20 `hostile front matter is ignored safely`, Task 28 `comment renderer drops images, headings and raw HTML`.
4. **Empty and changing taxonomy/series:** zero published articles; a series whose middle part is unpublished; a category deleted while articles use it. Expected: the build succeeds; prev/next skip unpublished parts; deleting a used category is refused with the count. → Task 16 `build succeeds with zero articles`, Task 24 `series nav skips unpublished parts`, Task 14 `deleting a category in use returns 409 with count`.
5. **Duplicate or premature notifications:** SQS retries, publish → unpublish → publish again, an update to a live article, a draft-only article. Expected: each subscriber is notified once per article and only after the page is live. → Task 32 `retried message notifies each subscriber once`, `republish does not notify again`, `waits until the page returns 200`.

## File map (Part 2)

```
infra/
  bin/app.ts                         + BlogStack
  lib/blog-stack.ts                  BlogStack (table, media, cognito, api, lambdas, queues, alarms)
  lib/talking-drum-stack.ts          + export ops-alerts ARN, canary also checks /blog/
  lambda/blog/http.ts                json(), parseJson(), claims(), isAdmin(), routeKey()
  lambda/blog/keys.ts                key builders, newId(), hashVisitor()
  lambda/blog/admin.ts               /admin/* (articles, series, taxonomy, images, build, subscribers)
  lambda/blog/public.ts              /blog/export, stats, view, likes list, comments list, users/{sub}
  lambda/blog/user.ts                /me, like, comments write
  lambda/blog/presignup.ts           Cognito pre-sign-up: link Google + email-code identities
  lambda/blog/subscribe.ts           /subscribe/*
  lambda/blog/notify.ts              SQS worker: email + push
  lambda/blog/email.ts               email templates (Phase 9)
  lambda/blog/*.test.ts              vitest + aws-sdk-client-mock
  test/blog-stack.test.ts            CDK assertions
web/
  scripts/fetch-blog.mjs             prebuild: export → .blog/blog.json (or fixture)
  scripts/devto-export.mjs           one-off: dev.to → .md files
  e2e/fixtures/blog.json             test data only (+ blog-empty.json)
  e2e/blog-*.spec.ts                 Playwright
  public/sw.js  public/manifest.webmanifest
  src/lib/blog/rules.ts              limits, slugify, countWords, readingMinutes, imageUrls, isMediaUrl, piiHits, validateForPublish
  src/lib/blog/types.ts              shared DTO types
  src/lib/blog/markdown.ts           renderArticle(), renderComment()
  src/lib/blog/frontmatter.ts        parseMarkdownFile()
  src/lib/blog/toolbar.ts            applyFormat(), insertAt()
  src/lib/blog/autosave.ts           createAutosave()
  src/lib/blog/comments.ts           buildTree(), replyTarget()
  src/lib/blog/related.ts            relatedArticles(), seriesNav()
  src/lib/blog/images.ts             prepareImage(), uploadImage()
  src/lib/blog/visitor.ts            visitorId()
  src/lib/blog/data.ts               loadBlog(), getArticle() (build-time fs read)
  src/lib/blog/api.ts                blogApi() client
  src/lib/auth.ts                    Cognito PKCE (oidc-client-ts)
  src/lib/push.ts                    pushSupport(), subscribePush()
  src/app/blog/page.tsx  blog/[slug]/page.tsx  blog/series/[slug]/page.tsx  blog/category/[slug]/page.tsx
  src/app/blog/index.json/route.ts  blog/rss.xml/route.ts  sitemap.ts (replaces public/sitemap.xml)
  src/app/account/page.tsx  subscribe/manage/page.tsx  privacy/page.tsx
  src/app/layout.admin.tsx  page.admin.tsx  edit/page.admin.tsx     admin site only (SITE_TARGET=admin)
  next.config.ts                     pageExtensions chosen by SITE_TARGET
  src/app/blog/article.css           prose + code highlight theme from palette tokens
  src/components/blog/*              ArticleBody, ArticleCard, BlogIndex, LiveCounts, SeriesBox, EngagementBar,
                                     ShareMenu, LikeButton, LikersList, ProfileCard, ProfileForm, SignInButton,
                                     Comments, SubscribeDialog
  src/components/admin/*             AdminShell, ArticleList, BuildStatus, Editor, Toolbar, TagInput, CategoryPicker,
                                     SeriesPicker, PublishBar, SaveIndicator, ConflictDialog, RestorePrompt,
                                     MarkdownUpload, SeriesManager, TaxonomyManager, SubscriberList
```

---

## Phase 5 — Publishing pipeline

### Task 12: BlogStack foundation (table, media, Cognito, API)

**Spec:** design §5, §6, §7 (header), §10 (S3, secrets).

**Files:**
- Create: `infra/lib/blog-stack.ts`, `infra/lambda/blog/http.ts`, `infra/lambda/blog/keys.ts`, `infra/lambda/blog/http.test.ts`, `infra/test/blog-stack.test.ts`
- Modify: `infra/bin/app.ts`, `infra/lib/talking-drum-stack.ts` (add `CfnOutput OpsAlertsArn` with `exportName: 'OpsAlertsArn'`), `infra/package.json`, `docs/submission/urls.md`

**Interfaces:**
- Produces `BlogStack` (context: `siteUrl`, `adminUrl` (required at deploy; tests use `https://admin.example.net`), optional `googleClientId`, `amplifyAppId` default `d2edrxdeaouf1j`). Public fields: `table: ddb.Table`, `api: apigw.HttpApi` (portfolio, CORS `siteUrl` + `http://localhost:3000`), `adminApi: apigw.HttpApi` (`blog-admin-api`, CORS `adminUrl` + `http://localhost:3001` only), `authorizer: HttpJwtAuthorizer` (audience: site client), `adminAuthorizer: HttpJwtAuthorizer` (audience: admin client), `adminClient: cognito.UserPoolClient`, `mediaBucket: s3.Bucket`, `mediaCdn: cloudfront.Distribution`, `userPool: cognito.UserPool`, `client: cognito.UserPoolClient`. Helper method `addRoutes(fn: lambda.IFunction, routes: { method: apigw.HttpMethod; path: string; auth: 'none' | 'user' }[]): void` (portfolio API) and `addAdminRoutes(fn, routes: { method; path }[]): void` (admin API, always `adminAuthorizer`), used by later tasks.
- Outputs: `BlogApiUrl`, `MediaCdnDomain`, `MediaBucketName`, `UserPoolId`, `UserPoolClientId`, `CognitoDomain`, plus `AdminApiUrl`, `AdminClientId` (read from the stack, not copied into the repo).
- `http.ts`:
  - `json(status: number, body: unknown, headers?: Record<string,string>): APIGatewayProxyResultV2`
  - `parseJson<T>(event, maxBytes: number): T | null`
  - `claims(event): { sub: string; email?: string; name?: string; groups: string[] } | null` (reads `event.requestContext.authorizer.jwt.claims`; `cognito:groups` may be the string `"[admin]"` or an array)
  - `isAdmin(c): boolean`
  - `routeKey(event): string` (`event.routeKey`, e.g. `"PUT /admin/articles/{id}"`)
- `keys.ts`:
  - `newId(): string` (26 chars, time-sortable)
  - `art(id)`, `slugKey(slug)`, `seriesKey(id)`, `userKey(sub)`, `subKey(id)`
  - `hashVisitor(id: string, salt: string): string` (hex SHA-256)

- [ ] **Step 1: Failing tests.** `blog-stack.test.ts` (context `{ siteUrl: 'https://example.com', googleClientId: 'g-id' }`):
  - `table is on-demand with PITR, TTL 'ttl', GSI1 and GSI2`: `BillingMode: 'PAY_PER_REQUEST'`, `PointInTimeRecoverySpecification.PointInTimeRecoveryEnabled: true`, `TimeToLiveSpecification.AttributeName: 'ttl'`, GSIs named `GSI1`, `GSI2`.
  - `media bucket blocks public access and is reachable only through CloudFront OAC`: `PublicAccessBlockConfiguration` all true; one `AWS::CloudFront::OriginAccessControl`; bucket CORS allows `POST` only from `https://admin.example.net` and `http://localhost:3001` (uploads happen only on the admin site).
  - `user pool is Essentials with an admin group and a Google IdP`: `UserPoolTier: 'ESSENTIALS'`; `AWS::Cognito::UserPoolGroup` `GroupName: 'admin'`; `AWS::Cognito::UserPoolIdentityProvider` `ProviderName: 'Google'`, `AuthorizeScopes: 'openid email profile'`; client `AllowedOAuthFlows: ['code']`, `GenerateSecret: false`, `CallbackURLs` include `https://example.com/account/` and `http://localhost:3000/account/`; a second client (the admin client) has `CallbackURLs` exactly `['https://admin.example.net/', 'http://localhost:3001/']`, Google only.
  - `admin API CORS allows if-match and exposes etag`: on `blog-admin-api`, `AllowOrigins` is exactly `['https://admin.example.net', 'http://localhost:3001']`, `AllowHeaders` contains `if-match`, `authorization`, `content-type`; `ExposeHeaders: ['etag']`.
  - `admin URL never reaches the portfolio API`: the portfolio API's `AllowOrigins` does not contain `https://admin.example.net`.
  - `each authorizer accepts only its own client`: two `AWS::ApiGatewayV2::Authorizer`, each `JwtConfiguration.Audience` a single, different client.
  - `no Google IdP when googleClientId is absent` (a second stack without it).
  - `http.test.ts`: `claims reads groups from string or array`; `parseJson rejects bodies over maxBytes and non-JSON`; `isAdmin false without admin group`.
- [ ] **Step 2:** `cd infra && npm test` → FAIL.
- [ ] **Step 3: Implement.**
  - Cognito: `featurePlan: ESSENTIALS`; domain prefix `josue-blog-<last 4 of account>` with `managedLoginVersion: NEWER_MANAGED_LOGIN`; `CfnManagedLoginBranding` in the palette (ink background, copper buttons, bone text).
  - Google IdP only when `googleClientId` is in context. Its secret is `SecretValue.secretsManager('blog/google-client-secret')`; attribute mapping email, name (`fullname`), picture.
  - App client: `supportedIdentityProviders` = Google only (COGNITO is added in Task 29); refresh-token rotation on; scopes openid/email/profile.
  - Table and bucket `RETAIN`; bucket SSE-S3. CloudFront: HTTPS only, caching optimised.
  - Two `HttpJwtAuthorizer`s, issuer `https://cognito-idp.us-east-1.amazonaws.com/<poolId>`: `authorizer` audience `[client]`, `adminAuthorizer` audience `[adminClient]`.
  - Stage throttling 10/50 on both APIs.
  - `bin/app.ts` adds `new BlogStack(app, 'BlogStack', { env })`.
- [ ] **Step 4:** `npm test` → PASS; `npx cdk synth -c siteUrl=$SITE_URL -c adminUrl=<admin URL> -c opsEmail=… -c budgetEmail=…` succeeds. Until the admin Amplify app exists (Task 17), deploy with `-c adminUrl=http://localhost:3001`.
- [ ] **Step 5:** Deploy both stacks; record the portfolio outputs in `urls.md` (admin outputs stay out of the repo).
- [ ] **Step 6: OWNER — Google OAuth client** (owner reported this done on 9 Dec 2026, before the stack existed). The agent checks that the secret `blog/google-client-secret` exists in us-east-1 and asks the owner for the client ID if it isn't already in hand. Because the Cognito domain only exists after Step 5, the agent then gives the owner the exact redirect URI below to add or correct in the Google client (a one-field change). This is asked on the spot because Step 7 depends on it. Otherwise give the owner:
  - the authorised redirect URI `https://<CognitoDomain>/oauth2/idpresponse`;
  - the JavaScript origins `$SITE_URL` and `http://localhost:3000`.

  The owner creates a "Web application" OAuth client and the consent screen (app name "Josue — Blog", privacy URL `$SITE_URL/privacy/`, scopes openid/email/profile) and sends the **client ID only**. The owner runs `aws secretsmanager create-secret --name blog/google-client-secret --secret-string '<secret>'` themselves. Then redeploy with `-c googleClientId=<id>`.
- [ ] **Step 7:** Check the managed login URL `https://<CognitoDomain>/login?client_id=<id>&response_type=code&redirect_uri=http://localhost:3000/account/`: it shows "Continue with Google" in the portfolio colours. Commit `feat(infra): BlogStack — table, media CDN, Cognito with Google, blog API`.

### Task 13: Shared rules, types and the Markdown pipeline

**Spec:** design §8.5, §10 (input limits), §2.3 (PII warning).

**Files:**
- Create: `web/src/lib/blog/{rules,rules.test,types,markdown,markdown.test}.ts`, `web/src/components/blog/ArticleBody.tsx`, `web/src/app/blog/article.css`
- Modify: `web/package.json`

**Interfaces:**
- `rules.ts` (no runtime imports; type-only import of `ArticleFields` from `types.ts`):
  - `LIMITS = { titleChars: 150, descriptionWords: 150, bodyBytes: 200_000, tags: 4, categoriesMin: 1, categoriesMax: 3, commentChars: 2000, profileChars: 120, imageBytes: 5_000_000, commentDepth: 3 } as const`
  - `TAG_RE = /^[a-z0-9-]{1,30}$/`
  - `slugify(title: string): string` (lowercase ASCII, hyphens, ≤ 80 chars)
  - `countWords(s: string): number`
  - `readingMinutes(md: string): number` (words ÷ 230, min 1)
  - `imageUrls(md: string): string[]` (in order)
  - `isMediaUrl(url: string, mediaHost: string): boolean`
  - `piiHits(text: string): string[]` (same generic patterns as `scripts/check-pii.mjs`)
  - `validateForPublish(f: ArticleFields, mediaHost: string): { ok: true } | { ok: false; errors: string[] }`
- `types.ts`:
  - `ArticleFields { title: string; description: string; body: string; coverImage?: string; categories: string[]; tags: string[]; seriesId?: string; seriesPosition?: number }`
  - `Stats { views: number; readers: number; likes: number; comments: number }`
  - `AdminArticle { id; slug; status: 'draft'|'published'|'unlisted'; version: number; draft: ArticleFields & { savedAt: string }; published?: ArticleFields & { readingMinutes: number }; publishedAt?; originallyPublishedAt?; updatedAt; stats?: Stats; hasUnpublishedChanges: boolean }`
  - `PublicArticle { id; slug; title; description; body; coverImage?; categories: string[]; tags: string[]; series?: { id; slug; name; position: number }; date: string /* originallyPublishedAt ?? publishedAt */; updatedAt?: string; readingMinutes: number }`
  - `Series { id; slug; name; description? }`
  - `Category { slug; name; order: number }`
  - `Tag { slug; name; count: number }`
  - `BlogExport { articles: PublicArticle[]; series: Series[]; categories: Category[]; tags: Tag[] }`
  - `Profile { sub; name; picture?; headline?; profession?; role?; country?; city?; email? /* only if public */ }`
  - `CommentDTO { id; parentId?; rootId; depth: 1|2|3; body; author: Profile | null; createdAt; updatedAt?; deleted?: boolean }`
- `markdown.ts`: `renderArticle(md: string): string` and `renderComment(md: string): string`. `ArticleBody({ html }: { html: string })` renders inside the `.article` prose wrapper.

- [ ] **Step 1: Failing tests.**
  - `rules.test.ts`:
    - `slugify('Hello, AWS CDK!') === 'hello-aws-cdk'`.
    - `readingMinutes('word '.repeat(460)) === 2`.
    - `imageUrls` returns body images in order.
    - `validateForPublish` lists every problem for: a 151-word description, 0 categories, 5 tags, the tag `Bad Tag`, an image not on `media.example.net`.
    - `piiHits('call 677123456')` is non-empty.
  - `markdown.test.ts`:
    - `**Amazon Web Services**` → `<strong>Amazon Web Services</strong>`.
    - GFM table → `<table>`.
    - `~~x~~` → `<del>`.
    - `==x==` → `<mark>x</mark>`.
    - A ```` ```ts ```` block → `class="hljs language-ts"` with `hljs-keyword` spans.
    - `## Hi` → `id="hi"`.
    - An external link gets `rel="noopener noreferrer"` and `target="_blank"`.
    - `XSS corpus renders inert`: `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `[x](javascript:alert(1))`, `![x](javascript:alert(1))`, `<iframe src=//evil>`, `[x](data:text/html,…)` → output contains none of `<script`, `onerror`, `javascript:`, `<iframe`, `data:text/html`.
    - `comment renderer drops images, headings and raw HTML` (rendered as text); comment links get `rel="nofollow ugc noopener"`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.**
  - `renderArticle` pipeline: remark-parse → remark-gfm → `==mark==` plugin → remark-rehype (`allowDangerousHtml: false`) → rehype-sanitize (GitHub schema + `mark`, `className` on `code`/`span`, `img.src` protocol `https` only) → rehype-slug → rehype-autolink-headings (`behavior: 'wrap'`) → rehype-highlight → link-rel plugin → rehype-stringify.
  - `renderComment` uses a stricter schema allowing only `p, strong, em, code, pre, a, br, ul, ol, li, blockquote`.
  - `article.css`: prose and highlight theme using palette tokens only; code blocks on `#141416`.
- [ ] **Step 4:** `npm test` → PASS. Commit `feat(blog): shared rules, types, sanitised markdown pipeline`.

### Task 14: Admin API — articles, drafts, publishing, series, taxonomy

**Spec:** design §5.1, §6 (Article, Slug lock, Series, Category, Tag), §7 (admin routes).

**Files:**
- Create: `infra/lambda/blog/admin.ts`, `admin.test.ts`
- Modify: `infra/lib/blog-stack.ts`:
  - blog-admin function and routes;
  - IAM: table read/write, plus `amplify:StartJob` and `amplify:ListJobs` on `arn:aws:amplify:us-east-1:<acct>:apps/<appId>/branches/main/jobs/*`;
  - env `TABLE_NAME, APP_ID, BRANCH=main, MEDIA_HOST`.
- Modify: `infra/test/blog-stack.test.ts`

**Interfaces:**
- Consumes: `http.ts`, `keys.ts`, `../../../web/src/lib/blog/rules`, `types.ts`.
- `makeAdminHandler(deps: { ddb: DynamoDBDocumentClient; amplify: AmplifyClient; tableName: string; appId: string; branch: string; mediaHost: string; enqueue?: (articleId: string) => Promise<void>; now?: () => number })`
- Routes:
  - `GET /admin/articles?status=` → `{ items: AdminArticle[] }`.
  - `POST /admin/articles` `{ fields?: Partial<ArticleFields>; originallyPublishedAt?: string }` → 201 `AdminArticle` (version 1, status `draft`).
  - `GET /admin/articles/{id}` → `AdminArticle` + header `etag: "<version>"`.
  - `PUT /admin/articles/{id}`, with `If-Match` and body `{ fields: ArticleFields; originallyPublishedAt?: string | null }` → `{ version, savedAt }`.
    - Different version → 409 `{ error: 'conflict', current: AdminArticle }`.
    - Missing `If-Match` → 428.
  - `DELETE /admin/articles/{id}` → 204 only if never published, else 409.
  - `POST /admin/articles/{id}/publish` `{ notify: boolean }` → `{ status: 'published', slug, jobId }`. Also used for "Update published article".
  - `POST /admin/articles/{id}/unpublish` → `{ status: 'unlisted', jobId }`.
  - `GET /admin/build` → `{ status: 'PENDING'|'RUNNING'|'SUCCEED'|'FAILED'|'NONE', jobId?, startedAt? }`.
  - Series: `GET/POST /admin/series`, `PUT/DELETE /admin/series/{id}`, `PUT /admin/series/{id}/order` `{ articleIds: string[] }`.
  - Taxonomy: `GET/POST /admin/categories`, `PUT/DELETE /admin/categories/{slug}`, `GET /admin/tags`, `DELETE /admin/tags/{slug}`.
- Publish semantics:
  1. Run `validateForPublish`; on failure return 400 `{ error: 'invalid', errors }`.
  2. First publish: slug = `slugify(title)`, locked via a `SLUG#` conditional put; on collision try `-2`, `-3`, ….
  3. One `TransactWriteItems`: `draft` → `published`, set `status`, `publishedAt` (first time), `updatedAt`, GSI1/GSI2 keys, and tag counts.
  4. `StartJobCommand({ appId, branchName: branch, jobType: 'RELEASE' })`.
  5. If `notify && !notifiedAt && deps.enqueue`, call `enqueue(id)`.
- Category seeds, created on the first `GET /admin/categories` when none exist (slug → name):
  - `cloud-computing` → Cloud Computing
  - `devops` → DevOps
  - `networking` → Networking
  - `ai` → Artificial Intelligence (AI)
  - `containers` → Containers
  - `cybersecurity` → Cybersecurity
  - `software-development` → Software Development

- [ ] **Step 1: Failing tests** (`aws-sdk-client-mock`):
  - `non-admin JWT gets 403 on every admin route` (loop over every route key with `groups: []`; zero DynamoDB calls).
  - `missing JWT gets 401`.
  - `create returns a draft with version 1 and no published copy`.
  - `save with stale If-Match returns 409 with current and does not write`.
  - `save never touches published or status` (the UpdateExpression sets only `draft`, `version`, `updatedAt`, `originallyPublishedAt`).
  - `publish copies draft to published, locks slug, starts an Amplify RELEASE job`.
  - `publish with an invalid draft returns 400 with every error and starts no job`.
  - `slug collision gets -2`.
  - `second publish keeps the slug and publishedAt`.
  - `unpublish sets unlisted, removes GSI2 keys, starts a job`.
  - `delete is refused for an article that was ever published`.
  - `deleting a category in use returns 409 with count` (`{ error: 'conflict', inUse: 2 }`).
  - `series reorder renumbers positions in one transaction`.
  - `body over 256 KB is rejected before any DB call`.
- [ ] **Step 2:** FAIL → implement → `npm test` PASS. Stack tests `blog-admin amplify permissions are scoped to the app branch` and `every /admin route is on blog-admin-api with the admin authorizer, and the portfolio API has no /admin route` → PASS.
- [ ] **Step 3:** Deploy; `GET $BLOG_API_URL/admin/articles` → 404 (no such route on the portfolio API); a portfolio-site token on the admin API → 401; an admin-client token for a non-admin → 403. Commit `feat(blog-api): admin articles, drafts, publish/unpublish, series, taxonomy`.

### Task 15: Images — presigned upload and "Copy to my storage"

**Spec:** design §7 (`/admin/images/*`), §8.4 (Images), §10 (S3, CSP).

**Files:**
- Modify: `infra/lambda/blog/admin.ts`, `admin.test.ts`, `infra/lib/blog-stack.ts` (blog-admin `s3:PutObject` on `articles/*` only), `customHttp.yml`
- Create: `web/src/lib/blog/images.ts`, `images.test.ts`

**Interfaces:**
- `POST /admin/images/upload-url` `{ articleId, contentType, bytes }` → `{ url, fields, publicUrl, key }`:
  - key `articles/<articleId>/<newId()>.<ext>`;
  - conditions `content-length-range` 1–5,000,000 and `eq $Content-Type`;
  - expires in 300 s;
  - writes an `IMG#<key>` item.
- `POST /admin/images/import` `{ articleId, url }` → `{ publicUrl, key }`: https only, 5 s timeout, at most 3 redirects, body capped at 5 MB, `content-type` must be `image/jpeg|png|webp|gif`.
- Web `images.ts`:
  - `prepareImage(file: File): Promise<{ blob: Blob; contentType: string; width: number; height: number }>`: rejects SVG and unknown types; GIF unchanged; others resized to max width 1600 and encoded as WebP 0.85.
  - `uploadImage(articleId: string, file: File): Promise<{ publicUrl: string; alt: string }>` (alt = file name without extension).

- [ ] **Step 1: Failing tests.**
  - `upload-url rejects image/svg+xml and bytes > 5 MB`.
  - `upload-url key is server-generated under the article prefix` (a client-supplied `key` is ignored).
  - `import rejects http:, non-image content-type, and bodies over 5 MB without writing to S3`.
  - `import stores the image and returns a media CDN URL`.
  - Web: `prepareImage rejects svg`; `gif is passed through unchanged`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3: CSP** (`customHttp.yml`), values from `urls.md`:
  - `connect-src` + the blog API host, `https://<MediaBucketName>.s3.us-east-1.amazonaws.com`, `https://<MediaCdnDomain>`, `https://<CognitoDomain>`;
  - `img-src` + `https://<MediaCdnDomain>`, `https://lh3.googleusercontent.com`;
  - `form-action` + `https://<CognitoDomain>`;
  - `script-src` + `'wasm-unsafe-eval'`;
  - add `worker-src 'self'`;
  - nothing admin-specific: `customHttp.yml` is shared by both Amplify apps and must not name the admin. Admin `connect-src` needs the admin API host, so add the `*.execute-api.us-east-1.amazonaws.com` wildcard instead of either API's exact host.

  Commit `feat(blog): S3 image upload and import`.

### Task 16: Build integration and the first public pages

**Spec:** design §5.1 (steps 2, 5, 6), §8.1, §8.2, §8.3, §10 (PII guard).

**Files:**
- Create: `infra/lambda/blog/public.ts`, `public.test.ts`, `web/scripts/fetch-blog.mjs`, `web/e2e/fixtures/blog.json` (3 articles: one standalone, two parts of one series; 2 categories), `web/e2e/fixtures/blog-empty.json`, `web/src/lib/blog/data.ts`, `web/src/app/blog/page.tsx`, `web/src/app/blog/[slug]/page.tsx`, `web/src/components/blog/ArticleCard.tsx`, `web/e2e/blog-pages.spec.ts`
- Modify: `infra/lib/blog-stack.ts` (blog-public function; `GET /blog/export`, `GET /blog/articles/{slug}/stats`), `web/package.json` (`"prebuild": "node scripts/fetch-blog.mjs"`), `web/scripts/build-e2e.mjs` (set `BLOG_FIXTURE=1`), `web/scripts/check-pii.mjs` (skip `out/blog`, `out/pagefind`), `.gitignore` (`web/.blog/`, `devto-export/`), `web/src/components/Nav.tsx` (off the home page, section links become `/#about` etc.)

**Interfaces:**
- `makePublicHandler(deps: { ddb; tableName; salt: string; now? })`:
  - `GET /blog/export` → `BlogExport` (`published` copies only; strongly-consistent base reads; header `cache-control: no-store`).
  - `GET /blog/articles/{slug}/stats` → `Stats`, or 404 when the article isn't published.
- `fetch-blog.mjs`:
  - If `BLOG_FIXTURE=1` or `AWS_BRANCH` is unset → copy `BLOG_FIXTURE_FILE ?? e2e/fixtures/blog.json`.
  - Else fetch `${NEXT_PUBLIC_BLOG_API}/blog/export` (20 s timeout) and exit 1 on any failure.
  - Output: `web/.blog/blog.json`.
- `data.ts` (server-only): `loadBlog(): BlogExport`; `getArticle(slug: string): PublicArticle | undefined`; `EMPTY_SLUG = '__empty__'`.
- `[slug]/page.tsx`:
  - `generateStaticParams()` returns the published slugs, or `[{ slug: EMPTY_SLUG }]` when there are none; that page says "Nothing here yet" with `robots: { index: false }`.
  - `generateMetadata`: title, description, canonical `/blog/<slug>/`, OG image = coverImage ?? `/og.png`.
  - Content: title, description, author chip, date, reading time, categories, tags, `ArticleBody`, and a client island calling `…/stats` that overlays "This article is no longer available" on 404.

- [ ] **Step 1: Failing tests.**
  - `public.test.ts`:
    - `export returns only published copies` (a draft-only article and a live article's draft edits are absent).
    - `export includes series position and date prefers originallyPublishedAt`.
    - `stats 404 for unlisted`.
  - `blog-pages.spec.ts`:
    - `/blog/ lists 3 fixture articles`.
    - `article page renders markdown and code highlighting`.
    - `blog pages use the portfolio palette`: `body` computed background `rgb(11, 11, 12)` and color `rgb(242, 237, 228)` on `/blog/` and an article, equal to `/`.
    - `nav section links on /blog/ go to /#about`.
    - `unpublished overlay appears when stats returns 404`.
  - Shell checks:
    - `AWS_BRANCH=main NEXT_PUBLIC_BLOG_API=http://127.0.0.1:9 node scripts/fetch-blog.mjs` exits 1.
    - `build succeeds with zero articles`: `BLOG_FIXTURE=1 BLOG_FIXTURE_FILE=e2e/fixtures/blog-empty.json npm run build` exits 0, and `out/blog/__empty__/index.html` contains `noindex`.
- [ ] **Step 2:** FAIL → implement → PASS (`npm run build:e2e && npm run e2e`; the whole existing suite stays green).
- [ ] **Step 3:** Deploy; set the Amplify env vars `NEXT_PUBLIC_BLOG_API`, `NEXT_PUBLIC_MEDIA_CDN`, `NEXT_PUBLIC_COGNITO_DOMAIN`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`. `update-app --environment-variables` replaces the whole map, so include `AMPLIFY_MONOREPO_APP_ROOT` and `NEXT_PUBLIC_DRUM_API`. Commit `feat(blog): build-time export, /blog/ and article pages`.

### Task 17: Sign-in and the admin shell

**Spec:** design §8.1 (`/admin/`, `/account/`), §8.6 (first bullet), §10 (authZ), §16 (admin on its own site).

**Files:**
- Create: `web/src/lib/auth.ts`, `auth.test.ts`, `web/src/lib/blog/api.ts`, `api.test.ts`, `web/src/app/layout.admin.tsx`, `web/src/app/page.admin.tsx`, `web/src/app/account/page.tsx`, `web/src/components/admin/{AdminShell,ArticleList,BuildStatus}.tsx`, `web/e2e/blog-admin.spec.ts`, `web/scripts/build-e2e-admin.mjs`
- Modify: `web/next.config.ts` (`pageExtensions` by `SITE_TARGET`), `web/package.json` (`oidc-client-ts`; scripts `build:e2e:admin` → `out-admin/`, `e2e:admin`), `web/playwright.config.ts` (project `admin`: serves `out-admin` on 4322, runs `blog-admin|blog-editor|blog-autosave|blog-upload|blog-subscribers` specs), `web/scripts/fetch-blog.mjs` and the Pagefind postbuild (both skip when `SITE_TARGET=admin`), `web/public/robots.txt` (`Disallow: /account/` only; no admin line)

**Interfaces:**
- `auth.ts`:
  - `signIn(returnTo?: string): Promise<void>`
  - `signOut(): Promise<void>`
  - `handleCallback(): Promise<string>` (returns `returnTo`)
  - `getAccessToken(): Promise<string | null>` (silent refresh)
  - `currentUser(): Promise<{ sub: string; email?: string; name?: string; picture?: string; groups: string[] } | null>`
  - `onAuthChange(cb: () => void): () => void`
  - Config: `NEXT_PUBLIC_COGNITO_DOMAIN`, `NEXT_PUBLIC_COGNITO_CLIENT_ID` (each Amplify app has its own client ID); redirect `${origin}/account/` on the portfolio, `${origin}/` on the admin (`NEXT_PUBLIC_SITE_TARGET`).
- `api.ts` base URL: `NEXT_PUBLIC_BLOG_API` on the portfolio; the admin app sets the same variable to the admin API URL.
- `api.ts`: `blogApi<T>(path: string, init?: RequestInit & { auth?: boolean; ifMatch?: number; timeoutMs?: number }): Promise<{ ok: true; data: T; etag?: string } | { ok: false; status: number; error: string; body?: unknown }>`. Never throws; a network error → `{ ok: false, status: 0, error: 'network' }`.
- Admin site routes: `/` (article list, also the sign-in callback) and `/edit/?id=` (Task 18). `layout.admin.tsx` uses the portfolio fonts and tokens, `robots: { index: false, follow: false }`, and the neutral title `Studio`.
- `AdminShell`: sidebar from a `SECTIONS` array (Articles · Series · Categories & tags · Subscribers, the last disabled until Task 33), so later modules append entries. Non-admin → "Not authorised" + sign out. Signed out → "Sign in with Google".
- `ArticleList`:
  - tabs *Drafts / Published / Unpublished*;
  - badge "Published · unpublished changes";
  - columns title · category · series/part · date · views · readers · likes · comments;
  - buttons "New article" and "Upload Markdown";
  - `BuildStatus` polls `GET /admin/build` every 10 s while `PENDING|RUNNING`.

- [ ] **Step 1: Failing tests.**
  - `api.test.ts`: `returns ok:false status 0 on network error`; `sends If-Match when ifMatch is set`; `adds Authorization when auth is true and a token exists`.
  - `auth.test.ts`: `currentUser parses cognito:groups from the access token`.
  - `blog-admin.spec.ts` (fake session via `addInitScript` + mocked API):
    - `non-admin sees Not authorised and no admin data is requested`.
    - `admin sees drafts and published tabs with badges`.
    - `build status shows Building then Live`.
  - Build separation checks (script `web/scripts/check-admin-split.mjs`, run in `npm run pii`):
    - `portfolio build contains no admin code`: `out/` has no `edit/` folder, and no file in `out/` contains `AdminShell`, `Upload Markdown`, `/admin/articles` or the admin API host.
    - `admin build contains no portfolio pages`: `out-admin/` has no `blog/`, `how-it-works/` or `sitemap.xml`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3: Create the admin Amplify app** (agent). Same pattern as Task 4 Step 5, with a neutral app name (not "admin"):
  - `aws amplify create-app --name drum-studio --platform WEB --repository <repo> --access-token "$(gh auth token)" --custom-rules '[{"source":"/<*>","target":"/index.html","status":"404-200"}]'`, with env `AMPLIFY_MONOREPO_APP_ROOT=web`, `SITE_TARGET=admin`, `NEXT_PUBLIC_SITE_TARGET=admin`, `NEXT_PUBLIC_BLOG_API=<AdminApiUrl>`, `NEXT_PUBLIC_COGNITO_DOMAIN`, `NEXT_PUBLIC_COGNITO_CLIENT_ID=<AdminClientId>`, `NEXT_PUBLIC_MEDIA_CDN`;
  - `create-branch main --enable-auto-build`; redeploy `BlogStack` with `-c adminUrl=https://main.<adminAppId>.amplifyapp.com` so the admin client callback and CORS match.
  - Tell the owner the admin URL in chat only.
- [ ] **Step 4:** Commit `feat(admin): separate admin site, Cognito sign-in, admin shell, article list`. Making the owner an admin happens in the Phase 5 owner list (Task 21).

### Task 18: The editor — fields, toolbar, preview, images, tags, series, actions

**Spec:** design §8.4 (all bullets except Upload `.md` and Automatic draft saving), brief §5.1, §5.2, §5.4–§5.6, §5.8.

**Files:**
- Create: `web/src/lib/blog/toolbar.ts`, `toolbar.test.ts`, `web/src/app/admin/edit/page.tsx`, `web/src/components/admin/{Editor,Toolbar,TagInput,CategoryPicker,SeriesPicker,PublishBar,SeriesManager,TaxonomyManager}.tsx`, `web/e2e/blog-editor.spec.ts`

**Interfaces:**
- `toolbar.ts`:
  - `type Format = 'h1'|'h2'|'h3'|'bold'|'italic'|'strike'|'highlight'|'ol'|'ul'|'quote'|'link'|'code'|'codeblock'|'table'|'divider'`
  - `applyFormat(text: string, selStart: number, selEnd: number, f: Format, opts?: { url?: string; lang?: string }): { text: string; selStart: number; selEnd: number }`
  - `insertAt(text: string, pos: number, snippet: string): { text: string; selStart: number; selEnd: number }`
  - Pure functions. The component applies the result with `setRangeText` (or `execCommand('insertText')`) so the browser's undo works.
- `Editor({ id }: { id: string })`:
  - Owns the `ArticleFields` state.
  - Renders: Write|Preview tabs, cover, title (counter /150), description (word counter /150), Toolbar, `<textarea aria-label="Article body">`, TagInput, CategoryPicker, SeriesPicker, "Originally published" date, PublishBar.
  - Shortcuts: Ctrl/⌘+B, I, K, Shift+K.
  - Preview = `<ArticleBody html={renderArticle(body)} />`; images not on the media CDN render as a "Copy to my storage" placeholder.
  - Images from the toolbar, paste or drop → `uploadImage`. While uploading, `![Uploading <name>…]()` sits at the cursor; it is replaced by `![<alt>](<publicUrl>)`, or removed with a toast on failure.
- `PublishBar`:
  - Save draft.
  - Publish: dialog with a slug preview and a "Notify subscribers" checkbox (checked by default on first publish unless an originally-published date is set).
  - Update published article: only when `status==='published' && hasUnpublishedChanges`.
  - Unpublish.
  - Delete: never-published articles only.

  `validateForPublish` errors are listed inline before any API call; PII hits are an overridable warning.

- [ ] **Step 1: Failing tests.**
  - `toolbar.test.ts`:
    - `bold wraps selection` (`'a b c'`, sel 2–3 → `'a **b** c'`, selection stays on `b`).
    - `bold with empty selection inserts **text** and selects "text"`.
    - `h2 prefixes the current line and replaces an existing heading level`.
    - `ul prefixes every selected line`.
    - `codeblock wraps with fences and the language`.
    - `table inserts a 3x3 GFM table`.
    - `link wraps selection as [sel](url)`.
    - `highlight wraps with ==`.
  - `blog-editor.spec.ts`:
    - `typing markdown and using the toolbar mix` (type `Hello`, select it, Ctrl+B, type ` world` → body `**Hello** world`).
    - `preview shows bold, table and highlighted code`.
    - `image upload inserts at the cursor and appears in preview` (mock `upload-url` + S3 POST 204).
    - `failed image upload removes the placeholder and shows an error`.
    - `tags: pick existing, create new, max 4, remove`.
    - `series: create a new series by name, then a second article picks it`.
    - `publish blocked with errors listed when description > 150 words`.
    - `publish → unpublish → update flow calls the right endpoints and badges change`.
    - `editor keyboard path passes axe`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(admin): article editor with toolbar, live preview, images, tags, series, publishing`.

### Task 19: Automatic draft saving, offline recovery, conflicts

**Spec:** design §8.4 (Automatic draft saving), brief §5.7.

**Files:**
- Create: `web/src/lib/blog/autosave.ts`, `autosave.test.ts`, `web/src/components/admin/{SaveIndicator,ConflictDialog,RestorePrompt}.tsx`, `web/e2e/blog-autosave.spec.ts`
- Modify: `web/src/components/admin/Editor.tsx`

**Interfaces:**
- `type SaveStatus = 'saved'|'dirty'|'saving'|'offline'|'error'|'conflict'`
- `createAutosave(o: { key: string; version: number; save: (f: ArticleFields, version: number) => Promise<{ ok: true; version: number; savedAt: string } | { ok: false; status: number; current?: AdminArticle }>; storage?: Pick<Storage,'getItem'|'setItem'|'removeItem'>; isOnline?: () => boolean; debounceMs?: number; maxWaitMs?: number; now?: () => number })` returns:
  - `change(f: ArticleFields): void`
  - `flush(): Promise<void>`
  - `status(): SaveStatus`
  - `onStatus(cb: (s: SaveStatus, info?: { savedAt?: string; current?: AdminArticle }) => void): () => void`
  - `resolveConflict(choice: 'mine'|'theirs'): Promise<void>`
  - `pendingLocal(): { fields: ArticleFields; at: number } | null`
  - `dispose(): void`
- Storage writes are wrapped in try/catch (same rule as `lib/storage.ts`). Retry backoff 2 s, 4 s, 8 s, capped at 30 s. The window `online` event triggers `flush()`.

- [ ] **Step 1: Failing tests** (fake timers):
  - `saves 1500 ms after the last change, once`.
  - `continuous typing still saves every 10 s`.
  - `every change is written to storage immediately`.
  - `edits made during an in-flight save are sent next and not marked saved early`.
  - `network failure → offline, retries with backoff, online event flushes immediately`.
  - `409 → conflict with current; 'mine' re-saves with current.version; 'theirs' drops local and clears storage`.
  - `storage that throws does not stop server saves`.
  - `successful save clears the stored copy only if nothing changed since`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3: Wire into the Editor.**
  - The first keystroke on a new article creates it (`POST`) and replaces the URL with `?id=`.
  - `beforeunload` prompts while status is not `saved`.
  - `RestorePrompt` shows when `pendingLocal()` is newer than the server's `savedAt` and different.
  - `SaveIndicator` (`aria-live="polite"`) texts: `Saving…`, `Saved HH:MM ✓`, `Offline — saved on this device`, `Save failed — retrying`, `Changed elsewhere`.
  - `ConflictDialog` buttons: `Keep mine (overwrite)`, `Load the newer version`, `Compare side by side`.
- [ ] **Step 4: e2e** (all PASS):
  - `typing autosaves without clicking save`.
  - `reload mid-edit offers restore and recovers text` (PUT aborted via `page.route`).
  - `offline then online syncs` (`context.setOffline`).
  - `second tab save causes the conflict dialog in the first`.

  Commit `feat(admin): automatic draft saving with offline recovery and conflict handling`.

### Task 20: Markdown upload and the dev.to export helper

**Spec:** design §8.4 (Upload `.md`, dev.to export helper), brief §5.3.

**Files:**
- Create: `web/src/lib/blog/frontmatter.ts`, `frontmatter.test.ts`, `web/src/components/admin/MarkdownUpload.tsx`, `web/scripts/devto-export.mjs`, `web/scripts/devto-export.test.mjs` (`node --test`), `web/e2e/blog-upload.spec.ts`

**Interfaces:**
- `parseMarkdownFile(text: string): { fields: Partial<ArticleFields> & { seriesName?: string }; originallyPublishedAt?: string; warnings: string[]; webImages: string[]; localImages: string[] }`:
  - Front matter = the leading `---` block, parsed with `yaml` (`maxAliasCount: 0`; non-string values ignored).
  - Keys used: `title, description, tags` (list or comma string), `categories, cover_image, series, date`. All other keys, including `published`, are ignored.
  - No title → the first `# ` line becomes the title and is removed.
  - `{% … %}` → a warning, replaced by `[<url>](<url>)` when a URL is present.
- `MarkdownUpload`: several `.md` files at once (≤ 1 MB each). Each file → `POST /admin/articles` with the parsed fields; tags and series are matched by name, or created on save. Then the first draft opens.
- Editor banners:
  - "N images are hosted elsewhere — Copy to my storage" (calls `/admin/images/import` per URL and rewrites the body);
  - "Upload this image" picker per local path.
- `devto-export.mjs <username> [outDir=devto-export]`:
  - Pages through `https://dev.to/api/articles?username=<u>&page=N&per_page=100`, fetches `https://dev.to/api/articles/<id>` for `body_markdown`, and writes `<outDir>/<slug>.md`.
  - Front matter: `title, description, tags` (from `tag_list`), `cover_image, series` (if present), `date` (`published_at`).
  - 1 request/second; retries 3× on 429.
  - Exports `toMarkdownFile(article): string`.

- [ ] **Step 1: Failing tests.**
  - `frontmatter.test.ts`:
    - `front matter fills title, description, tags, series, cover, date`.
    - `no front matter → first H1 is the title and removed`.
    - `no description → empty description`.
    - `published: true is ignored`.
    - `hostile front matter is ignored safely` (alias bomb, `title: [1,2]`, `__proto__` key → no throw, H1 fallback, no prototype pollution).
    - `web and local images are listed`.
    - `liquid tags produce warnings and become links`.
  - `devto-export.test.mjs`: `toMarkdownFile maps dev.to JSON to front matter and body`.
  - `blog-upload.spec.ts`:
    - `uploading a .md creates a draft and does not publish` (no `/publish` call).
    - `copy to my storage rewrites remote image URLs`.
    - `upload, edit, then publish works like a written article`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(admin): markdown upload and dev.to export helper`.

### Task 21: Phase 5 live verification and gate

- [ ] **Step 1:** Run `cd infra && npm test`, then `cd web && npm test && npm run build:e2e && npm run e2e && npm run e2e:reduced && npm run pii` → all PASS.
- [ ] **Step 2:** Push `main`; wait for `SUCCEED` on **both** Amplify apps. Check that `$SITE_URL/admin/` returns the portfolio 404 page.
- [ ] **Step 2b: Phase 5 owner list.** Give the owner, in one message, numbered with click-by-click steps:
  1. Open the admin URL (sent in chat) and sign in once with Google. Then the agent runs `aws cognito-idp admin-add-user-to-group --user-pool-id $USER_POOL_ID --username <Google_… from list-users> --group-name admin`, and the owner signs out and in again.
  2. Turn on Google 2-Step Verification (or a passkey) on that Google account, because it is now the only key to the admin.
  3. Do the live check in Step 3 together.
  4. After the agent runs the export in Step 4: upload the files, click "Copy to my storage", review each draft and publish when ready.
- [ ] **Step 3: Live, with the owner:**
  1. Write a test article with two images and a code block.
  2. Close the tab mid-sentence and reopen; the text is restored.
  3. Publish; the build shows `Live ✓`.
  4. `/blog/<slug>/` matches the preview.
  5. `curl -s $SITE_URL/blog/<slug>/ | grep og:image` matches.
  6. Unpublish, then delete the test article.
- [ ] **Step 4: dev.to migration.** Run `node web/scripts/devto-export.mjs joshuaer`. **OWNER** uploads the files, clicks "Copy to my storage", reviews the drafts, and publishes when ready.
- [ ] **Step 5: Phase 5 review gate** (reviewer agent):
  - design §5–§8.5, §10;
  - Review Focus 1–3;
  - IAM scope of blog-admin (S3 prefix, Amplify branch);
  - no CSP violations on the admin `/edit/` page;
  - the admin split: nothing in the live portfolio (HTML, JS, robots.txt, sitemap, headers) points to the admin.

---

## Phase 6 — Reader experience

### Task 22: Views and readers

**Spec:** design §6 (View dedupe, Reader, Stats), §7 (`/blog/stats`, `/view`), brief §3.3.

**Files:**
- Modify: `infra/lambda/blog/public.ts`, `public.test.ts`, `infra/lib/blog-stack.ts` (routes; SSM SecureString `/blog/visitor-salt` read at cold start)
- Create: `web/src/components/blog/LiveCounts.tsx`, `web/src/lib/blog/visitor.ts`

**Interfaces:**
- `POST /blog/articles/{id}/view` `{ visitorId }` (UUID, else 400) → `{ views, readers }`:
  - conditional put `VIEW#<id>#<hash>` with `ttl = now + 1800`; if new → `ADD views 1`;
  - conditional put `READER#<id>#<hash>`; if new → `ADD readers 1`;
  - unpublished article → 404.
- `GET /blog/stats?ids=a,b` (≤ 50) → `Record<string, Stats>`.
- `visitorId(): string`: localStorage `blog.visitor`, falling back to an in-memory id.
- `LiveCounts({ articleId, mode: 'card'|'article' })`:
  - `article` mode posts the view once when the tab is visible, then shows views · readers · likes · comments;
  - `card` mode reads one batched `GET /blog/stats` per page.

- [ ] **Step 1: Failing tests:**
  - `a refresh within 30 minutes does not add a view`.
  - `a new visitor adds a view and a reader`.
  - `the same visitor after 30 minutes adds a view but not a reader`.
  - `invalid visitorId → 400 with no writes`.
  - `stats batch caps at 50 ids`.
  - `raw visitorId is never written` (every written key contains only the hash).
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(blog): views and unique readers`.

### Task 23: Blog index — cards, search, category filters

**Spec:** design §8.1 (`/blog/`, category pages, `index.json`), §8.2 (states), brief §2.

**Files:**
- Create: `web/src/components/blog/BlogIndex.tsx`, `web/src/app/blog/index.json/route.ts`, `web/src/app/blog/category/[slug]/page.tsx`, `web/e2e/blog-index.spec.ts`
- Modify: `web/src/app/blog/page.tsx`, `ArticleCard.tsx`, `web/package.json` (`pagefind` dev dep; `"postbuild": "pagefind --site out --glob \"blog/**/*.html\" --output-subdir pagefind"`), `web/src/app/blog/[slug]/page.tsx` (`data-pagefind-body` on the article, `data-pagefind-filter="category"` on category chips, `data-pagefind-meta` for title/description/date)

**Interfaces:**
- `index.json` (`dynamic = 'force-static'`): `CardData[]`, newest first, where `CardData = { id, slug, title, description, date, categories, tags, coverImage? }` (exported from `types.ts`).
- `BlogIndex({ initial: CardData[]; categories: Category[]; activeCategory?: string })`:
  - 12 cards server-rendered; "Load more" fetches `index.json` once and pages by 12.
  - A non-empty query uses Pagefind (`/pagefind/pagefind.js`, loaded on first focus), with the category as a Pagefind filter.
  - State lives in the URL: `?q=&category=`.
  - Empty state "No articles match — try another word or category"; skeletons while loading.
- Card: cover (or a `ProjectCover`-style typographic cover), title, description, date, first category, tags, `LiveCounts mode="card"`.

- [ ] **Step 1: Failing e2e** (Pagefind runs inside `build:e2e`):
  - `cards show title, description, date, category, tags, image and counts`.
  - `search finds an article by a word only in its body`.
  - `search by tag`.
  - `category filter shows only that category`.
  - `search and category work together`.
  - `/blog/category/devops/ is pre-rendered with the chip active`.
  - `no results shows the empty state`.
  - `360px has no horizontal scroll`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(blog): index with search and category filters`.

### Task 24: Article page complete, series pages, RSS, sitemap

**Spec:** design §8.3, §8.1 (series, rss, sitemap), brief §3, §4.2.

**Files:**
- Create: `web/src/lib/blog/related.ts`, `related.test.ts`, `web/src/components/blog/{SeriesBox,ShareMenu,EngagementBar}.tsx`, `web/src/app/blog/series/[slug]/page.tsx`, `web/src/app/blog/rss.xml/route.ts`, `web/src/app/sitemap.ts`, `web/e2e/blog-article.spec.ts`
- Modify: `web/src/app/blog/[slug]/page.tsx`
- Delete: `web/public/sitemap.xml`

**Interfaces:**
- `relatedArticles(a: PublicArticle, all: PublicArticle[], n = 3): PublicArticle[]`: score = 2 × shared tags + shared categories; excludes self and the same series; ties go to the newer article.
- `seriesNav(a: PublicArticle, all: PublicArticle[]): { series: Series; parts: { slug: string; title: string; position: number }[]; index: number; prev?: { slug: string; title: string }; next?: { slug: string; title: string } } | null`: published parts only, sorted by position.
- `ShareMenu({ url, title })`: `navigator.share` when available; otherwise:
  - Copy link (toast "Link copied");
  - LinkedIn `https://www.linkedin.com/sharing/share-offsite/?url=`;
  - X `https://x.com/intent/post?url=&text=`;
  - WhatsApp `https://wa.me/?text=`;
  - Facebook `https://www.facebook.com/sharer/sharer.php?u=`;
  - Email `mailto:?subject=&body=`.
- `EngagementBar`: like and comment slots (filled in Phase 7), share, counts; sticky at the side at ≥ 1024 px, bottom bar below that.
- JSON-LD `BlogPosting`: headline, description, datePublished, dateModified, author Person, image, mainEntityOfPage.
- RSS 2.0: the 20 newest articles.
- Sitemap: `/`, `/how-it-works/`, `/blog/`, articles, series, categories, `/privacy/`. Never the `__empty__` pages.

- [ ] **Step 1: Failing tests.**
  - `related.test.ts`:
    - `related ranks shared tags above shared categories and excludes the same series`.
    - `series nav skips unpublished parts` (positions 1, 3 present → part 3's prev is part 1).
    - `series order follows position not date`.
  - `blog-article.spec.ts`:
    - `shows title, description, author, date, updated date, reading time, categories, tags, counts`.
    - `series box says "This article is part of the <name> series", Part 2 of 2, prev link works`.
    - `series overview lists parts in order`.
    - `related shows up to 3`.
    - `copy link copies the canonical URL`.
    - `share links carry the encoded URL`.
    - `JSON-LD BlogPosting present`.
    - `rss.xml parses with the fixture items`.
    - `sitemap lists articles and not __empty__`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(blog): complete article page, series pages, share, RSS, sitemap`.

### Task 25: Portfolio integration, admin stats, privacy, canary, Phase 6 gate

**Spec:** design §8.1 (portfolio integration, `/privacy/`), §10 (monitoring), brief §9.1.

**Files:**
- Create: `web/src/app/privacy/page.tsx`
- Modify:
  - `web/src/components/Nav.tsx`: `[ BLOG ]` → `/blog/`.
  - `web/src/components/sections/Community.tsx`: Writing = the 3 newest from `loadBlog()`, internal links; keep today's list while there are none.
  - `web/src/components/sections/Footer.tsx`: Blog and Privacy links.
  - `web/src/components/admin/ArticleList.tsx`: totals row.
  - `infra/lib/talking-drum-stack.ts`: the canary also loads `${siteUrl}/blog/` and asserts 200 + the text `Blog`.
  - `web/e2e/content.spec.ts`: nav includes BLOG.

- [ ] **Step 1: Failing tests:**
  - `nav has BLOG and it reaches /blog/`.
  - `Writing links to internal blog articles`.
  - `privacy page lists what is stored` (it contains `Google`, `email`, `comments`, `subscriptions`, `delete`).
  - `axe: /blog/, an article, a series page, /privacy/ have zero serious/critical violations`.
  - Stack test `canary script checks /blog/`.
- [ ] **Step 2:** FAIL → implement → PASS; `cdk deploy TalkingDrumStack`.
- [ ] **Step 3:** Push; `SUCCEED`. Lighthouse mobile on `$SITE_URL/blog/` and one live article: perf ≥ 90, others ≥ 95. The home page still meets its Part 1 scores.
- [ ] **Step 4: Phase 6 review gate:** every bullet of brief §2.1–§4.2 has a passing test; Review Focus 4; the palette check passes.

---

## Phase 7 — Accounts & engagement

### Task 26: Profiles, account linking, sign-in UI, profile cards

**Spec:** design §6 (User profile), §7 (`/me`, `/users/{sub}`), §8.6, brief §6.

**Files:**
- Create: `infra/lambda/blog/user.ts`, `user.test.ts`, `infra/lambda/blog/presignup.ts`, `presignup.test.ts`, `web/src/components/blog/{SignInButton,ProfileCard,ProfileForm}.tsx`, `web/e2e/blog-account.spec.ts`
- Modify:
  - `infra/lib/blog-stack.ts`: blog-user function; pre-sign-up trigger with `cognito-idp:ListUsers` and `cognito-idp:AdminLinkProviderForUser` on the pool.
  - `infra/lambda/blog/public.ts`: `GET /users/{sub}`.
  - `web/src/app/account/page.tsx`.
  - `web/src/components/Nav.tsx`: avatar / Sign in.

**Interfaces:**
- `GET /me` → `Profile & { emailPublic: boolean; email: string }`, created from the token claims on the first call.
- `PUT /me` `{ name?, headline?, profession?, role?, country?, city?, emailPublic? }`: each ≤ 120 chars, trimmed, control characters stripped. `sub` always comes from the JWT.
- `DELETE /me`: removes the profile, the user's likes (decrementing counts) and the Cognito user. Their comments remain with `author: null` ("Deleted user").
- `GET /users/{sub}` → `Profile`, with email only when `emailPublic`.
- `presignup.ts`:
  - `PreSignUp_ExternalProvider` with an existing user of the same verified email → `AdminLinkProviderForUser` (one `sub`).
  - `PreSignUp_SignUp` with an existing Google user → link the other way.
- `ProfileCard({ sub })`: a button-triggered popover; `Esc` closes and focus returns. Shows picture or initials, name, headline, profession/role, country.

- [ ] **Step 1: Failing tests:**
  - `PUT /me ignores a body sub and only edits the caller`.
  - `profile fields over 120 chars → 400`.
  - `GET /users/{sub} hides email unless emailPublic`.
  - `DELETE /me removes likes and decrements counts`.
  - `presignup links Google to an existing email user`.
  - e2e:
    - `first sign-in lands on /account/ with the Google name pre-filled and optional fields editable`.
    - `profile card opens from a name and closes with Esc`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(accounts): profiles, account linking, profile cards`.

### Task 27: Likes and the likers list

**Spec:** design §6 (Like), §7, brief §7.1.

**Files:**
- Modify: `infra/lambda/blog/user.ts`, `public.ts`, tests, `web/src/components/blog/EngagementBar.tsx`
- Create: `web/src/components/blog/{LikeButton,LikersList}.tsx`, `web/e2e/blog-likes.spec.ts`

**Interfaces:**
- `PUT /blog/articles/{id}/like` → `{ liked: true, likes }`; `DELETE` → `{ liked: false, likes }`. Both run as a transaction: a conditional put/delete plus `ADD likes ±1`. A failed condition returns the current state with the count unchanged.
- `GET /blog/articles/{id}/likes?cursor=` → `{ items: Profile[]; cursor? }`, 50 per page.
- `LikeButton`: optimistic toggle with rollback; signed out → `signIn(location.href)`.

- [ ] **Step 1: Failing tests:**
  - `liking twice keeps likes at 1`.
  - `unlike when not liked is a no-op`.
  - `like on an unpublished article → 404`.
  - e2e: `like, see 1, open likers, open a profile card, unlike`; `signed-out like opens sign-in`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(engagement): likes and likers list`.

### Task 28: Threaded comments, edit/delete, moderation, author alerts

**Spec:** design §6 (Comment / reply), §7, §8.6 (Threaded comments), brief §7.2.

**Files:**
- Create: `web/src/lib/blog/comments.ts`, `comments.test.ts`, `web/src/components/blog/Comments.tsx`, `web/e2e/blog-comments.spec.ts`
- Modify: `infra/lambda/blog/user.ts`, `public.ts`, tests, `infra/lib/blog-stack.ts` (SNS `blog-author-alerts` + email subscription `josuefotseu02@gmail.com`; blog-user `sns:Publish` on it), `web/src/lib/blog/markdown.test.ts`

**Interfaces:**
- `POST /blog/articles/{id}/comments` `{ body, parentId? }` → 201 `CommentDTO`:
  - Parent at depth 3 → stored with the parent's `parentId` at depth 3 (the client adds the `@Name ` prefix).
  - Parent missing, or from another article → 400.
  - 5/min and 50/day per `sub` → 429.
  - Publishes to `blog-author-alerts`: `New comment on "<title>" by <name>: <first 200 chars> — <SITE_URL>/blog/<slug>/#comment-<id>`.
- `PATCH /comments/{articleId}/{commentId}` `{ body }` → `CommentDTO` (owner only; sets `updatedAt`).
- `DELETE /comments/{articleId}/{commentId}`: owner or admin. With replies → `deleted: true` and the body cleared; without → removed. `comments` is decremented in both cases.
- `GET /blog/articles/{id}/comments?cursor=` → `{ items: CommentDTO[]; cursor? }`: Query `CMT#` descending, collecting until 10 distinct roots plus every item of the 10th root.
- `buildTree(items: CommentDTO[]): CommentNode[]` (`CommentNode = CommentDTO & { replies: CommentNode[] }`): roots newest first, replies oldest first, pages merged by `rootId`.
- `replyTarget(c: CommentDTO, authorName: string): { parentId: string; prefix: string }`: depth < 3 → `{ parentId: c.id, prefix: '' }`; depth 3 → `{ parentId: c.parentId!, prefix: '@' + authorName + ' ' }`.
- `Comments({ articleId })`:
  - count heading, comment box on top, threads indented with a copper rule per level;
  - avatar/name/headline open ProfileCard;
  - relative time with the exact date in `title`;
  - body via `renderComment`;
  - Reply, Edit/Delete (own), Delete (admin), "edited", "[deleted]";
  - Load more; anchors `#comment-<id>`.

- [ ] **Step 1: Failing tests:**
  - `cannot edit or delete another user's comment` (403, no write).
  - `admin can delete any comment`.
  - `reply to a depth-3 comment is stored at depth 3 under the same parent`.
  - `parent from another article → 400`.
  - `deleting a comment with replies keeps a [deleted] placeholder`.
  - `6th comment within a minute → 429`.
  - `new comment publishes an author alert`.
  - `comment page returns whole threads`.
  - `buildTree nests replies and merges pages`.
  - `replyTarget flattens at depth 3`.
  - `comment renderer drops images, headings and raw HTML`.
  - e2e:
    - `comment, reply, reply to reply; a 4th-level reply shows @Name at level 3`.
    - `edit own shows edited`.
    - `delete own with replies shows [deleted]`.
    - `signed-out user reads threads and sees Sign in to comment`.
- [ ] **Step 2:** FAIL → implement → PASS. Deploy; **OWNER** confirms the SNS email. Commit `feat(engagement): threaded comments with moderation and author alerts`.

### Task 29: Email one-time-code sign-in (SES sandbox) and Phase 7 gate

**Spec:** design §4 (Auth), §8.6, §12 (Phase 7), brief §6.1 option 2.

**Files:**
- Modify: `infra/lib/blog-stack.ts`, `infra/test/blog-stack.test.ts`

- [ ] **Step 1: Failing stack tests:**
  - `pool allows EMAIL_OTP as a first factor`.
  - `pool sends email through SES` (`EmailConfiguration.EmailSendingAccount: 'DEVELOPER'`).
  - `name is a required attribute`.
  - `client supports COGNITO and Google`.
- [ ] **Step 2: Implement.**
  - SES email identity `josuefotseu02@gmail.com` (sandbox).
  - `email: UserPoolEmail.withSES({ fromEmail, sesRegion: 'us-east-1' })`.
  - `signInPolicy.allowedFirstAuthFactors: { password: true, emailOtp: true }`.
  - `selfSignUpEnabled: true`; `standardAttributes.fullname.required: true`.
  - Client `authFlows.user: true`.
- [ ] **Step 3:** Deploy. **OWNER** clicks the SES verification email. Verify one more test recipient; sign up with an email code on managed login → lands on `/account/` with the name set.
- [ ] **Step 4:** Push; `SUCCEED`.
  - Live smoke: a Google user likes, comments and replies to a reply; a second browser sees the profile card; the owner gets the alert and deletes the comment.
  - **Phase 7 review gate:** Review Focus 2 and 3; the authZ matrix; no email address in any public response (`GET /users`, `/likes`, `/comments` contain no `@` except in comment bodies).

---

## Phase 8 — Subscriptions & notifications

### Task 30: Subscribe API — form, confirm, preferences, unsubscribe, push registration

**Spec:** design §6 (Subscriber, Push subscription), §7 (`/subscribe*`), §9 (consent), brief §8.

**Files:**
- Create: `infra/lambda/blog/subscribe.ts`, `subscribe.test.ts`
- Modify: `infra/lib/blog-stack.ts`: blog-subscribe function; SSM SecureString `/blog/hmac-key` and `/blog/vapid` (JSON `{publicKey, privateKey}`), generated once with `npx web-push generate-vapid-keys` and stored with `aws ssm put-parameter --type SecureString`.

**Interfaces:**
- `POST /subscribe` `{ name, email, country?, city?, userStatus?: 'student'|'professional', profession?, scope: 'all'|'categories', categories?: string[], channels: { email: boolean; push: boolean }, website?: string }` → always 202 `{ ok: true, token? }`:
  - `token` is returned only when `channels.push`.
  - `website` is the honeypot; filled → no write.
  - Email channel while `EMAIL_ENABLED=false` → 400.
  - Push only → `active`; with email → `pending` (confirm email sent from Task 34).
  - Consent record per channel: `{ channel, granted: true, at, textVersion: 'v1', source: 'subscribe-form' }`.
- `token(subId) = base64url(subId + '.' + HMAC-SHA256(key, subId))`; `verifyToken(t): string | null` (constant-time compare).
- `GET /subscribe/confirm?token=` → sets `confirmedAt`, status `active`, 302 to `/subscribe/manage/?token=…&confirmed=1`.
- `GET /subscribe/preferences?token=` → the subscriber's view (no internal keys). `PUT` updates it and appends a consent record per channel change.
- `POST /subscribe/unsubscribe?token=[&all=1]`: channels off, or remove everything and keep `SUPPRESS#<sha256(email)>`. Also serves the RFC 8058 one-click POST.
- `POST /subscribe/push?token=` `{ endpoint, keys: { p256dh, auth } }`: the endpoint must be `https:`.

- [ ] **Step 1: Failing tests:**
  - `token for one subscriber cannot read or change another` (tampered → 404, zero writes).
  - `same email twice updates preferences and does not reveal existence`.
  - `honeypot filled → no write`.
  - `4th subscribe from one IP within an hour → 429`.
  - `email channel refused while EMAIL_ENABLED is false`.
  - `consent recorded per channel and on every change`.
  - `unsubscribe all keeps only a suppression hash`.
  - `re-subscribing after suppression creates a fresh consent record`.
  - `push endpoint must be https`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(subscribe): subscription API with consent records and signed links`.

### Task 31: Subscribe dialog, manage page, service worker

**Spec:** design §8.7, §9 (service worker, manifest), brief §8.1–§8.3.

**Files:**
- Create: `web/src/components/blog/SubscribeDialog.tsx`, `web/src/lib/push.ts`, `web/public/sw.js`, `web/public/manifest.webmanifest`, `web/src/app/subscribe/manage/page.tsx`, `web/e2e/blog-subscribe.spec.ts`
- Modify: `web/src/app/blog/page.tsx`, `web/src/app/blog/[slug]/page.tsx` (Subscribe buttons), `web/src/app/layout.tsx` (`<link rel="manifest">`)

**Interfaces:**
- `pushSupport(): 'supported'|'ios-needs-home-screen'|'unsupported'`.
- `subscribePush(token: string): Promise<'granted'|'denied'|'error'>`: calls `Notification.requestPermission()` only inside this click-driven call, then `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: NEXT_PUBLIC_VAPID_PUBLIC_KEY })`, then `POST /subscribe/push`.
- `sw.js`: `push` → `showNotification(title, { body, data: { url }, icon: '/favicon.svg' })`; `notificationclick` → `clients.openWindow(url)`. No fetch handler.
- Dialog (design §8.7):
  - native `<dialog>`, focus trapped, `Esc` closes;
  - job title only for "Working professional";
  - category checkboxes when "Only these topics" is chosen;
  - nothing pre-ticked;
  - the email checkbox only when `NEXT_PUBLIC_EMAIL_ENABLED === 'true'`, otherwise "Email updates coming soon";
  - success and error states.

- [ ] **Step 1: Failing e2e:**
  - `no permission prompt before the user ticks and submits` (spy via `addInitScript`).
  - `required name and email enforced`.
  - `job title appears only for Working professional`.
  - `choosing topics sends scope categories`.
  - `email option hidden until enabled`.
  - `manage page updates topics and unsubscribes`.
  - `axe on the dialog and manage page`.
- [ ] **Step 2:** FAIL → implement → PASS. Commit `feat(subscribe): subscribe dialog, push registration, manage page`.

### Task 32: Notification worker and publish trigger

**Spec:** design §5.1 step 4, §9, Review Focus 5.

**Files:**
- Create: `infra/lambda/blog/notify.ts`, `notify.test.ts`
- Modify:
  - `infra/lambda/blog/admin.ts`: pass `enqueue` (`SendMessage {articleId}`).
  - `infra/lib/blog-stack.ts`:
    - SQS `blog-notify` (visibility 900 s; DLQ with maxReceiveCount 20);
    - notify Lambda 512 MB / 900 s, batch size 1, `reportBatchItemFailures`;
    - DLQ alarm `ApproximateNumberOfMessagesVisible > 0` → ops-alerts.

**Interfaces:**
- `makeNotifyHandler(deps: { ddb; sqs; ses?; sendPush: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<{ statusCode: number }>; tableName; queueUrl; siteUrl; emailEnabled: boolean; fetchImpl?: typeof fetch; now? })`, consuming `SQSEvent` bodies `{ articleId }`:
  1. Skip if the article isn't published or `notifiedAt` is set.
  2. `GET ${siteUrl}/blog/<slug>/` ≠ 200 → `ChangeMessageVisibility(60)` + batch item failure.
  3. Active subscribers with scope `all` or overlapping categories.
  4. Per channel: conditional put `NOTIF#<articleId>` / `<subId>#<channel>`, then send.
  5. Push 404/410 → delete that `PUSH#` item.
  6. Set `notifiedAt`.
- Push payload: `{ title, body: description (≤ 140 chars), url: '/blog/<slug>/' }`.

- [ ] **Step 1: Failing tests:**
  - `waits until the page returns 200`.
  - `DevOps-only subscriber is not notified for a Networking article`.
  - `scope all is notified`.
  - `retried message notifies each subscriber once`.
  - `republish does not notify again`.
  - `410 from push removes the subscription`.
  - `email skipped when emailEnabled is false`.
  - `draft-only article is never notified`.
- [ ] **Step 2:** FAIL → implement → PASS. Deploy; set the Amplify env `NEXT_PUBLIC_VAPID_PUBLIC_KEY`. Commit `feat(notify): category-matched push notifications after publish`.

### Task 33: Subscriber admin and Phase 8 gate

**Spec:** design §7 (`/admin/subscribers`), brief §9.2.

**Files:**
- Create: `web/src/components/admin/SubscriberList.tsx`, `web/e2e/blog-subscribers.spec.ts`
- Modify: `infra/lambda/blog/admin.ts`, `admin.test.ts`, `web/src/components/admin/AdminShell.tsx` (enable Subscribers)

**Interfaces:**
- `GET /admin/subscribers?status=&category=&channel=&q=&cursor=` → `{ items: AdminSubscriber[]; cursor?; totals: { active; pending; unsubscribed } }`. `AdminSubscriber` = all subscriber fields + `channels` + `consents` + `pushDevices: number`.
- `PUT /admin/subscribers/{id}` `{ channels?: { email?: false; push?: false }; status?: 'unsubscribed' }`: the admin can only turn things **off**. Appends a consent record with `source: 'admin'`.
- `DELETE /admin/subscribers/{id}`: removes the subscriber and their push items, keeping a suppression hash.
- UI:
  - table: name, email, country/city, student/professional, profession, topics, channel badges, status, created;
  - filters and search;
  - detail drawer with the consent history;
  - Remove (with a confirm dialog).

- [ ] **Step 1: Failing tests:**
  - `admin cannot turn a channel on`.
  - `non-admin 403`.
  - e2e: `filter by category and channel, open details with consent history, remove`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Push; `SUCCEED`.
  - Live smoke: subscribe in desktop Chrome, push only, *DevOps* only → a DevOps test article notifies after its page is live; a Networking test article does not. Unpublish and delete both.
  - **Phase 8 review gate:** Review Focus 5, consent records, privacy, DLQ alarm.

---

## Phase 9 — Domain & email go-live (BLOCKED until the owner buys the domain)

### Task 34: Custom domain, SES production, email features on

**Spec:** design §12 (Phase 9), §9 (email), §2.3 (double opt-in, one-click unsubscribe).

**Files:**
- Create: `infra/lambda/blog/email.ts`, `email.test.ts`, `docs/ses-production-request.md`
- Modify: `infra/lib/blog-stack.ts`, `infra/lambda/blog/subscribe.ts`, `notify.ts` (+ tests), `customHttp.yml`, `web/src/content/site.ts` (`SITE_URL`), `web/public/robots.txt`, `docs/submission/urls.md`

**Interfaces:**
- `confirmEmail(name: string, link: string): { subject: string; html: string; text: string }`
- `articleEmail(a: PublicArticle, links: { article: string; preferences: string; unsubscribe: string }): { subject; html; text; headers: { 'List-Unsubscribe': string; 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }`
- Both use the palette, include a plain-text part, and have no tracking pixels.

- [ ] **Step 1: OWNER** gives the domain name and registrar.
- [ ] **Step 2: DNS and Amplify domain.**
  - Amplify custom domain (`create-domain-association`, apex + `www`); the **OWNER** adds the DNS records if the domain is not in Route 53.
  - SES domain identity with Easy DKIM, custom MAIL FROM `mail.<domain>`, and DMARC `v=DMARC1; p=quarantine; rua=mailto:<owner>`.
- [ ] **Step 3: SES production request.**
  - Draft `docs/ses-production-request.md`: use case (sign-in codes + opt-in article notifications), double opt-in, one-click unsubscribe, the account-level suppression list for bounces and complaints, expected volume.
  - **OWNER** approves the text.
  - Run `aws sesv2 put-account-details --production-access-enabled --mail-type TRANSACTIONAL --website-url https://<domain> --use-case-description "…" --contact-language EN`.
  - Wait for AWS's answer. If refused: report to the owner, keep email off, and stop.
- [ ] **Step 4: Failing tests:**
  - `confirmation email contains the confirm link and no tracking pixels`.
  - `article email has List-Unsubscribe and one-click headers`.
  - `notify emails only confirmed email channels`.
  - `subscribe with email creates pending and sends exactly one confirmation`.
- [ ] **Step 5:** Implement. Set `EMAIL_ENABLED=true`, Cognito `fromEmail: no-reply@<domain>`, and the Amplify env `NEXT_PUBLIC_EMAIL_ENABLED=true`.
- [ ] **Step 5b: Admin subdomain.** The **OWNER** picks a subdomain name that does not say admin (the agent suggests a few). Attach it to the admin Amplify app. Before choosing, the agent checks: that two Amplify apps can each hold a subdomain of one domain, and that the managed certificate is a wildcard, so the name doesn't appear in public certificate logs. If either check fails, use an ACM wildcard certificate `*.<domain>` as the admin app's custom certificate. Redeploy `BlogStack` with the new `adminUrl`.
- [ ] **Step 6:** Update `SITE_URL`, CORS origins, Cognito callback URLs, Google OAuth origins and redirect (**OWNER**, Google Console), CSP, canonical, RSS, sitemap, `urls.md` and the canary URL. Deploy both stacks; push; `SUCCEED`.
- [ ] **Step 7: Live:**
  - Email-code sign-in works for an unverified address.
  - Subscribe by email → confirm → publish a test article → the email lands in the inbox with a working one-click unsubscribe.
  - mail-tester.com ≥ 9/10.
- [ ] **Step 8: Whole-module review** (final reviewer agent): every row of design §15 checked. Optional **OWNER** step: set `canonical_url` on the old dev.to posts.
