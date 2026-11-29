package com.velvora.printer;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Fingerprint / face login for the VelVora POS Android app.
 * The login details are encrypted with a key kept in the Android Keystore and are only
 * handed back to the app after the phone's fingerprint / face check succeeds.
 */
@CapacitorPlugin(name = "VelvoraBiometric")
public class VelvoraBiometricPlugin extends Plugin {

    private static final String KEY_ALIAS = "velvora_pos_login_key";
    private static final String PREFS = "velvora_biometric";
    private static final String PREF_DATA = "data";
    private static final String PREF_IV = "iv";
    private static final String PREF_USER = "username";
    private static final int AUTHENTICATORS =
        BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private int canAuth() {
        return BiometricManager.from(getContext()).canAuthenticate(AUTHENTICATORS);
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return kg.generateKey();
    }

    private void deleteKey() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) ks.deleteEntry(KEY_ALIAS);
        } catch (Exception ignored) { }
    }

    private interface OnPass { void run(); }

    private void prompt(PluginCall call, String title, String subtitle, OnPass onPass) {
        int status = canAuth();
        if (status != BiometricManager.BIOMETRIC_SUCCESS) {
            call.reject(status == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED
                ? "No fingerprint or face is set up on this phone. Add one in phone Settings > Security."
                : "Fingerprint / face unlock is not available on this phone.", "UNAVAILABLE");
            return;
        }
        getActivity().runOnUiThread(() -> {
            FragmentActivity activity = getActivity();
            BiometricPrompt bp = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        onPass.run();
                    }

                    @Override
                    public void onAuthenticationError(int code, @NonNull CharSequence msg) {
                        boolean cancelled = code == BiometricPrompt.ERROR_USER_CANCELED
                            || code == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                            || code == BiometricPrompt.ERROR_CANCELED;
                        call.reject(cancelled ? "Cancelled." : msg.toString(), cancelled ? "CANCELLED" : "AUTH_ERROR");
                    }
                });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setNegativeButtonText("Use password")
                .setAllowedAuthenticators(AUTHENTICATORS)
                .build();
            bp.authenticate(info);
        });
    }

    @PluginMethod
    public void status(PluginCall call) {
        int s = canAuth();
        SharedPreferences p = prefs();
        JSObject r = new JSObject();
        r.put("available", s == BiometricManager.BIOMETRIC_SUCCESS || s == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED);
        r.put("enrolled", s == BiometricManager.BIOMETRIC_SUCCESS);
        r.put("hasSaved", p.contains(PREF_DATA));
        r.put("username", p.getString(PREF_USER, null));
        call.resolve(r);
    }

    @PluginMethod
    public void save(PluginCall call) {
        final String username = call.getString("username");
        final String password = call.getString("password");
        if (username == null || password == null) {
            call.reject("Missing login details.");
            return;
        }
        prompt(call, "Turn on fingerprint / face login", "Confirm it's you", () -> {
            try {
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
                JSONObject payload = new JSONObject();
                payload.put("username", username);
                payload.put("password", password);
                byte[] enc = c.doFinal(payload.toString().getBytes(StandardCharsets.UTF_8));
                prefs().edit()
                    .putString(PREF_DATA, Base64.encodeToString(enc, Base64.NO_WRAP))
                    .putString(PREF_IV, Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
                    .putString(PREF_USER, username)
                    .apply();
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not save fingerprint login: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        final SharedPreferences p = prefs();
        if (!p.contains(PREF_DATA)) {
            call.reject("Fingerprint login is not set up.", "NOT_SET");
            return;
        }
        prompt(call, "VelVora POS login", "Use fingerprint or face to sign in", () -> {
            try {
                byte[] enc = Base64.decode(p.getString(PREF_DATA, ""), Base64.NO_WRAP);
                byte[] iv = Base64.decode(p.getString(PREF_IV, ""), Base64.NO_WRAP);
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
                JSONObject payload = new JSONObject(new String(c.doFinal(enc), StandardCharsets.UTF_8));
                JSObject r = new JSObject();
                r.put("username", payload.getString("username"));
                r.put("password", payload.getString("password"));
                call.resolve(r);
            } catch (Exception e) {
                prefs().edit().clear().apply();
                deleteKey();
                call.reject("Saved fingerprint login was reset. Please sign in with your password.", "RESET");
            }
        });
    }

    @PluginMethod
    public void clear(PluginCall call) {
        prefs().edit().clear().apply();
        deleteKey();
        call.resolve();
    }
}
