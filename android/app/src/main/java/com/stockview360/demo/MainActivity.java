package com.stockview360.demo;

import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "sv360_app_meta";
    private static final String KEY_LAST_VERSION = "last_version_code";
    private static final String ORIENTATION_BRIDGE = "StockView360Orientation";

    private final class OrientationBridge {
        @JavascriptInterface
        public void setOrientation(final String mode) {
            final int target = "landscape".equals(mode)
                ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
            runOnUiThread(() -> setRequestedOrientation(target));
        }

        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeGoogleAuthPlugin.class);
        super.onCreate(savedInstanceState);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new OrientationBridge(), ORIENTATION_BRIDGE);
        }

        try {
            PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
            long currentVersion = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pkg.getLongVersionCode()
                : pkg.versionCode;
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            long lastVersion = prefs.getLong(KEY_LAST_VERSION, -1L);
            if (currentVersion != lastVersion && getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                webView.clearCache(true);
                prefs.edit().putLong(KEY_LAST_VERSION, currentVersion).apply();
            }
        } catch (Exception ignored) {
            // Keep app startup safe if package metadata is unavailable
        }
    }
}
