# Workbook delivery (Node 22)

This separate HTTP service is **off by default**. It is not part of the static export, the apps, or the old material preview. No npm dependencies, card form, study account, web tips or learning data. No paid files, mail, runtime credentials or test fixtures belong in the image. Run these checks from the repository root:

```sh
node --test src/shop/*.test.mjs
docker build -t lid-shop-check src/shop
docker run --rm --read-only -p 127.0.0.1:8080:8080 lid-shop-check
# In another shell: curl -fsS http://127.0.0.1:8080/health
```

Tests use local providers and tiny fixtures. Health is liveness only; it is not proof of successful checkout or store access.

## Local Stripe sandbox

Use the preconfigured Stripe CLI `lid-test` project without `STRIPE_API_KEY` or `STRIPE_SECRET_KEY` overrides. Use a sandbox account eligible for [Managed Payments](https://docs.stripe.com/payments/managed-payments/set-up) and both product IDs below with the reviewed tax code on each product. No product or tax setting is provisioned by this code. A missing product, unsuitable tax code, bad CLI profile or unavailable Managed Payments must block checkout, never switch to ordinary payments.

Keep the private directory outside the repository and static server; supply `workbook.pdf`, `teacher.pdf` and `workbook.json` (v1 interactive edition). Use a **separate**, empty private local directory for test mail. From the repository root, in two shells:

```sh
SHOP_MODE=sandbox SHOP_PRIVATE_DIR="$PWD/../shop-private" \
  SHOP_MAILBOX_DIR="$PWD/../shop-mailbox" node src/shop/server.mjs
```

```sh
cd src/web
NEXT_PUBLIC_WORKBOOK_MODE=sandbox NEXT_PUBLIC_WORKBOOK_API=http://127.0.0.1:3920 \
  npm run dev -- --hostname 127.0.0.1 --port 3918
```

Open `http://127.0.0.1:3918/workbook`. Keep the sandbox process running through checkout: restart invalidates its signing key, not purchases. Exercise cancellation/resumption, both prices and each receipt, then recovery in a fresh browser using the same test email. The sandbox sends no external recovery mail. Each request writes one private `0600` JSON file `{email,offer,code}` in `SHOP_MAILBOX_DIR` (`0700`); use it locally, never print it or upload it. Remove only your temporary test mail after the run. Verify a refund or dispute blocks the next download. No sandbox session authorizes live access.

## Contract

`POST /api/material/<action>`, JSON only, max 20 KiB. Browser calls send the exact configured `WEB_ORIGIN` plus `credentials: "include"`. Each edition has its own signed HttpOnly, SameSite=Lax cookie valid for 30 days (Secure and host-only in live mode). Use HTTPS origins on the **same site**; a cross-site Container Apps hostname is not suitable for the browser cookie. Use a dedicated API hostname under the site's domain or a same-origin reverse proxy. Never cache, redirect, log or trace request bodies, cookies, authorization, provider URLs or response data at the ingress or application.

- Browser `offer` is `workbook` (EUR 4.99, `lid_deutsch_workbook_v1`) or `teacher` (EUR 39, `lid_deutsch_teacher_v1`). `start` requires `{offer,accepted:true}` and returns `{url}` or `{paid:true}`. The server sets one tax-inclusive price, single quantity, purchase mode, edition and consent version. Stripe collects the payer's email, performs Managed Payments and handles payment receipts. The `/workbook?result=success|cancel&offer=…` return URL does **not** grant access.
- `status` with `{offer}` returns `{paid:boolean,receipt?:string,revoked?:true}`. Only the Stripe-hosted receipt is returned when available. `file` and `content` take `{offer}`; each re-checks the expanded Stripe session, payment and charge before returning PDF bytes or workbook-only JSON. A partial refund or dispute blocks delivery. No signed asset URL is issued.
- `recover` with `{offer,email}` sends a six-digit transactional code and returns `{}` without checking purchase history. `verify` with `{offer,email,code}` consumes the code and checks Stripe before issuing a cookie. No address or code in URLs. Single use, five tries, ten minutes, one send per minute per address. A restart requires a new code. Recovery walks completed sessions newest first after mailbox proof and re-checks the matching session; this avoids maintaining a second buyer database and putting email in Stripe query strings. Review provider permissions, access to unrelated sessions and recovery latency at the expected account volume before launch. Do not scale out without shared challenge/rate-limit state.
- `native` uses direct native HTTP **without Origin**, no cookies, `{platform:"android"|"ios",proof:string,asset:"file"|"content"}`. Every delivery verifies the original store, app and non-consumable `workbook_v1`; no teacher entitlement. Invalid or unverifiable proofs fail closed, not evidence to erase local study data.
- Errors have empty JSON bodies: 400 invalid, 403 denied/unverified, 409 payment pending, 429 code throttled, 503 unavailable. Never interpret a provider outage as an affirmative refund.

## Runtime only, after approval

Build and check the same self-contained image in GitHub Actions; publish to GHCR and deploy that immutable digest only with the required approvals. `PORT` defaults to 8080 (3920 on loopback in sandbox). Configure credentials through runtime secrets only; **never** in build args, public variables, web bundles, workflow output or command lines.

- Unset `SHOP_MODE` or `off`: health only. `native`: verified native delivery only. `live`: verified native delivery, web status, delivery and recovery; **new sales still disabled**. `sandbox` is loopback-only, needs the local CLI and is not a deployment mode.
- For `native` and `live`, `SHOP_BLOB_CONTAINER=https://<account>.blob.core.windows.net/<container>` without trailing slash or SAS. Disable public access and grant the Container App system-assigned identity **Storage Blob Data Reader** only on that container. Azure supplies `IDENTITY_ENDPOINT` and `IDENTITY_HEADER`. Store only the three private objects described above; there is no static fallback.
- For web fulfilment (`live`), set `WEB_ORIGIN` to the precise HTTPS site origin without a trailing slash, a stable secret `SHOP_COOKIE_KEY` (32 random bytes encoded as 64 hex characters), a restricted live `STRIPE_SECRET_KEY` for Checkout sessions and expanded payment/charge reads, and Resend `RESEND_API_KEY` plus `SHOP_MAIL_FROM` for a verified transactional sender. Use **one active replica** (min/max one), add ingress rate limits and verify mail/provider privacy and retention. Test mailbox receipt and recovery after restart. Only explicitly setting `SHOP_LIVE_CHECKOUT=owner-approved` in this mode opens **new** web purchases. Never use this value as a default.
- For each enabled native store choose `sandbox` or `production` independently in `WORKBOOK_PLAY_ENV` / `WORKBOOK_APPLE_ENV` (no default). Supply only the dedicated Android Publisher reader's service account JSON as `WORKBOOK_PLAY_SERVICE_ACCOUNT_BASE64`, or App Store Server API In-App Purchase credentials `WORKBOOK_APPLE_ISSUER_ID`, `WORKBOOK_APPLE_KEY_ID`, `WORKBOOK_APPLE_KEY_BASE64` (base64 `.p8`). Do not reuse release or publishing secrets. Keep environments isolated. The verifier relies on the current signer delivered directly by Apple's authenticated API; a differently signed older purchase fails closed. Test actual purchases, renewals of access after reinstall, refunds and signer changes before enabling distribution.

**Launch blockers:** human German proofread, legal/privacy/consent and tax review, Stripe eligibility, transactional sender and private blob validation, real sandbox purchase/recovery/refund checks, both store test purchases and restores, release checks, budget and owner authorization. No activation, deployment or spending is implied by building this image.

**Rollback:** if access, pricing, privacy, integrity or health fails, unset `SHOP_LIVE_CHECKOUT` and stop advertising new offers. Keep verified deliveries and recovery available; do not turn existing customers off. Review any open hosted sessions separately. Route back to the last approved healthy image without touching keys, stored objects, payment records or device progress. Recheck health, disabled checkout, verified recovery/download, rejection of refunds, free study and native tips before resuming.
