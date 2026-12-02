package com.terradrive.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Stores account metadata separately from an AES-GCM encrypted session in Android Keystore. */
final class AndroidDriveStore {
    private static final String PREFS = "terradrive.android.accounts.v1";
    private static final String ACCOUNTS_KEY = "accounts";
    private final SharedPreferences preferences;
    private final Object lock = new Object();

    AndroidDriveStore(Context context) {
        preferences = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    List<JSONObject> list() throws JSONException {
        synchronized (lock) {
            JSONArray data = new JSONArray(preferences.getString(ACCOUNTS_KEY, "[]"));
            List<JSONObject> accounts = new ArrayList<>();
            for (int i = 0; i < data.length(); i++) accounts.add(data.getJSONObject(i));
            return accounts;
        }
    }

    JSONObject find(String id) throws JSONException {
        for (JSONObject account : list()) {
            if (id.equals(account.optString("id"))) return account;
        }
        return null;
    }

    JSONObject add(String email, String session) throws Exception {
        synchronized (lock) {
            List<JSONObject> accounts = list();
            for (JSONObject account : accounts) {
                if (email.equalsIgnoreCase(account.optString("email"))) {
                    throw new IllegalArgumentException("That email already has a saved drive.");
                }
            }
            String id = UUID.randomUUID().toString();
            JSONObject record = new JSONObject();
            record.put("id", id);
            record.put("email", email);
            record.put("displayName", email.length() > 64 ? email.substring(0, 64) : email);
            java.text.SimpleDateFormat timestamp = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);
            timestamp.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            record.put("createdAt", timestamp.format(new Date()));
            record.put("mounted", true);
            record.put("encryptedSession", encrypt(session, id));
            accounts.add(record);
            save(accounts);
            return publicAccount(record);
        }
    }

    String session(String id) throws Exception {
        JSONObject account = find(id);
        if (account == null) throw new IllegalArgumentException("Drive account not found.");
        return decrypt(account.getString("encryptedSession"), id);
    }

    void setQuota(String id, long totalBytes, long usedBytes) throws Exception {
        synchronized (lock) {
            List<JSONObject> accounts = list();
            boolean found = false;
            for (JSONObject account : accounts) {
                if (id.equals(account.optString("id"))) {
                    account.put("quotaTotalBytes", Math.max(0L, totalBytes));
                    account.put("quotaUsedBytes", Math.max(0L, usedBytes));
                    found = true;
                }
            }
            if (!found) throw new IllegalArgumentException("Drive account not found.");
            save(accounts);
        }
    }

    void setMounted(String id, boolean mounted) throws Exception {
        synchronized (lock) {
            List<JSONObject> accounts = list();
            boolean found = false;
            for (JSONObject account : accounts) {
                if (id.equals(account.optString("id"))) {
                    account.put("mounted", mounted);
                    found = true;
                }
            }
            if (!found) throw new IllegalArgumentException("Drive account not found.");
            save(accounts);
        }
    }

    void setDisplayName(String id, String value) throws Exception {
        String name = value == null ? "" : value.trim();
        boolean hasControl = false;
        for (int i = 0; i < name.length(); i++) hasControl |= Character.isISOControl(name.charAt(i));
        if (name.isEmpty() || name.length() > 64 || hasControl) {
            throw new IllegalArgumentException("Drive name must be 1–64 characters without control characters.");
        }
        synchronized (lock) {
            List<JSONObject> accounts = list();
            boolean found = false;
            for (JSONObject account : accounts) {
                if (id.equals(account.optString("id"))) {
                    account.put("displayName", name);
                    found = true;
                }
            }
            if (!found) throw new IllegalArgumentException("Drive account not found.");
            save(accounts);
        }
    }

    void remove(String id) throws Exception {
        synchronized (lock) {
            List<JSONObject> accounts = list();
            JSONArray remaining = new JSONArray();
            boolean found = false;
            for (JSONObject account : accounts) {
                if (id.equals(account.optString("id"))) found = true;
                else remaining.put(account);
            }
            if (!found) throw new IllegalArgumentException("Drive account not found.");
            if (!preferences.edit().putString(ACCOUNTS_KEY, remaining.toString()).commit()) {
                throw new IllegalStateException("Could not remove saved account metadata.");
            }
            deleteKey(keyAlias(id));
        }
    }

    static JSONObject publicAccount(JSONObject record) throws JSONException {
        JSONObject safe = new JSONObject();
        safe.put("id", record.getString("id"));
        safe.put("email", record.getString("email"));
        safe.put("displayName", record.optString("displayName", record.getString("email")));
        safe.put("mountPath", "Android Files");
        if (record.has("quotaTotalBytes") && record.has("quotaUsedBytes")) {
            JSONObject quota = new JSONObject();
            quota.put("totalBytes", record.optLong("quotaTotalBytes", 0L));
            quota.put("usedBytes", record.optLong("quotaUsedBytes", 0L));
            safe.put("quota", quota);
        } else safe.put("quota", JSONObject.NULL);
        safe.put("mounted", record.optBoolean("mounted", true));
        safe.put("createdAt", record.optString("createdAt"));
        return safe;
    }

    private void save(List<JSONObject> accounts) throws JSONException {
        JSONArray data = new JSONArray();
        for (JSONObject account : accounts) data.put(account);
        if (!preferences.edit().putString(ACCOUNTS_KEY, data.toString()).commit()) {
            throw new IllegalStateException("Could not save account metadata.");
        }
    }

    private String encrypt(String value, String accountId) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(accountId));
        byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        byte[] combined = new byte[iv.length + encrypted.length];
        System.arraycopy(iv, 0, combined, 0, iv.length);
        System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
        return Base64.encodeToString(combined, Base64.NO_WRAP);
    }

    private String decrypt(String value, String accountId) throws Exception {
        byte[] combined = Base64.decode(value, Base64.NO_WRAP);
        if (combined.length < 29) throw new IllegalStateException("Saved session data is invalid.");
        byte[] iv = new byte[12];
        byte[] encrypted = new byte[combined.length - iv.length];
        System.arraycopy(combined, 0, iv, 0, iv.length);
        System.arraycopy(combined, iv.length, encrypted, 0, encrypted.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(accountId), new GCMParameterSpec(128, iv));
        return new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
    }

    private String keyAlias(String accountId) { return "terradrive.session." + accountId; }

    private void deleteKey(String alias) throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(alias)) keyStore.deleteEntry(alias);
    }

    private SecretKey getOrCreateKey(String accountId) throws Exception {
        String alias = keyAlias(accountId);
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        java.security.Key existing = keyStore.getKey(alias, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build());
        return generator.generateKey();
    }
}
