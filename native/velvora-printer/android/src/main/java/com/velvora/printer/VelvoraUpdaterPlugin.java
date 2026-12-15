package com.velvora.printer;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * In-app update: downloads a newer VelVora APK and opens Android's install screen.
 * Android always asks the user to confirm the install; the app cannot skip that.
 */
@CapacitorPlugin(name = "VelvoraUpdater")
public class VelvoraUpdaterPlugin extends Plugin {

    private volatile boolean busy = false;

    /** True when Android lets this app open the installer ("Install unknown apps" allowed). */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("allowed", installAllowed());
        call.resolve(ret);
    }

    /** Opens the "Install unknown apps" setting page for VelVora POS. */
    @PluginMethod
    public void openInstallPermission(PluginCall call) {
        openPermissionScreen();
        call.resolve();
    }

    @PluginMethod
    public void downloadAndInstall(final PluginCall call) {
        final String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Invalid download link.");
            return;
        }
        if (!installAllowed()) {
            openPermissionScreen();
            call.reject("Allow \"Install unknown apps\" for VelVora POS, then tap Update again.", "NEEDS_PERMISSION");
            return;
        }
        if (busy) {
            call.reject("Update is already downloading.");
            return;
        }
        busy = true;
        new Thread(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("Cannot create update folder.");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File apk = new File(dir, "VelVora-POS-update.apk");
                download(url, apk);
                getActivity().runOnUiThread(() -> {
                    try {
                        launchInstaller(apk);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("Could not open installer: " + e.getMessage());
                    } finally {
                        busy = false;
                    }
                });
            } catch (Exception e) {
                busy = false;
                call.reject("Download failed: " + e.getMessage());
            }
        }).start();
    }

    private void download(String link, File target) throws Exception {
        HttpURLConnection conn = null;
        String current = link;
        // Follow redirects ourselves (GitHub sends the file from another host).
        for (int hops = 0; hops < 6; hops++) {
            conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("Accept", "application/octet-stream");
            int code = conn.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null) throw new Exception("Bad redirect");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            if (code != 200) throw new Exception("HTTP " + code);
            break;
        }
        if (conn == null) throw new Exception("No connection");
        long total = conn.getContentLengthLong();
        long done = 0;
        int lastPct = -1;
        try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(target)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                done += n;
                if (total > 0) {
                    int pct = (int) (done * 100 / total);
                    if (pct != lastPct) {
                        lastPct = pct;
                        JSObject p = new JSObject();
                        p.put("percent", pct);
                        notifyListeners("progress", p);
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
        if (total > 0 && done != total) throw new Exception("Download incomplete");
    }

    private void launchInstaller(File apk) {
        String authority = getContext().getPackageName() + ".velvora.update";
        Uri uri = FileProvider.getUriForFile(getContext(), authority, apk);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
    }

    private boolean installAllowed() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void openPermissionScreen() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
    }
}
