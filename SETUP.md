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
   - `https://www.googleapis.com/auth/calendar.app.created` (sensitive; only for reading reminders)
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

While the app is in **Testing**, only the test users you add (up to 100) can sign in, and Google
shows them a warning screen. To open lib to anyone:

- **Drive only** (`drive.file`) is a non-sensitive scope: publishing needs only brand verification
  (name, logo, homepage, privacy policy), usually a few days.
- **Calendar** (`calendar.app.created`) is *sensitive*: Google asks for a short video showing how the
  permission is used and a written justification. Free, usually a few weeks. Until then you can still
  use lib with Drive; only the reminders switch shows Google's "unverified app" warning.
- No *restricted* scopes are used, so no security assessment is needed.

If lib is only ever for you, you can leave it in Testing and add yourself as a test user. Nothing is
limited except who else may sign in.

## How sign-in works without a server

lib uses Google Identity Services' token model in the browser. Google gives an access token that
lasts about an hour; there is no refresh token (that would need a server). When it runs out, sync
pauses and lib asks Google again on your next tap. Your books and your place in them are always saved
on the device first, so nothing waits on Google.

## Reading reminders when lib is closed

A static site can't send push notifications on its own. lib turns a reading reminder into an event
with a pop-up alert on a Google calendar called "Library", and the Google Calendar app on your phone
delivers it. While lib is open (or installed and running), it also shows its own notification.
