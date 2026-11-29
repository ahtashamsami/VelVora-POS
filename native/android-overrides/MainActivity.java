package com.velvora.pos;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import java.io.File;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        clearOldCachedScreensAfterUpdate();
        super.onCreate(savedInstanceState);
    }

    /**
     * Older app versions registered a web "service worker" that kept a cached copy of the
     * old screens, so after installing a new APK the phone could still show the OLD app.
     * On the first start after each install/update, delete only that cache (before the
     * WebView starts). Saved bills, login and settings (Local Storage) are not touched.
     */
    private void clearOldCachedScreensAfterUpdate() {
        try {
            long updatedAt = getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
            SharedPreferences prefs = getSharedPreferences("velvora_fresh_ui", Context.MODE_PRIVATE);
            if (prefs.getLong("cleared_for_update", 0) == updatedAt) return;
            File webviewDir = new File(getApplicationInfo().dataDir, "app_webview");
            deleteNamed(webviewDir, "Service Worker", 0);
            deleteNamed(webviewDir, "Cache", 0);
            deleteNamed(webviewDir, "Code Cache", 0);
            prefs.edit().putLong("cleared_for_update", updatedAt).apply();
        } catch (Exception ignored) {
            // never block app start
        }
    }

    private static void deleteNamed(File dir, String name, int depth) {
        if (dir == null || depth > 4 || !dir.isDirectory()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (!child.isDirectory()) continue;
            if (child.getName().equals(name)) deleteRecursive(child);
            else deleteNamed(child, name, depth + 1);
        }
    }

    private static void deleteRecursive(File f) {
        File[] children = f.listFiles();
        if (children != null) for (File c : children) deleteRecursive(c);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
