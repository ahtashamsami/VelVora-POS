package com.velvora.printer;

import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Keeps the app clear of the status bar, navigation bar AND the on-screen keyboard.
 * Android 15 draws apps edge-to-edge and no longer shrinks the app when the keyboard
 * opens, so text fields (e.g. login) ended up hidden behind the keyboard.
 */
@CapacitorPlugin(name = "VelvoraInsets")
public class VelvoraInsetsPlugin extends Plugin {

    @Override
    public void load() {
        final WebView webView = getBridge().getWebView();
        webView.post(() -> {
            ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
                mlp.leftMargin = bars.left;
                mlp.rightMargin = bars.right;
                mlp.topMargin = bars.top;
                mlp.bottomMargin = Math.max(bars.bottom, ime.bottom);
                v.setLayoutParams(mlp);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(webView);
        });
    }
}
