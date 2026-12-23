# Setting up lib

lib is hosted on GitHub Pages only. Google is used for sign-in and for Drive storage. There is no
server, no Vercel and no database.

## 1. Publish on GitHub Pages

1. Push this repository to GitHub as `lib` (public).
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` builds, tests and publishes to `https://<your-user>.github.io/lib/`
   ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)). The repository name becomes the
   path automatically.

## 2. Google Cloud (one time, free)

1. Go to https://console.cloud.google.com/ and create a project, e.g. "lib".
2. **APIs & Services → Library**: enable **Google Drive API**. Enable **Google Calendar API** too if
   you want reading reminders to reach your phone.
3. **Google Auth Platform → Branding** (OAuth consent screen): app name *lib*, your support email,
   the app's address `https://<your-user>.github.io/lib/`, privacy policy
   `https://<your-user>.github.io/lib/privacy.html`. Audience: **External**.
4. **Data access → Add scopes**:
   - `openid`, `email`, `profile`
   - `https://www.googleapis.com/auth/drive.file` (non-sensitive)
   - `https://www.googleapis.com/auth/calendar.app.created` (non-sensitive; only for reading
     reminders — it reaches only calendars lib itself made, never the rest of yours)
5. **Clients → Create client → Web application**:
   - Authorised JavaScript origins: `https://<your-user>.github.io` and, for development,
     `http://localhost:5173`.
   - No redirect URIs are needed (lib uses Google's pop-up token flow).
   - Copy the **Client ID**. It is public by design; there is no client secret to keep.
6. In the GitHub repository: **Settings → Secrets and variables → Actions → Variables → New
   repository variable**: `VITE_GOOGLE_CLIENT_ID` = the client ID. Re-run the deploy workflow.
   (Or leave it out and paste the client ID in lib under Office → Google; it is then stored on that
   device only.)

For local development, put it in `.env.local`:

```bash
cp .env.example .env.local   # then fill in VITE_GOOGLE_CLIENT_ID
```

## 3. Lima's Gemini key

Lima runs on your own key, so you get your own free allowance and nothing goes through anyone else's
server. Get one free at https://aistudio.google.com/apikey and paste it into lib under
**Office → Lima**. It is kept on that device and sent only to Google.

## 4. Going public: Google verification

A project starts in **Testing**, where only the test users you add (up to 100) can sign in. Moving
it to **In production** on the Audience page opens it to anyone. Either way:

- Both scopes lib asks for are **non-sensitive**: `drive.file` reaches only the files lib itself
  made, and `calendar.app.created` only the calendars it made. Google's own Data access page lists
  them under *non-sensitive scopes*. So there is no video to record and no written justification.
- That also means the "unverified app" screen does not appear. Google shows it when a request
  includes sensitive or restricted scopes that have not been approved, which lib's never are.
- Brand verification (name, logo, homepage, privacy policy) is still asked for before your branding
  is *shown* on the consent screen, and the Branding page says so until it is done. Sign-in works
  while it is outstanding; the consent screen simply shows the client ID in place of the name.
- No *restricted* scopes are used, so no security assessment is needed.

If lib is only ever for you, leaving it in Testing with yourself as a test user is enough. Nothing
is limited except who else may sign in.

One step is easy to miss and does not show on any of these pages: **APIs & Services → Library →
Google Drive API → Enable**. Without it sign-in succeeds and every Drive call comes back 403, so
lib looks connected and saves nothing.

## How sign-in works without a server

lib uses Google Identity Services' token model in the browser. Google gives an access token that
lasts about an hour; there is no refresh token (that would need a server). When it runs out, sync
pauses and lib asks Google again on your next tap. Your books and your place in them are always saved
on the device first, so nothing waits on Google.

## Reading reminders when lib is closed

A static site can't send push notifications on its own. lib turns a reading reminder into an event
with a pop-up alert on a Google calendar called "Library", and the Google Calendar app on your phone
delivers it. While lib is open (or installed and running), it also shows its own notification.
