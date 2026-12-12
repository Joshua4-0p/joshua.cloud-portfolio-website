# Sign-in panel and Google-only accounts — Design (short)

Date: 12 Dec 2026 · Owner: Tiaya Fotseu Josue · Status: **approved by owner, 12 Dec 2026; amended 12 Dec (client, below)**
Changes: `2026-12-08-blog-module-design.md` §4 (Auth: "managed login"), §8.6, §12 (Phase 7). Everything else stands.

## Why
After the Phase 7 deploy, the owner tested sign-in and found two problems:
- Sign-in went through AWS's default managed-login pages, which look nothing like the portfolio.
- "Create an account" asked for a username and a password, but the plan promised passwordless.

The owner's rule: no AWS-looking screen, no password, and every step in the portfolio's own design.

## Decisions (owner, 12 Dec 2026)
1. **Google only for now.** Email sign-up and sign-in (a code sent by email, no password) come in Phase 9, once the domain exists and SES production access is granted. Until then nothing on the site offers email sign-in.
2. **A panel, not a page.** Sign-in is a panel that opens over the page the reader is on. That keeps them on the article they were about to like.
3. **Use the owner's app client** `josue.cloud portfolio website` (`40begltdemtkg8p91lgtpncagh`, no secret) for the portfolio site. The Phase 5 reason for avoiding it (a client secret) no longer applies. (superseded — see Amendment)

## Amendment (12 Dec 2026, during the build): the app client
The owner's client `40begltdemtkg8p91lgtpncagh` turned out to have a client secret. Cognito keeps it in Secrets Manager, so `DescribeUserPoolClient` shows `ClientSecretArn` instead of `ClientSecret`, which is why it looked secret-free. Cognito does not allow deleting a client's last secret. A static site cannot keep a secret, so the portfolio **keeps the CDK client `blog-site`**. Its live settings already match what decision 3 wanted: Google only, no secret, PKCE, callbacks on `/account/`.

So the "App client switch" bullet below is not done. Instead, the owner's client was set to **Google only**, because it was the one client in the pool that still offered a password sign-up. Phase 9 turns email sign-in on for `blog-site` (`-c emailSignIn=true`).

## Approaches considered
- **A. Our own panel, and the Google button goes straight to Google (chosen).** The button sends readers to Cognito's authorize URL with `identity_provider=Google`. Cognito redirects at once to Google's account picker, so the AWS page is never shown. Every screen of ours is in the portfolio's design.
- **B. Restyle AWS managed login.** Rejected:
  - only colours, logo and background can change, while fonts and layout stay AWS's;
  - the sign-up form keeps asking for a username and a password while the pool allows the PASSWORD factor.
- **C. Sign-in in a pop-up window.** Rejected: phone browsers and the LinkedIn and WhatsApp in-app browsers often block pop-ups, and many readers arrive through those.

## What the reader sees

**Sign-in panel.** It opens from the nav `[ SIGN IN ]`, from Like when signed out, and from "Sign in to comment". On desktop it is a panel at the right edge; on a phone it is a sheet that rises from the bottom.

```
┌──────────────────────────────────────────┐
│ JOIN THE CONVERSATION                 ✕  │   mono label (copper-hi), close button
│                                          │
│ SIGN IN                                  │   Anton, bone
│                                          │
│ Like articles, comment and reply.        │   Inter Tight, bone/80
│ No password: use your Google account.    │
│                                          │
│ ┌──────────────────────────────────────┐ │
│ │ [G]  Continue with Google            │ │   Google's dark button: #131314, full-colour G
│ └──────────────────────────────────────┘ │
│                                          │
│ We keep your name, photo and the         │   small, ash; Privacy is a copper link
│ profile details you add. Privacy →       │
└──────────────────────────────────────────┘
```

**First sign-in = create account.** A brand-new account comes back to `/account/` and sees the welcome step. Everyone else returns straight to the article they started from.

```
WELCOME, ADA                                    Anton
[photo]  Ada Lovelace · from your Google account
Tell readers a little about you (all optional):
  Headline ......................  e.g. Cloud Architect | DevOps Engineer
  Profession ....................
  Current position ..............
  Country ........  City ........
  [ ] Show my email on my profile          (off by default)
( Save and continue )   Skip for now →      both return to the article
```

The existing `/account/` page keeps the same form for later edits, plus Sign out and Delete account.

## How it works
- **Panel.** A native `<dialog>` with focus kept inside, `Esc` and ✕ to close, and focus returned to the control that opened it. It slides in, but appears instantly under reduced motion. Like the rest of the site, it uses the palette tokens, Anton, Inter Tight and JetBrains Mono.
  - The panel itself is tiny. `oidc-client-ts` loads only when "Continue with Google" is clicked (R7-5).
- **Google button.** Clicking it calls `signIn(returnTo)` with `extraQueryParams: { identity_provider: 'Google' }` for the portfolio site, exactly as the admin site already does.
  - The button follows Google's sign-in branding guidelines: the dark theme `#131314`, the standard full-colour "G", and the label "Continue with Google". It sits naturally on the ink background. **[call]**
- **Return.** The existing callback on `/account/` exchanges the code and calls `GET /me`.
  - `created: true` → the welcome step, with `returnTo` kept for "Save and continue" and "Skip".
  - Otherwise → straight back to `returnTo`.
  - The R7-3 retry on "Already found an entry" stays.
- **App client switch.** These changes are made by API, because the client is console-managed like the pool: (superseded — see Amendment)
  - On the owner's client, add callback URLs `<site>/account/` and `http://localhost:3000/account/`, and logout URLs `<site>/` and `http://localhost:3000/`.
  - Set its identity providers to **Google only** until Phase 9, so nobody can reach a password sign-up through AWS's page with this client. Its auth flows stay as they are.
  - In `BlogStack`, the portfolio API's JWT authorizer audience becomes this client, read from context `siteClientId` with the default `40begltdemtkg8p91lgtpncagh`.
  - The CDK `SiteClient` and its branding are removed. The admin client and the admin site are unchanged.
  - Amplify env `NEXT_PUBLIC_COGNITO_CLIENT_ID` is set to the new client, and `urls.md` is updated.
  - Anyone signed in today has to sign in once more.
- **Phase 9 (not now).** The same panel gets an email section:
  - **Create account:** name, email and the optional fields, then a 6-digit code (`SignUp` with no password, `ConfirmSignUp`, then `InitiateAuth USER_AUTH` with the confirmation session).
  - **Sign in:** email, then a 6-digit code (`InitiateAuth USER_AUTH`, `EMAIL_OTP`).
  - The client then supports COGNITO again. CSP `connect-src` gains `https://cognito-idp.us-east-1.amazonaws.com`.

## Anti-goals
- Any AWS-branded screen in a normal sign-in.
- A password field anywhere.
- A pop-up window.
- Losing the reader's place: sign-in always returns to the page and spot they left.
- Growing the article's first download.

## Tests
- **e2e:**
  - The panel opens from the nav, from Like and from "Sign in to comment".
  - `Esc` closes it and focus returns.
  - axe passes at 1440 and 390 px.
  - "Continue with Google" navigates to `…/oauth2/authorize` with `identity_provider=Google`, and the state carries the return path.
  - A first sign-in shows the welcome step; Skip and Save both return to the article.
  - A returning user goes straight back to the article.
  - No `oidc-client-ts` in the initial JS.
- **Stack test:** the portfolio authorizer audience is `siteClientId`; there is no CDK site client. (superseded — see Amendment)
- **Live:**
  - A Google sign-in from an article goes through Google only and comes back to the article.
  - A new Google account sees the welcome step.
  - Like and comment work with the new client's tokens. (superseded — see Amendment)

## Left to the builder
Panel width and animation timing, copy within the facts above, component split (`SignInPanel` plus an opener used by Nav, LikeButton and Comments), welcome-step layout details.
