# Android App (APK & AAB) & GitHub Sync Guide — Stock View 360

The native Capacitor Android Gradle project (`android/`), launcher icons, AdMob integration (`@capacitor-community/admob`), release signing support, and GitHub Actions CI workflow (`.github/workflows/android-apk-aab.yml`) are all pre-configured.

## 1. Non-Destructive Sync to GitHub (`Stock-view-360/Stock-view-360`)
To sync this project to your GitHub repository **without deleting or overwriting existing work**:

```bash
# 1. Ensure origin points to Stock-view-360/Stock-view-360
git remote set-url origin https://github.com/Stock-view-360/Stock-view-360.git 2>/dev/null || git remote add origin https://github.com/Stock-view-360/Stock-view-360.git

# 2. Fetch existing GitHub commits and merge cleanly (never use --force)
git fetch origin
git merge origin/main --allow-unrelated-histories -m "Merge existing Stock-view-360 work"

# 3. Push safely to main
git push -u origin main
```

If your repository uses `master` instead of `main`, or if you prefer reviewing changes in a Pull Request first:
```bash
git checkout -b sync/android-apk-aab
git push -u origin sync/android-apk-aab
```

## 2. Building Signed Android APK & AAB Locally (Android Studio / Gradle)
Prerequisites: **Node.js 22+**, **JDK 21**, and **Android Studio / Android SDK (API 36)**.

1. Generate your permanent **Play Store Upload Keystore** (once):
   ```bash
   npm run android:keystore
   ```
   This creates `android/app/stockview360-upload.jks` and `android/keystore.properties` (both gitignored for safety) and prints your **SHA-1 / SHA-256** fingerprints plus the 4 GitHub Secrets values.
   Keep a secure offline backup of `stockview360-upload.jks` and its password!
2. Build web bundle & sync native Android assets:
   ```bash
   npm run cap:sync
   ```
3. Build a **Signed Release APK** (installable on any Android device):
   ```bash
   npm run android:release-apk
   # Output: android/app/build/outputs/apk/release/app-release.apk
   ```
4. Build a **Signed Release AAB** (ready to upload to Google Play Console):
   ```bash
   npm run android:aab
   # Output: android/app/build/outputs/bundle/release/app-release.aab
   ```
   Or open directly in Android Studio: `npm run android:open` -> **Build > Generate Signed Bundle / APK**.

## 3. Signed Release APK & AAB via GitHub Actions
Every push to `main` runs **Build Android APK & AAB**, verifies both signatures (`apksigner verify` and `jarsigner -verify`), and produces:
- `StockView360-release-signed-apk`
- `StockView360-release-signed-aab`
- `StockView360-debug-apk`

For **Google Play Store production releases**, add the 4 secrets printed by `npm run android:keystore` under **GitHub → Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

(If those 4 secrets are not configured yet, the workflow signs the test artifacts with an isolated temporary test keystore labeled `TEST-ONLY` so you can still install and test the APK on Android phones right away without encountering an unsigned APK error.)

Optional AdMob production secrets:
- `VITE_ADMOB_APP_ID`, `VITE_ADMOB_BANNER_AD_UNIT_ID`, `VITE_ADMOB_INTERSTITIAL_AD_UNIT_ID`, `VITE_ADMOB_REWARDED_AD_UNIT_ID`

## 4. Google Play Store & AdMob Compliance Notes
- **Package ID**: `com.stockview360.demo`
- **Category**: Education / Finance Simulation (Virtual Demo Trading Simulator).
- **No Real Money**: Uses strictly ₹10,00,000 virtual demo currency, no deposits, no withdrawals, and no broker integrations.
- **Ad Placement Safety**: Ads are automatically suppressed on Login/Registration screens, Fullscreen charts, and active Order/Position modals, and Interstitials enforce cooldown & session frequency caps.
