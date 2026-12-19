package com.kumcap.personalab;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Persona Lab native bridge for Android.
 *
 * Secrets (API keys) and the database key are encrypted with an AES-256-GCM key that lives in the
 * Android Keystore (non-exportable) and stored as ciphertext in private SharedPreferences. API keys are
 * never returned to the WebView: provider requests are made here, and only an allowlisted set of
 * endpoints can be called. Streaming responses are forwarded to the page as "chunk" events.
 */
@CapacitorPlugin(name = "PlNative")
public class PlNative extends Plugin {
    private static final String ALIAS = "persona_lab_vault_v1";
    private static final String PREFS = "pl_vault";
    private static final String[] SECRET_NAMES = {"anthropic", "elevenlabs"};

    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<String, HttpURLConnection> inflight = new ConcurrentHashMap<>();

    // ---- Keystore -----------------------------------------------------------------------------------
    private SecretKey vaultKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return kg.generateKey();
    }

    private String seal(String plain) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, vaultKey());
        byte[] iv = c.getIV();
        byte[] ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
    }

    private String open(String sealed) throws Exception {
        String[] p = sealed.split(":");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, vaultKey(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
        return new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean validName(String n) {
        if (n == null) return false;
        for (String s : SECRET_NAMES) if (s.equals(n)) return true;
        return false;
    }

    private String secret(String name) {
        String v = prefs().getString("s_" + name, null);
        if (v == null) return null;
        try { return open(v); } catch (Exception e) { return null; }
    }

    @PluginMethod
    public void setSecret(PluginCall call) {
        String name = call.getString("name");
        String value = call.getString("value");
        if (!validName(name) || value == null || value.trim().isEmpty()) { call.reject("bad secret"); return; }
        try {
            prefs().edit().putString("s_" + name, seal(value.trim())).apply();
            call.resolve();
        } catch (Exception e) { call.reject("vault error: " + e.getMessage()); }
    }

    @PluginMethod
    public void deleteSecret(PluginCall call) {
        String name = call.getString("name");
        if (!validName(name)) { call.reject("bad secret"); return; }
        prefs().edit().remove("s_" + name).apply();
        call.resolve();
    }

    @PluginMethod
    public void secretStatus(PluginCall call) {
        String name = call.getString("name");
        JSObject r = new JSObject();
        String s = validName(name) ? secret(name) : null;
        r.put("present", s != null);
        if (s != null) r.put("tail", s.length() > 4 ? s.substring(s.length() - 4) : "");
        call.resolve(r);
    }

    @PluginMethod
    public void dataKey(PluginCall call) {
        try {
            String sealed = prefs().getString("dataKey", null);
            String key = null;
            if (sealed != null) {
                try { key = open(sealed); } catch (Exception ignored) { key = null; }
            }
            if (key == null) {
                byte[] b = new byte[32];
                new SecureRandom().nextBytes(b);
                key = Base64.encodeToString(b, Base64.NO_WRAP);
                prefs().edit().putString("dataKey", seal(key)).apply();
            }
            JSObject r = new JSObject();
            r.put("key", key);
            call.resolve(r);
        } catch (Exception e) { call.reject("vault error: " + e.getMessage()); }
    }

    // ---- provider requests ------------------------------------------------------------------------------
    private static final Pattern ANTHROPIC = Pattern.compile("^/v1/messages$|^/v1/models(\\?[\\w=&%.-]*)?$");
    private static final Pattern ELEVEN = Pattern.compile("^/v1/voices$|^/v1/user$|^/v1/models$");

    @PluginMethod
    public void abort(PluginCall call) {
        String id = call.getString("id");
        HttpURLConnection c = id == null ? null : inflight.remove(id);
        if (c != null) c.disconnect();
        call.resolve();
    }

    @PluginMethod
    public void request(final PluginCall call) {
        final String id = call.getString("id", "");
        final String provider = call.getString("provider", "");
        final String method = call.getString("method", "GET");
        final String path = call.getString("path", "");
        final String body = call.getString("body");
        final boolean stream = Boolean.TRUE.equals(call.getBoolean("stream", false));
        final String base;
        if ("anthropic".equals(provider) && ANTHROPIC.matcher(path).matches()) base = "https://api.anthropic.com";
        else if ("elevenlabs".equals(provider) && ELEVEN.matcher(path).matches()) base = "https://api.elevenlabs.io";
        else { resolve(call, 400, "{\"error\":{\"message\":\"endpoint not allowed\"}}"); return; }
        if (!"GET".equals(method) && !"POST".equals(method)) { resolve(call, 400, "{\"error\":{\"message\":\"method not allowed\"}}"); return; }
        final String key = secret(provider);
        if (key == null) { resolve(call, 401, "{\"error\":{\"message\":\"no API key\"}}"); return; }

        pool.execute(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(base + path).openConnection();
                inflight.put(id, c);
                c.setRequestMethod(method);
                c.setConnectTimeout(20000);
                c.setReadTimeout(180000);
                c.setRequestProperty("content-type", "application/json");
                if ("anthropic".equals(provider)) {
                    c.setRequestProperty("x-api-key", key);
                    c.setRequestProperty("anthropic-version", "2023-06-01");
                } else {
                    c.setRequestProperty("xi-api-key", key);
                }
                if ("POST".equals(method) && body != null) {
                    c.setDoOutput(true);
                    byte[] out = body.getBytes(StandardCharsets.UTF_8);
                    c.setFixedLengthStreamingMode(out.length);
                    try (OutputStream os = c.getOutputStream()) { os.write(out); }
                }
                int status = c.getResponseCode();
                boolean ok = status >= 200 && status < 300;
                InputStream in = ok ? c.getInputStream() : c.getErrorStream();
                if (in == null) { resolve(call, status, ""); return; }
                if (stream && ok) {
                    byte[] buf = new byte[8192];
                    int n;
                    // decode UTF-8 safely across chunk boundaries
                    java.nio.charset.CharsetDecoder dec = StandardCharsets.UTF_8.newDecoder();
                    java.nio.ByteBuffer bb = java.nio.ByteBuffer.allocate(16384);
                    java.nio.CharBuffer cb = java.nio.CharBuffer.allocate(16384);
                    while ((n = in.read(buf)) > 0) {
                        bb.put(buf, 0, n);
                        bb.flip();
                        dec.decode(bb, cb, false);
                        bb.compact();
                        cb.flip();
                        if (cb.hasRemaining()) {
                            JSObject ev = new JSObject();
                            ev.put("id", id);
                            ev.put("data", cb.toString());
                            notifyListeners("chunk", ev);
                        }
                        cb.clear();
                    }
                    in.close();
                    resolve(call, status, "");
                } else {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                    in.close();
                    resolve(call, status, bo.toString("UTF-8"));
                }
            } catch (Exception e) {
                boolean aborted = !inflight.containsKey(id);
                String msg = e.getMessage() == null ? e.toString() : e.getMessage();
                resolve(call, aborted ? 499 : 0, "{\"error\":{\"message\":" + JSObject.quote(msg) + "}}");
            } finally {
                inflight.remove(id);
                if (c != null) c.disconnect();
            }
        });
    }

    private static void resolve(PluginCall call, int status, String body) {
        JSObject r = new JSObject();
        r.put("status", status);
        r.put("body", body);
        call.resolve(r);
    }
}
