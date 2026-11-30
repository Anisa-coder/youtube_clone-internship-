# Implementation checklist

## Completed

- [x] Comment avatars use uploaded profile images, then Google images, then initials on missing or broken images.
- [x] Comment and reply responses include the resolved avatar and the existing country when the user allows it.
- [x] Profile privacy control hides country from comments; login IP, city, state, and coordinates are never exposed there.
- [x] Download history includes and displays the plan stored at download time.
- [x] Bronze, Silver, and Gold support monthly, quarterly, and yearly terms at exact 1×, 3×, and 12× prices.
- [x] Billing interval is stored on subscriptions, pending changes, billing records, invoices, and email receipts; older data defaults to monthly.
- [x] Monthly download allowances remain 10, 30, and 100 for every paid billing interval.
- [x] Each tier/interval can use a separate Razorpay plan ID, while the old monthly environment variables remain compatible.
- [x] Same-term tier upgrades apply after verified payment with remaining-term proration; downgrades and interval changes are scheduled for term expiry.
- [x] Calendar-month term calculations handle month-end dates.
- [x] Checkout preview shows payable amount, term, effective date, renewal/term-end date, and pending change.
- [x] Creator and Admin release scheduling supports paid and public timestamps, including a default 24-hour paid window.
- [x] Playback, playlists, segments, subtitles, previews, and downloads re-check current early-access/premium-course entitlement.
- [x] Creators can create ordered draft/published premium courses from their own ready videos and upload premium-course thumbnails.
- [x] Admin can publish/unpublish premium courses; public premium-course pages include lesson completion and next-lesson navigation.
- [x] Course-only direct video links require an active paid subscription.
- [x] Admin can upload, activate, and disable pre-roll videos with a server-verified maximum duration of 30 seconds.
- [x] Free and signed-out viewers receive one server-gated ad per playback session, can skip after five seconds, and fail open if the ad cannot load.
- [x] Paid viewers are ad-free, and ad time is separate from content progress, quotas, subtitles, and autoplay.
- [x] Media segments use a bounded 4:1 paid-to-Free weighted queue with Free-request fairness, cancellation cleanup, and queue wait metrics.
- [x] Existing meeting file sharing is transient, authenticated, rate-limited, filename-sanitized, and limited to 512 KB.
- [x] Separate application-level E2EE remains excluded as requested.

## External configuration still needed

- [ ] Set Razorpay credentials and the desired `RAZORPAY_PLAN_<TIER>_<INTERVAL>` IDs for every term that should be purchasable. Missing combinations are disabled in the UI.
- [ ] Set the existing receipt-email provider values if production invoice emails are required.
- [ ] Keep the existing Docker MongoDB service running for application and integration tests; no separate MongoDB installation is used.
- [ ] Configure production TURN rotation values for meetings in the existing deployment environment.

## Verification

- [x] Frontend ESLint passes.
- [x] Focused billing, calendar-boundary, entitlement, and weighted-queue tests pass.
- [x] Backend JavaScript syntax checks pass.
- [ ] Full browser smoke test requires the frontend/backend development servers and Docker database to be running together.
- [ ] Production Razorpay, email, and TURN flows require their real external credentials.
