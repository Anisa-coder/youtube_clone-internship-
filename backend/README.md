# Backend Google sign-in

Uses Express, Passport, googleapis, mongoose, express-session, connect-mongo, cors and dotenv. Mongoose connects to MongoDB and stores users through a User schema. Google identity is keyed by its stable subject ID; Google access/refresh tokens are not stored or sent to the frontend.

## Structure

- `index.js`: single entry point, Express middleware, Passport initialization, routes and server startup.
- `routes/auth.js`: Google login/callback, current user and logout routes.
- `config/passport.js`: Google client setup and Passport session serialization.
- `config/env.js`: environment configuration and validation.
- `database/connection.js`: Mongoose connection and session store.
- `model/user.js`: Mongoose User schema with Google ID, profile details, and the cross-device theme preference.
- `model/login-record.js`: append-only login-attempt and OTP outcome history with public-IP, location, and normalized client details.
- `model/otp-challenge.js`, `model/trusted-device.js`, `model/auth-session.js`: short-lived email verification challenges, hashed trusted-browser credentials, and revocable authenticated sessions.
- `config/subscriptions.js`: Bronze, Silver, and Gold prices and monthly download quotas.
- `app.js` and `routes/api.js`: video platform HTTP API, uploads, and media playback.
- `model/channel.js`, `model/video.js`, `model/reaction.js`, `model/comment.js`, `model/watch-later.js`: platform data.

Passport stores only the user ID plus a theme snapshot and login-record reference in the Mongo-backed session, and reloads the user through the model. Sessions from the earlier implementation require signing in again.

At successful login, accounts without a manual theme preference receive `light` from 05:00 through 11:59 IST and `dark` at every other time. `PATCH /auth/theme` saves an explicit `light` or `dark` preference to the user profile and current session. Other devices observe the database change on their next `GET /auth/me` session refresh.

Every verified Google identity creates a login-attempt record containing the public IP address, browser and version, operating system and version, device class/model when the user agent supplies it, timestamp, and IPinfo-derived approximate city/state/country/coordinates when the configured plan provides those fields. A new browser must complete a six-digit email OTP before Passport creates an authenticated session. OTP values are HMAC-protected, expire after `OTP_TTL_MINUTES`, are single-use, and lock after three failures. Users can trust the browser for `TRUSTED_DEVICE_DAYS`; only a random token hash is stored in MongoDB. The `/profile/security` frontend uses `/auth/security` and its revoke endpoints to display login history, remove trusted devices, and terminate sessions.

Login OTP delivery requires `RESEND_API_KEY` and `EMAIL_FROM`. Use a separate random `OTP_SECRET` in production. IPinfo Lite supplies country-level data; city, region, coordinates, and timezone require an IPinfo tier that exposes detailed geolocation.

## Setup

1. Copy `.env.example` to `.env` and fill in your values. Generate SESSION_SECRET with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`.
2. Start MongoDB locally or set MONGODB_URI to your Atlas connection string.
3. In Google Cloud configure the OAuth consent screen and create an OAuth client of type **Web application**. Add `http://localhost:5000/auth/google/callback` as an authorized redirect URI, exactly matching GOOGLE_REDIRECT_URI. Add your account as a test user if your consent configuration requires it.
4. Run `npm run dev` (or `npm start`). The backend connects to MongoDB and creates the unique user index before listening.

Google setup reference: https://developers.google.com/identity/protocols/oauth2/web-server

## Frontend usage

Start login with a full browser navigation:

```js
window.location.assign('http://localhost:5000/auth/google');
```

After sign-in the server redirects to FRONTEND_URL. Read the signed-in user:

```js
const response = await fetch('http://localhost:5000/auth/me', {
  credentials: 'include',
});
const result = await response.json(); // { user: { id, email, name, picture } }, or 401
```

Log out from your frontend:

```js
await fetch('http://localhost:5000/auth/logout', {
  method: 'POST',
  credentials: 'include',
});
```

Logout requires the browser Origin to match the configured frontend or backend origin. Sessions last seven days and use HTTP-only cookies. OAuth attempts expire after ten minutes; invalid or denied callbacks return JSON errors and the user can restart at `/auth/google`. Starting another attempt in the same session replaces the previous pending attempt.

For production use HTTPS URLs, NODE_ENV=production and a strong secret. The app trusts one reverse proxy hop; adjust this setting to match your hosting network. Default SameSite=lax supports deployments on the same site. For frontend/backend on different sites set SESSION_SAME_SITE=none with HTTPS; browsers that block third-party cookies may still require a same-site deployment.

## Video platform API

Signed-in accounts can create one channel. Videos and comments are public to read. Creating channels, uploading, reacting, commenting, and using watch later require the Google session cookie. All write requests must send an `Origin` header matching `FRONTEND_URL` or the backend origin from `GOOGLE_REDIRECT_URI`. Browser requests must use `credentials: 'include'`.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/channels` | Create channel from JSON `{ "name", "handle", "description" }` |
| GET | `/api/channels/me` | Current user's channel |
| GET | `/api/channels/:channelId` | Public channel |
| POST | `/api/videos` | Upload multipart fields `video`, `thumbnail`, `name`, `description` |
| GET | `/api/videos?page=1&limit=20&channelId=...&q=...` | Public newest videos with optional title/description search |
| GET | `/api/videos/:videoId` | Video details, counts, and current user's reaction/saved state |
| POST | `/api/videos/:videoId/playback` | Create a protected, plan-limited HLS playback session |
| POST | `/api/videos/:videoId/playback/heartbeat` | Save the signed-in user's resume position and completion state |
| GET | `/api/videos/:videoId/previews/:frame.jpg` | Timeline preview frame, with thumbnail fallback for older media |
| GET | `/api/videos/:videoId/thumbnail` | Thumbnail |
| PUT / DELETE | `/api/videos/:videoId/reaction` | Set `{ "type": "like" }` or `{ "type": "dislike" }`, or remove |
| GET / POST | `/api/videos/:videoId/comments` | List or add `{ "text": "..." }` |
| GET | `/api/subscriptions/plans` | Public plan prices, quotas, and demo-checkout availability |
| GET | `/api/me/subscription` | Effective plan, features, usage, renewal state, and recent billing |
| POST | `/api/me/subscription/checkout` | Create a Razorpay subscription or development mock checkout |
| POST | `/api/me/subscription/checkout/confirm` | Verify a Razorpay checkout signature and payment |
| POST | `/api/me/subscription/cancel` | Cancel automatic renewal at the current period end |
| GET | `/api/me/billing` | Paginated invoice and payment history |
| POST | `/api/videos/:videoId/downloads` | Reserve quota and create an authenticated download link |
| GET | `/api/me/downloads` | Current user's paginated download history and quota |
| GET | `/api/me/downloads/:downloadId/file` | Download the authorized original file |
| GET | `/api/admin/download-logs` | Administrator-only download audit log with status and search filters |
| GET | `/api/admin/subscription-logs` | Administrator-only payment, invoice, renewal, and subscription audit log |
| PATCH | `/auth/picture` | Upload the signed-in user's JPEG, PNG, or WebP profile picture (maximum 5 MB) |
| GET / POST | `/api/comments/:commentId/replies` | List or add replies with `{ "text": "..." }` |
| PATCH / DELETE | `/api/comments/:commentId` | Edit `{ "text": "...", "version": 0 }` or delete `{ "version": 0 }` your own comment within 15 minutes |
| PUT / DELETE | `/api/comments/:commentId/reaction` | Like, dislike, or remove your reaction to a comment |
| POST | `/api/comments/:commentId/reports` | Report another user's comment with `{ "reason": "spam" }`, `harassment`, or `offensive_content` |
| GET | `/api/admin/reports?status=pending` | Review pending reports; also accepts `dismissed`, `hidden`, or `all` |
| PATCH | `/api/admin/reports/:reportId` | Administrator decision `{ "action": "dismiss" }` or `{ "action": "hide" }` |
| GET | `/api/admin/comments/:commentId/history` | Administrator-only complete revisions, reports, and moderation actions |
| POST | `/api/admin/comments/:commentId/restore` | Restore a hidden comment |
| GET | `/api/users?query=...` | Find usernames for `@username` mentions |
| GET | `/api/me/watch-later` | Your saved videos |
| PUT / DELETE | `/api/me/watch-later/:videoId` | Save or remove a video |

List responses use `{ items, page, limit, total }`; the default page size is 20 and maximum is 100. IDs are MongoDB ObjectIds. Duplicate channel or handle creation returns 409. Missing resources return 404, unauthenticated writes return 401, and rejected Origins return 403.

Comments accept `sort=newest|oldest|most_liked|most_relevant`; the default is newest. Most relevant ranks likes minus dislikes plus twice the number of replies, with newer comments breaking ties. Replies appear under their original comment in oldest order. Deleted and moderator-hidden comments remain as placeholders so replies stay visible. Dislikes only affect reaction counts and sort order; they never remove a comment. A user can report each comment once, and a repeated report returns the original report. Add verified Google account email addresses to `config/admins.js` to enable moderation access. The frontend exposes a `/moderation` page to those users. Reports and comment revisions are retained. If two edit or delete requests race, the stale `version` gets HTTP 409; refresh before retrying. Unicode comments are stored unchanged and displayed with automatic text direction. On-demand comment translation and translation reports are available when Google Cloud Translation is configured.

`GET /auth/me` returns the signed-in user's username and `isAdmin`; `PATCH /auth/username` accepts `{ "username": "name_here" }` to change it. Usernames are unique and use 3–30 lowercase letters, numbers, or underscores. Mentioning `@username` in a comment stores a reference to that user when the username exists; unknown handles remain plain text. Existing users receive a generated username when the server starts.

Example after browser sign-in:

```js
await fetch('http://localhost:5000/api/channels', {
  method: 'POST', credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'My channel', handle: '@my_channel', description: 'Videos I make' }),
});

const form = new FormData();
form.set('video', videoFile);
form.set('thumbnail', thumbnailFile);
form.set('name', 'My first video');
form.set('description', 'An introduction');
await fetch('http://localhost:5000/api/videos', {
  method: 'POST', credentials: 'include', body: form,
});
```

Uploads default to `UPLOAD_DIR=uploads` and are kept outside version control. Video files must be MP4 or WebM up to `MAX_VIDEO_MB=500`; thumbnails must be JPEG, PNG, or WebP up to `MAX_THUMBNAIL_MB=5`. The server checks content signatures and declared MIME types. Platform FFmpeg and ffprobe binaries are bundled automatically; `FFMPEG_PATH` and `FFPROBE_PATH` are optional deployment overrides. The durable media worker generates protected HLS and plan-limited MP4 renditions. Keep `UPLOAD_DIR` on a persistent disk and back it up alongside MongoDB. The API is designed for one server sharing that disk.

## Subscriptions and downloads

Free users receive 30 minutes of viewing, three two-minute premium previews, 480p playback, and one public-video download per day. Bronze, Silver, and Gold receive unlimited watch time and premium access, quality limits of 720p, 1080p, and 4K, and 10, 30, and 100 downloads per calendar month. Quota boundaries use `Asia/Kolkata`. Expired plans automatically use Free benefits without deleting user data or history.

Signed-in playback progress is saved in MongoDB and resumes across devices. `WATCH_COMPLETION_PERCENT` controls when a video is marked complete (default `90`, accepted range `50`–`100`). Newly processed videos generate ten-second timeline preview frames; older videos use their thumbnail until reprocessed.

Razorpay Subscriptions provides automatic renewal. Upgrades collect the prorated difference and apply immediately; downgrades start at the next paid period; cancellations retain access through the paid-through date. Signed webhooks and checkout confirmation are idempotent, and billing history is never overwritten. Resend confirmation email is queued after each paid purchase or renewal. Development can use `MOCK_CHECKOUT_ENABLED=true`; production requires all Razorpay plan IDs, keys, and webhook secret. Configure the Resend sender, seller identity, tax ID, invoice prefix, and support email through the variables documented in `.env.example`.

Every authorized, completed, failed, or blocked download attempt creates an audit record containing the user ID, video ID, timestamp, IP address, device class, browser, and subscription-plan snapshot. Administrators can review these records at `/moderation/download-logs`.

## Comment protection and translation setup

The backend uses native fetch and adds no npm packages for these integrations. Only the public reCAPTCHA site key is sent to the browser. No billing account or paid API is needed; self-hosted translation uses your own machine resources.

1. Register reCAPTCHA v3 keys for your frontend hostname in a Google Cloud project with billing disabled. Set RECAPTCHA_SITE_KEY, RECAPTCHA_SECRET_KEY, and RECAPTCHA_HOSTNAMES in the backend .env. The free Essentials tier allows 10,000 assessments per month; after that, verification fails until the quota resets. See https://developers.google.com/recaptcha/docs/v3 and https://docs.cloud.google.com/recaptcha/docs/billing-information.
2. Start self-hosted LibreTranslate with: docker compose -f compose.translation.yml up -d. The first run downloads the configured language models and may take time. The starter configuration loads English, Hindi, Bengali, Spanish, French, German, Portuguese, Arabic, Chinese, and Japanese. Other profile languages remain selectable, but translation into them is unavailable until supported models are added. Keep LIBRETRANSLATE_URL=http://127.0.0.1:5001 when the backend runs on the same host. No translation key or card is needed. If translation is offline, the original comment remains visible and a failure is logged. See https://docs.libretranslate.com/guides/installation/ and https://docs.libretranslate.com/guides/api_usage/.
3. Links are restricted to exact hosts in allowedLinkHosts in config/moderation.js. The initial list is empty, so all links are blocked until you explicitly approve hosts. Unsafe schemes, local addresses, blocked domains, and more than three links remain rejected. An approved host is not a guarantee that every page on it is safe.
4. Set `IPINFO_TOKEN` to an IPinfo Lite token for country detection. Production Railway location lookups use the client IP supplied by its public HTTP edge in `X-Real-IP`. Other deployments use Express's resolved IP. Set `TRUSTED_PROXIES` to the number of reverse proxies you control when resolving forwarded addresses with Express. Private or invalid addresses are skipped. `IP_HASH_SECRET` should be a separate random secret, with `SESSION_SECRET` used as the fallback. See [IPinfo Lite](https://ipinfo.io/developers/lite-api) and [Railway request headers](https://docs.railway.com/networking/public-networking/specs-and-limits).
5. Add verified administrator emails to config/admins.js. The list defaults to empty. Users must sign in again after changing their verified Google email.

Edit config/moderation.js for the initial English blocked terms, blocked domains, allowed link hosts, country/language suggestions, and thresholds. The app stores a user's detected country and a hash of the IP address, not the raw IP. Users can override the language in the comment panel. Translation is requested on demand and cached by comment version and target language. A failed translation shows the original text and creates an admin log entry. The /moderation portal shows content reports, translation reports, and paginated activity events.

The backend initializes new MongoDB indexes on startup. Existing reports stay intact; reports created before this feature show an unavailable text/version snapshot. Audit recovery scans unfinished operations at startup and every minute. Back up MongoDB, including the operations, audit, translation, and report collections, alongside the existing comment data. The project continues to support a standalone MongoDB instance without transactions.
