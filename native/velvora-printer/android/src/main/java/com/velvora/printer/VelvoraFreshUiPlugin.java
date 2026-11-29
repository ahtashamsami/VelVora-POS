package com.velvora.printer;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.webkit.WebView;

import com.getcapacitor.Plugin;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * After the app is updated, make sure the NEW screens are shown.
 * The web part of the app used to register a "service worker" that keeps a cached copy
 * of the old screens; after an APK update it could keep showing the old version.
 * On the first start after each update this removes that cache (only the screen files —
 * saved bills, login and settings are kept) and reloads once.
 */
@CapacitorPlugin(name = "VelvoraFreshUi")
public class VelvoraFreshUiPlugin extends Plugin {

    private static final String PREFS = "velvora_fresh_ui";
    private static final String KEY = "cleared_for_update";

    @Override
    public void load() {
        long updatedAt;
        try {
            Context ctx = getContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            updatedAt = info.lastUpdateTime;
        } catch (Exception e) {
            return;
        }
        final SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        final long stamp = updatedAt;
        if (prefs.getLong(KEY, 0) == stamp) return;

        getBridge().addWebViewListener(new WebViewListener() {
            private boolean done = false;

            @Override
            public void onPageLoaded(WebView webView) {
                if (done) return;
                done = true;
                prefs.edit().putLong(KEY, stamp).apply();
                String js =
                    "(async function(){try{var changed=false;" +
                    "if(navigator.serviceWorker){var rs=await navigator.serviceWorker.getRegistrations();" +
                    "for(var i=0;i<rs.length;i++){await rs[i].unregister();changed=true;}}" +
                    "if(window.caches){var ks=await caches.keys();" +
                    "for(var j=0;j<ks.length;j++){await caches.delete(ks[j]);changed=true;}}" +
                    "console.log('[VelvoraDiag] fresh-ui cleared='+changed);" +
                    "if(changed){location.reload();}}catch(e){console.log('[VelvoraDiag] fresh-ui error '+e);}})();";
                webView.evaluateJavascript(js, null);
            }
        });
    }
}
