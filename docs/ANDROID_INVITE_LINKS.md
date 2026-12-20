# Android trip invitation links

Splitora invitations use one HTTPS URL on web and Android:

```text
https://tripsplitter-web.vercel.app/invite/<opaque-token>
```

Every linked member receives the same private, signed URL. An existing URL stays valid until the
group's first reset under code rotation. Resetting assigns a unique six-character code and binds
the replacement URL to the group ID and new code. The token carries an opaque value derived from
the code. The backend saves the code and retires the old one in one update.

The old URL stops working immediately, and the old code stops opening that group. A different group
can receive the retired code later. The original group never reuses its own retired codes, so its
old URLs stay invalid. MongoDB's unique index enforces uniqueness among current group codes.

## User flow

1. A group member taps the code in the group header and chooses **Copy link** or **Share link**.
   Owners and admins can also choose **Reset link** there. When secure links are unavailable, the
   menu offers **Share group code**.
2. Android verifies the host through `/.well-known/assetlinks.json`.
3. If the app is installed, the link opens `/invite/<token>` in package `com.tripsplitter.app`, then
   routes an authenticated user directly to the existing identity-aware Join wizard.
4. If the app is absent or the link opens in an embedded browser, the same URL renders the invite
   landing page. Android browsers stay there with **Open Splitora**, **Download Android APK**,
   and **Continue on web** controls; no APK download starts automatically. Signed-in desktop and iOS
   web users proceed directly to the join preview, while signed-out users return there after auth.
5. A raw APK has no Play Store install-referrer/deferred-deep-link handoff. After installation, the
   user returns to WhatsApp and taps the original invitation again; the HTTPS App Link carries the
   token into the joining page.
6. The join preview sends an existing member to `/trip/<id>` Summary and shows the existing Join Trip
   identity flow to a non-member. Invalid, reset, disabled, and offline links retain dedicated
   handling.

The share message includes the private URL, current group code, and a link to download the latest
Android APK. The group-code fallback includes the same download link. Both use the stable
`https://tripsplitter-web.vercel.app/download/android` URL, so previously shared messages also reach
the newest published APK when the release redirect is updated. Vercel serves the temporary
redirect with `Cache-Control: public, max-age=0, must-revalidate`, so browsers must recheck the
download target before using a cached redirect.

## Rollout order

1. Build and verify the newest APK from the approved release source, then publish it as a durable
   GitHub release asset. Keep the GPay-style UI work separate from this release.
2. Point the temporary, revalidated `/download/android` redirect at that durable release asset and verify the
   anonymous download, package/version, checksum, and signing certificate.
3. Deploy this web flow and verify the invite landing page plus Digital Asset Links document.
4. Confirm `INVITE_BASE_URL=https://tripsplitter-web.vercel.app`, set
   `INVITE_LINKS_ENABLED=true`, and verify `/api/meta/config` plus member/non-member flows.

The flag doubles as a kill switch. Disabling it stops link retrieval/resolution without affecting
manual codes or already-joined members.

## Verification

```powershell
adb shell pm get-app-links com.tripsplitter.app
adb shell am start -W -a android.intent.action.VIEW -d "https://tripsplitter-web.vercel.app/invite/<test-token>" com.tripsplitter.app
```

Also verify that `/.well-known/assetlinks.json` returns JSON without a redirect, its fingerprint
matches the certificate on the final APK, an absent app reaches the landing page, and
`/download/android` returns a temporary redirect to the verified APK.

## Branded-domain migration

Add the future company-controlled host to the Android intent filters, publish matching
`assetlinks.json` on both hosts, and release that APK before changing `INVITE_BASE_URL`. Keep the
Vercel host working until all active app versions support the new host.
