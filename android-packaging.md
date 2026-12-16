# Android App & Google Play Store Packaging Guide — Stock View 360

This project is pre-configured as an installable Progressive Web App (PWA) with a Web App Manifest, Service Worker, adaptive/maskable icons, and Play Store Digital Asset Links template (`public/.well-known/assetlinks.json`).

## Option 1: Trusted Web Activity (TWA via Bubblewrap) — Recommended
1. Deploy the production build (`npm run build` && `npm start`) to your HTTPS domain.
2. Install Bubblewrap CLI:
   `npm i -g @bubblewrap/cli`
3. Initialize the Android project from the live manifest:
   `bubblewrap init --manifest=https://your-domain.com/manifest.webmanifest`
   - Package ID: `com.stockview360.demo`
   - App Name: `Stock View 360`
   - Display mode: `standalone`
4. Update `public/.well-known/assetlinks.json` with your Play App Signing SHA-256 fingerprint.
5. Build the signed Android App Bundle (`.aab`):
   `bubblewrap build`
6. Upload `app-release-bundle.aab` to Google Play Console.

## Option 2: Capacitor Native Android Wrapper
1. Run `npm run build` (outputs to `dist/`).
2. Add Capacitor Android (`npx cap add android`) pointing `webDir` to `dist`.
3. Install the official community AdMob plugin in your Capacitor project:
   `npm install @capacitor-community/admob && npx cap sync android`
4. Add your real AdMob App ID inside `android/app/src/main/AndroidManifest.xml`:
   ```xml
   <meta-data
     android:name="com.google.android.gms.ads.APPLICATION_ID"
     android:value="<YOUR_ADMOB_APP_ID>" />
   ```
5. Set your real AdMob IDs in `.env` before `npm run build` (leave blank to disable ads):
   - `VITE_ADMOB_APP_ID`
   - `VITE_ADMOB_BANNER_AD_UNIT_ID`
   - `VITE_ADMOB_INTERSTITIAL_AD_UNIT_ID`
   - `VITE_ADMOB_REWARDED_AD_UNIT_ID`
6. Open in Android Studio (`npx cap open android`) to generate the signed `.aab` for Google Play Console.

## Option 3: Custom Android WebView Bridge (`window.StockViewAdMob`)
If wrapping with a native Kotlin/Java `WebView`, register a `@JavascriptInterface` named `StockViewAdMob` (or `AndroidAdMob`) implementing:
- `initialize(appId: String)`
- `showBanner(adUnitId: String, position: String, marginPx: Number)` / `hideBanner()` / `removeBanner()`
- `loadInterstitial(adUnitId: String)` / `showInterstitial()`
- `loadRewarded(adUnitId: String)` / `showRewarded()`
Dispatch `window.dispatchEvent(new CustomEvent('stockview:admob', { detail: { type: ... } }))` for `banner_loaded`, `banner_failed`, `interstitial_loaded`, `interstitial_dismissed`, `rewarded_earned`, `rewarded_dismissed`, and `rewarded_failed`.

## Google Play Store & AdMob Compliance Notes
- **Category**: Education / Finance Simulation (Virtual Trading Simulator).
- **No Real Money**: Uses strictly ₹10,00,000 virtual demo currency, no deposits, no withdrawals, and no broker integrations.
- **Ad Placement Safety**: Ads are automatically suppressed on Login/Registration screens, Fullscreen charts, and active Order/Position modals, and Interstitials enforce cooldown & session frequency caps.
- **app-ads.txt**: Before publishing to Google Play, publish your verified AdMob `app-ads.txt` line under `public/app-ads.txt` on your developer website domain.
- **Data Disclosure**: When Firebase Auth and AdMob SDK are enabled, disclose email/name sign-in and advertising ID usage in the Play Console Data Safety form.

