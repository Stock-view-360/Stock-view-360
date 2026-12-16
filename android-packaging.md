# Android App (APK & AAB) & GitHub Sync Guide — Stock View 360

The native Capacitor Android Gradle project (`android/`), launcher icons, AdMob integration (`@capacitor-community/admob`), release signing support, and GitHub Actions CI workflow (`.github/workflows/android-apk-aab.yml`) are all pre-configured.

## 1. Non-Destructive Sync to GitHub (`StockView360`)
To sync this project to your existing GitHub repository **without deleting or overwriting existing work**:

```bash
# 1. Replace <YOUR_GITHUB_USERNAME> with your GitHub username
git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/StockView360.git 2>/dev/null || git remote set-url origin https://github.com/<YOUR_GITHUB_USERNAME>/StockView360.git

# 2. Fetch existing GitHub commits and merge cleanly (never use --force)
git fetch origin
git merge origin/main --allow-unrelated-histories -m "Merge existing StockView360 work"

# 3. Push safely to main (or push to a feature branch first if preferred)
git push -u origin main
```

If your repository uses `master` instead of `main`, or if you prefer reviewing changes in a Pull Request first:
```bash
git checkout -b sync/android-apk-aab
git push -u origin sync/android-apk-aab
```

## 2. Building Android APK & AAB Locally (Android Studio / Gradle)
Prerequisites: **Node.js 22+**, **JDK 21**, and **Android Studio / Android SDK (API 36)**.

1. (Optional) Configure `.env` with `VITE_API_BASE_URL` (defaults to the hosted backend URL in native APK/AAB builds) and your production `VITE_ADMOB_*` IDs.
2. Build web bundle & sync native Android assets:
   ```bash
   npm run cap:sync
   ```
3. Build a **Debug APK** (installable on any Android phone):
   ```bash
   npm run android:apk
   # Output: android/app/build/outputs/apk/debug/app-debug.apk
   ```
4. For signed **Release APK** & **Google Play Store AAB**:
   - Generate a release keystore (once):
     ```bash
     keytool -genkey -v -keystore android/app/release-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias stockview360
     ```
   - Copy `android/keystore.properties.example` to `android/keystore.properties` (gitignored) and fill in your passwords.
   - Build the Play Store bundle:
     ```bash
     npm run android:aab
     # Output: android/app/build/outputs/bundle/release/app-release.aab
     ```
   - Or open directly in Android Studio: `npm run android:open` -> **Build > Generate Signed Bundle / APK**.

## 3. Building APK & AAB Automatically via GitHub Actions
Once pushed to GitHub (`StockView360`), the **Build Android APK & AAB** workflow runs automatically on every push to `main` and publishes downloadable:
- `StockView360-debug-apk`
- `StockView360-release-apk`
- `StockView360-release-aab`

Optional GitHub Repository Secrets for signed Play Store releases & live AdMob:
- `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
- `VITE_ADMOB_APP_ID`, `VITE_ADMOB_BANNER_AD_UNIT_ID`, `VITE_ADMOB_INTERSTITIAL_AD_UNIT_ID`, `VITE_ADMOB_REWARDED_AD_UNIT_ID`

## 4. Google Play Store & AdMob Compliance Notes
- **Package ID**: `com.stockview360.demo`
- **Category**: Education / Finance Simulation (Virtual Demo Trading Simulator).
- **No Real Money**: Uses strictly ₹10,00,000 virtual demo currency, no deposits, no withdrawals, and no broker integrations.
- **Ad Placement Safety**: Ads are automatically suppressed on Login/Registration screens, Fullscreen charts, and active Order/Position modals, and Interstitials enforce cooldown & session frequency caps.
