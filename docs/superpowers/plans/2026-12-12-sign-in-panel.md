# Sign-in Panel and Google-only Accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the AWS managed-login screens with a sign-in panel in the portfolio's own design. The panel offers Google only and goes straight to Google. A first sign-in gets a welcome step. The portfolio site moves to the owner's app client. (superseded — see Amendment)

**Architecture:**
- One `SignInPanel` (native `<dialog>`) is mounted in `Nav`. Any opener (nav, Like, "Sign in to comment", the account page, a 401) dispatches a window event with the return path.
- "Continue with Google" loads `oidc-client-ts` on click and redirects with `identity_provider=Google`.
- The `/account/` callback keeps the return path, so the welcome step can send the reader back.
- `BlogStack` drops its CDK site client. The portfolio authorizer trusts the owner's console client, read from context. (superseded — see Amendment)

**Tech Stack:** Next.js 16 static export, React, Tailwind, oidc-client-ts, Playwright + axe, Vitest; AWS CDK v2 (TypeScript), Cognito, API Gateway HTTP API, Amplify.

**Spec:** `docs/superpowers/specs/2026-12-12-sign-in-panel-design.md` (changes `docs/superpowers/specs/2026-12-08-blog-module-design.md` §4, §8.6, §12).

## Global Constraints
- **No AWS screen in a normal sign-in.** Every authorize request carries `identity_provider=Google`.
- No password field anywhere. No pop-up window.
- **R7-5:** `oidc-client-ts` (`signinRedirect`) is never in the initial JS of `/`, `/blog/` or an article. It loads only on "Continue with Google".
- Sign-in always returns to the page and spot it started from (`returnTo`, same-origin only, via the existing `safePath`).
- **Panel copy, verbatim:**
  - Label `JOIN THE CONVERSATION`, heading `SIGN IN`.
  - `Like articles, comment and reply.` / `No password: use your Google account.`
  - Button `Continue with Google`.
  - Footer: `We keep your name, photo and the profile details you add.` with a `Privacy →` link to `/privacy/`.
  - The chunk-failure message stays `Sign-in could not start. Try again.`
- **Google button (Google branding guidelines, dark theme):**
  - Fill `#131314`, 1px stroke `#8E918F`, text `#E3E3E3`.
  - The standard four-colour "G" (exact SVG in Task 1).
  - Font `Roboto, Arial, sans-serif`. No web font is added: it uses Roboto where the device has it.
- **Welcome step copy:**
  - `WELCOME, <FIRST NAME>`, uppercase; just `WELCOME` with no name.
  - `<name> · from your Google account`
  - `Tell readers a little about you (all optional):`
  - Buttons `Save and continue` and `Skip for now →`.
  - `Show my email on my profile` stays off by default.
- **Owner's app client:** `josue.cloud portfolio website`, `40begltdemtkg8p91lgtpncagh`, no secret. (superseded — see Amendment)
  - Context key `siteClientId`, default `40begltdemtkg8p91lgtpncagh`.
  - The admin client and admin site are unchanged.
- **Never commit** the admin site URL, admin app id, admin API URL or admin client id, nor any private email address.
- **No AWS write and no push without the owner's approval.** That covers Task 4.

## Review Focus
1. **Phone menu → SIGN IN.** The panel must open on top and the menu must close. Its Tab/Esc trap must not fight the dialog. When the panel closes, focus goes to the menu toggle, because the menu item is gone. Test owned by Task 1.
2. **Double click on "Continue with Google".** Exactly one authorize request. The button is disabled while starting. Test owned by Task 1.
3. **Back button from Google's page (bfcache restore).** The panel must not stay stuck on a disabled "Continue with Google". Reset on `pageshow` with `persisted`. Covered by code in Task 1 and checked in the Task 4 live run, since Playwright cannot drive bfcache reliably.
4. **`#comments` through the welcome step.** A first sign-in started from "Sign in to comment" returns to `<article>#comments` after Skip. Test owned by Task 2.
5. **First sign-in started on `/account/` itself.** The welcome step's Save or Skip shows the normal account view. It does not reload into a loop. Test owned by Task 2.

---

### Task 1: Sign-in panel and openers

**Files:**
- Modify: `web/src/lib/session-hint.ts` (add the event and `openSignIn`)
- Create: `web/src/components/blog/SignInPanel.tsx`
- Modify: `web/src/components/blog/SignInButton.tsx` (it now opens the panel)
- Modify: `web/src/components/Nav.tsx` (mount the panel; close the phone menu when the panel opens)
- Modify: `web/src/components/blog/LikeButton.tsx`, `web/src/components/blog/Comments.tsx` (`signIn()` → `openSignIn(...)`)
- Modify: `web/src/components/AccountPanel.tsx` (the signed-out "Sign in" becomes `<SignInButton returnTo="/account/">`)
- Modify: `web/src/lib/auth.ts` (`extraQueryParams: { identity_provider: 'Google' }` for both sites, with the comment updated)
- Modify: `web/src/app/globals.css` (no page scroll while the panel is open)
- Test: `web/src/lib/auth.test.ts`, `web/e2e/account-helpers.ts`, `web/e2e/blog-account.spec.ts`, `web/e2e/blog-likes.spec.ts`, `web/e2e/blog-comments.spec.ts`

**Interfaces:**
- Produces, in `session-hint.ts`, still dependency-free:
  - `export const SIGN_IN_EVENT = 'blog:signin'`
  - `export function openSignIn(returnTo?: string): void`. It dispatches `new CustomEvent(SIGN_IN_EVENT, { detail: returnTo ?? location.pathname + location.search + location.hash })`.
- Produces `SignInPanel` (default export, no props). It is mounted once, inside `Nav`.
- `SignInButton` keeps its props `{ className, returnTo, children }`. A click calls `openSignIn(returnTo)`.

**Behaviour:**
- **Opening.** On `SIGN_IN_EVENT` the panel keeps `detail` as `returnTo`, remembers `document.activeElement`, and calls `showModal()`. It is labelled by its `SIGN IN` heading.
- **Closing.** `Esc` (native `cancel`), the ✕ button (`aria-label="Close"`) and a click on the backdrop all close it.
- **Focus return.** On close, focus goes back to the remembered element when it is still connected. Otherwise it goes to the nav's `Open menu` button.
- **Nav.** Nav listens for `SIGN_IN_EVENT` and calls `setOpen(false)`.
- **Continue with Google.**
  - A click sets busy, so the button is disabled with `aria-busy`, then runs `import('@/lib/auth').then(m => m.signIn(returnTo))`.
  - On rejection it clears busy and shows the message in a `role="status"` inside the panel.
  - On `pageshow` with `e.persisted`, it clears busy and closes the panel.
- **Layout.**
  - At ≥ 768 px (`md`): a full-height panel at the right edge, `w-[min(28rem,100vw)]`, sliding in from the right.
  - Below `md`: a bottom sheet, full width, rounded top corners, rising from the bottom.
  - Under `prefers-reduced-motion: reduce` there is no slide; the global rule already zeroes durations.
  - `backdrop:bg-ink/80`, palette tokens, Anton (`font-display`) for `SIGN IN`, JetBrains Mono (`font-mono`) for the label.
- **Scroll.** In `globals.css`: `html:has(dialog[open]) { overflow: hidden; }`.
- **Google "G" (exact asset, `aria-hidden`, 18×18):**
  ```html
  <svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
  ```
- **401 paths.** LikeButton's 401 and Comments' `signedOut` call `openSignIn(...)` instead of redirecting. Their `Sign-in could not start` toasts are deleted, because the panel owns that message now.

- [ ] **Step 1: Update the e2e helper and write the failing tests**

  **In `account-helpers.ts`:**
  - `cognito()` records `seen.idp`, the `identity_provider` of every `/oauth2/authorize` request.
  - Add `export const panel = (page: Page) => page.getByRole('dialog', { name: 'SIGN IN' })`.
  - Add `export const google = (page: Page) => panel(page).getByRole('button', { name: 'Continue with Google' })`.

  **Existing tests that click a sign-in control** (nav, main `Sign in`, Like, `Sign in to comment`):
  - They now also click `google(page)`.
  - They assert `seen.idp` is all `'Google'`.
  - The two chunk-failure tests look for the `Sign-in could not start` status inside `panel(page)`.

  **New tests in `blog-account.spec.ts`:**
  - `test('the panel opens from the nav with the copy, Esc closes it and focus returns to SIGN IN')`
    - Expect the label, heading, both lines, the button and the Privacy link to be visible.
    - Expect `page.url()` to be unchanged while the panel is open.
    - Press `Escape`; the panel is hidden and `navSignIn(page)` is focused.
  - `test('Continue with Google goes to authorize with identity_provider=Google once, even on a double click')`
    - Call `google(page).dblclick()`.
    - Expect `seen.authorize` to be 1 and `seen.idp` to be `['Google']`.
    - Expect the article URL after the return.
  - `test('phone menu: SIGN IN closes the menu and opens the panel; closing it focuses Open menu')`
    - At 390×844, click `Open menu`, then the menu's `SIGN IN`.
    - Expect the `Menu` dialog to be gone and the panel visible.
    - Press `Escape`; expect `Open menu` to be focused.
  - `test('the panel has no serious/critical axe violations at 1440 and 390 px')`

  **New tests in the other specs:**
  - `blog-likes.spec.ts`: `test('signed-out like opens the panel, not a redirect')`. Expect the panel to be visible and `seen.authorize` to be 0 before `google` is clicked.
  - `blog-comments.spec.ts`: `test('Sign in to comment opens the panel and returns to #comments')`. Expect the final URL to end with `#comments`.
  - `auth.test.ts`: `it('authorize URL carries identity_provider=Google on the portfolio site')`. Call `signIn('/x')` with `location.assign` or `signinRedirect` stubbed. Assert that the URL's `identity_provider` is `Google` and that `redirect_uri` ends `/account/`.

  **R7-5 test** (`blog-account.spec.ts`): unchanged. It must still pass with the panel mounted in Nav.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd web && npx vitest run src/lib/auth.test.ts && npx playwright test e2e/blog-account.spec.ts e2e/blog-likes.spec.ts e2e/blog-comments.spec.ts --project=chromium`

  Expected: the new and updated tests FAIL, with no panel dialog and no `identity_provider` on the portfolio site.

- [ ] **Step 3: Implement the files listed above**

  Implement the panel, the openers, Nav, the `auth.ts` query parameter and the CSS, as described under Behaviour.

- [ ] **Step 4: Run them and confirm they pass, plus the gate**

  Run: `cd web && npx tsc --noEmit && npm run lint && npx vitest run && npx playwright test --project=chromium`

  Expected: all pass, including R7-5 and the existing a11y specs.

- [ ] **Step 5: Commit**

  ```bash
  git add web/src web/e2e
  git commit -m "feat(auth): sign-in panel in the portfolio's design; Google straight from the panel (identity_provider=Google)"
  ```

---

### Task 2: Welcome step on the first sign-in

**Files:**
- Modify: `web/src/lib/use-session.ts`. `stayHere` receives the return path:
  - `useSession(stayHere?: (to: string) => Promise<boolean>)`
  - `finishSignIn` calls `stayHere?.(to)`
- Modify: `web/src/components/AccountPanel.tsx`
  - `firstSignIn(to)` stores `to` in a module variable `returnTo`.
  - The old `Welcome!` paragraph is replaced by a `Welcome` component.
- Modify: `web/src/components/blog/ProfileForm.tsx`
  - New optional props `submitLabel?: string` (default `'Save profile'`) and `children?: ReactNode`, rendered after the submit button. Used for Skip.
- Test: `web/e2e/blog-account.spec.ts`

**Interfaces:**
- Consumes: `openSignIn` and `SignInButton` from Task 1; `Avatar` from `ProfileCard.tsx`; `ProfileForm`.
- `Welcome({ me, onDone }: { me: MyProfile; onDone: () => void })` is local to `AccountPanel.tsx`.

**Behaviour:**
- `Profile` shows `Welcome` while `me.created`. Otherwise it shows the existing account view.
- `Welcome` contains:
  - the heading `WELCOME, <FIRST NAME>` (`font-display`);
  - the line `Avatar` + `<name> · from your Google account`;
  - the line `Tell readers a little about you (all optional):`;
  - `ProfileForm`, with `submitLabel="Save and continue"` and a ghost button child `Skip for now →`.
- **`onDone`** runs after a successful save or a Skip:
  - With a `returnTo` that is not `/account/`, it calls `location.replace(returnTo)`.
  - Otherwise it switches to the normal account view in place.
- The name field stays in the form, pre-filled. This is my call: it reuses the existing form and lets the reader fix the name.

- [ ] **Step 1: Write the failing tests** (replace the current first-sign-in test)
  - `test('first sign-in from an article: welcome step, Save and continue returns to the article')`
    - Run with `me({ created: true })`: nav → `google`.
    - On `/account/`, expect the heading `WELCOME, ADA` and the text `Ada Lovelace · from your Google account`.
    - Expect `Show my email on my profile` to be unchecked.
    - Fill `Headline`, then click `Save and continue`.
    - Expect a `PUT /me` with `headline` and the URL to end with `ARTICLE`.
  - `test('first sign-in: Skip for now returns to #comments without saving')`. Start from `Sign in to comment`; expect no `PUT /me` and a URL ending `#comments`.
  - `test('first sign-in started on /account/: Skip shows the account view, no reload')`. Expect `Sign out` and `Delete my account` to be visible, and `GET /me` to be called once.
  - The existing `'a returning sign-in goes back to the page it started from'` test stays green.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd web && npx playwright test e2e/blog-account.spec.ts --project=chromium`

  Expected: the 3 new tests FAIL, with no `WELCOME, ADA`.

- [ ] **Step 3: Implement the changes described above**

- [ ] **Step 4: Run them and confirm they pass, plus the gate**

  Run: `cd web && npx tsc --noEmit && npm run lint && npx vitest run && npx playwright test --project=chromium && npx playwright test --project=reduced`

  Expected: all pass.

- [ ] **Step 5: Commit**

  ```bash
  git add web/src web/e2e
  git commit -m "feat(account): welcome step on the first sign-in, then back to the article"
  ```

---

### Task 3: DROPPED (12 Dec): the owner's client has a client secret (see the spec amendment). The portfolio keeps the CDK client `blog-site`. The original text stays below for the record.

**Files:**
- Modify: `infra/lib/blog-stack.ts`:
  - **Delete:**
    - the `emailSignIn` flag and the `email` parameter of `mkClient`, with its COGNITO and `explicitAuthFlows` lines;
    - the `SiteClient` and its branding;
    - the public `client` field;
    - the `UserPoolClientId` output.
  - **Add:**
    - `const siteClientId = ctx('siteClientId') ?? '40begltdemtkg8p91lgtpncagh'`;
    - `SiteAuth` uses `jwtAudience: [siteClientId]`.
  - **Comments:**
    - Where the site client was, say the portfolio client is the owner's console client. It is Google-only until Phase 9, set by API (spec 2026-12-12).
    - `mkClient` now only makes the admin client: keep it as is, or inline it. Builder's call.
- Modify: `infra/test/blog-stack.test.ts`.

**Interfaces:**
- Consumes: none.
- Produces: `BlogStack` no longer has `client`. Grep `infra/` for `.client` users; only `blog-stack.ts` uses it today.

- [ ] **Step 1: Rewrite the tests**

  **Delete:**
  - the `emailSignIn switch` describe block;
  - the `site client: code flow …` test.

  **Change:**
  - `'one ManagedLoginBranding per client'` → `resourceCountIs('AWS::Cognito::ManagedLoginBranding', 1)`.
  - In `'each authorizer accepts only its own client'`, `clients()` → length 1.

  **Add:**
  - `it('no CDK site client: one UserPoolClient (blog-admin), no blog-site')`
  - `it('the portfolio authorizer trusts the owner client 40begltdemtkg8p91lgtpncagh by default, or -c siteClientId')`
    - Build the stack with routes as in the existing authorizer test.
    - Find the authorizer named `SiteAuth`; its `JwtConfiguration.Audience` equals `['40begltdemtkg8p91lgtpncagh']`.
    - With context `siteClientId: 'abc123'`, it equals `['abc123']`.
    - The admin authorizer's audience still references the admin client (a `Ref`, not a string).

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd infra && npx vitest run test/blog-stack.test.ts`

  Expected: the new tests and the changed counts FAIL.

- [ ] **Step 3: Implement the stack changes described above**

- [ ] **Step 4: Run them and confirm they pass, plus a synth**

  Run: `cd infra && npx tsc --noEmit && npx vitest run && npx cdk synth BlogStack -c siteUrl=https://main.d2edrxdeaouf1j.amplifyapp.com -c adminUrl=https://admin.example.net -q`

  Expected: all pass, and the synth succeeds. Use a placeholder adminUrl for a local synth only. The real one is never written down.

- [ ] **Step 5: Commit**

  ```bash
  git add infra
  git commit -m "feat(infra): portfolio API trusts the owner's app client (siteClientId); drop the CDK site client and the emailSignIn flag"
  ```

---

### Task 4: Go live (controller; owner-approved). As amended: Step 1 only sets the owner's client to Google only. Steps 2–4 are not needed (no BlogStack, Amplify or urls change). Then Steps 5–7.

Everything below writes to AWS or pushes. Do it only after the owner has approved this batch. Use the AWS MCP `run_script`, profile and region from the ledger.

- [ ] **Step 1: Update the owner's client by describe → merge → update**

  `UpdateUserPoolClient` resets any field it is not given, so:
  1. `DescribeUserPoolClient` for `40begltdemtkg8p91lgtpncagh` and save the JSON to the workspace (`owner-client-before.json`).
  2. Send every field back, except the ones that are read-only or computed.
  3. Change only:
     - `CallbackURLs`: add `https://main.d2edrxdeaouf1j.amplifyapp.com/account/` and `http://localhost:3000/account/`. Keep the existing ones.
     - `LogoutURLs`: add `https://main.d2edrxdeaouf1j.amplifyapp.com/` and `http://localhost:3000/`.
     - `SupportedIdentityProviders`: `['Google']`.
     - `AllowedOAuthFlows`: `['code']`, with `AllowedOAuthFlowsUserPoolClient: true`.
     - `AllowedOAuthScopes`: must include `openid`, `email` and `profile`.
  4. Describe again and diff against the saved JSON. Only those fields may differ.

  Expected: the diff shows only the listed fields.

- [ ] **Step 2: Branding check**

  Run `DescribeManagedLoginBrandingByClient` for the owner's client.
  - If it has none, create one with `CreateManagedLoginBranding` and `UseCognitoProvidedValues: true`. Managed login v2 shows an error page to a client without a style, for example on an error redirect.
  - Record the result in the ledger.

- [ ] **Step 3: Deploy BlogStack**

  Run `cdk diff BlogStack` with the usual context.
  - Expected: SiteClient and SiteClientBranding are removed, the SiteAuth authorizer's `Audience` is updated, and the `UserPoolClientId` output is removed. Nothing else changes, and nothing is replaced.
  - Then run `cdk deploy BlogStack --exclusively`.

- [ ] **Step 4: Update Amplify and the URLs file**

  1. Run `amplify get-app` for `d2edrxdeaouf1j` and merge `NEXT_PUBLIC_COGNITO_CLIENT_ID=40begltdemtkg8p91lgtpncagh` into the full map. `update-app` replaces the whole map.
  2. Run `update-app`, then get-app again to verify.
  3. In `docs/submission/urls.md`:
     - The `COGNITO_CLIENT_ID` line becomes `40begltdemtkg8p91lgtpncagh  (owner's console client "josue.cloud portfolio website", no secret, PKCE; Google only until Phase 9)`.
     - The `Email sign-in` line becomes `Email sign-in: Phase 9, in the sign-in panel (spec 2026-12-12); the owner's client gets COGNITO back then`.
  4. Commit as `docs(urls): portfolio uses the owner's app client`.

- [ ] **Step 5: Push (owner-approved) and wait for both Amplify builds**

  This pushes `0d0aff3` through HEAD. Expected: the portfolio and drum-studio builds both SUCCEED.

- [ ] **Step 6: Live checks by the controller**

  On a live article (signed out):
  - `[ SIGN IN ]` opens the panel.
  - "Continue with Google" lands on `accounts.google.com`, with no `amazoncognito.com/login` page in between.
  - Browser Back shows the article with a usable panel or a closed one (Review Focus 3).
  - No console errors.
  - `/account/` signed out shows the Sign in control that opens the panel.
  - The anonymous API checks from the Phase 7 ledger still answer as before.

- [ ] **Step 7: Owner list (one click-by-click list) and ledger**

  The owner list:
  1. Google sign-in from an article, with an account that has never signed in before. Expect the welcome step, then the article.
  2. Like, comment, reply-to-reply, profile card, author alert and admin delete: the Phase 7 live smoke.
  3. Confirm the SNS `blog-author-alerts` subscription email.

  After the owner reports back, write the ledger entries: the client switch, the deploy, the push and the live results. Phase 7 closes when the smoke passes.
