package com.kumcap.personalab;

import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlNative.class);
        // After an app update, drop the WebView HTTP cache so the new build's files are used.
        // IndexedDB (your data) is not touched.
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            long code = PackageInfoCompat.getLongVersionCode(info);
            SharedPreferences prefs = getSharedPreferences("pl_boot", MODE_PRIVATE);
            if (prefs.getLong("lastVersionCode", -1L) != code) {
                new WebView(this).clearCache(true);
                prefs.edit().putLong("lastVersionCode", code).apply();
            }
        } catch (Exception ignored) { }
        super.onCreate(savedInstanceState);
        // Private content: keep it out of the recent-apps thumbnail and screenshots by other apps.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        try {
            if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().getSettings().setTextZoom(100);
        } catch (Exception ignored) { }
    }
}
