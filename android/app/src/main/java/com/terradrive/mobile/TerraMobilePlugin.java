package com.terradrive.mobile;

import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "TerraMobile")
public final class TerraMobilePlugin extends Plugin {
    private AndroidDriveStore store;
    private AndroidRclone rclone;

    @Override public void load() {
        store = new AndroidDriveStore(getContext());
        rclone = new AndroidRclone(getContext(), store);
    }

    @PluginMethod public void getAppInfo(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("version", getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName);
            result.put("platform", "Android · Storage Access Framework");
            call.resolve(result);
        } catch (Exception exception) { call.reject("Could not read app information."); }
    }

    @PluginMethod public void listAccounts(PluginCall call) {
        try {
            JSObject result = new JSObject();
            JSONArray items = new JSONArray();
            for (JSONObject account : store.list()) items.put(AndroidDriveStore.publicAccount(account));
            result.put("accounts", items);
            call.resolve(result);
        } catch (Exception exception) { reject(call, "Could not read saved TeraBox accounts."); }
    }

    @PluginMethod public void addAccount(PluginCall call) {
        String email = call.getString("email", "").trim();
        String sessionInput = call.getString("sessionCookie", "");
        if (!email.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$") || email.length() > 254) {
            call.reject("Enter the email address used for this TeraBox account.");
            return;
        }
        final String session;
        try { session = AndroidRclone.normalizeSession(sessionInput); }
        catch (Exception exception) { call.reject(exception.getMessage()); return; }
        new Thread(() -> {
            try {
                // A live root listing verifies the cookie before anything is persisted.
                String id = java.util.UUID.randomUUID().toString();
                // Use a short-lived remote configuration to check the session without saving it.
                verifySessionWithoutSaving(id, session);
                JSONObject account = store.add(email, session);
                TerraDocumentsProvider.notifyRoots(getContext());
                JSObject response = new JSObject();
                response.put("account", AndroidDriveStore.publicAccount(account));
                response.put("warning", JSONObject.NULL);
                call.resolve(response);
            } catch (Exception exception) {
                String message = exception instanceof IllegalArgumentException ? exception.getMessage()
                        : "TeraBox could not verify this session. Check that the NDUS value is current and belongs to the selected account.";
                call.reject(message);
            }
        }, "terradrive-account-verify").start();
    }

    @PluginMethod public void removeAccount(PluginCall call) {
        String id = call.getString("accountId", "");
        try {
            store.remove(id);
            TerraDocumentsProvider.notifyRoots(getContext());
            call.resolve();
        } catch (Exception exception) { reject(call, "Could not remove this account."); }
    }

    @PluginMethod public void setMounted(PluginCall call) {
        String id = call.getString("accountId", "");
        boolean mounted = call.getBoolean("mounted", true);
        try {
            store.setMounted(id, mounted);
            TerraDocumentsProvider.notifyRoots(getContext());
            call.resolve();
        } catch (Exception exception) { reject(call, "Could not change this account's Files visibility."); }
    }

    @PluginMethod public void openFiles(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception exception) { reject(call, "Android could not open the system file picker."); }
    }

    private void verifySessionWithoutSaving(String accountId, String session) throws Exception {
        java.io.File configDir = new java.io.File(getContext().getCacheDir(), "rclone-private");
        if (!configDir.exists() && !configDir.mkdirs()) throw new java.io.IOException("Could not create private session storage.");
        java.io.File config = java.io.File.createTempFile("verify-", ".conf", configDir);
        String compact = accountId.replace("-", "");
        String remote = "td" + compact.substring(0, Math.min(12, compact.length()));
        Process process = null;
        try {
            try (java.io.FileOutputStream output = new java.io.FileOutputStream(config)) {
                output.write(("[" + remote + "]\ntype = terabox\ncookie = " + session + "\ndomain = https://www.terabox.com\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                output.getFD().sync();
            }
            config.setReadable(false, false);
            config.setReadable(true, true);
            config.setWritable(false, false);
            config.setWritable(true, true);
            java.io.File binary = new java.io.File(getContext().getApplicationInfo().nativeLibraryDir, "libterradrive_rclone.so");
            if (!binary.isFile()) throw new java.io.IOException("The Android drive helper is missing for this CPU architecture.");
            binary.setExecutable(true, true);
            process = new ProcessBuilder(binary.getAbsolutePath(), "--config", config.getAbsolutePath(),
                    "--log-level", "ERROR", "lsjson", remote + ":", "--max-depth", "1")
                    .redirectErrorStream(true).start();
            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
            Process running = process;
            Thread drain = new Thread(() -> {
                byte[] buffer = new byte[8192];
                int total = 0;
                try {
                    int count;
                    while ((count = running.getInputStream().read(buffer)) != -1) {
                        if (total < 1024 * 1024) {
                            int keep = Math.min(count, 1024 * 1024 - total);
                            output.write(buffer, 0, keep);
                        }
                        total += count;
                    }
                } catch (java.io.IOException ignored) { }
            }, "terradrive-session-check");
            drain.setDaemon(true);
            drain.start();
            if (!process.waitFor(90, java.util.concurrent.TimeUnit.SECONDS)) {
                process.destroyForcibly();
                throw new java.io.IOException("TeraBox did not respond in time.");
            }
            drain.join(5000);
            if (process.exitValue() != 0) throw new java.io.IOException("Session check failed.");
            new JSONArray(output.toString("UTF-8"));
        } finally {
            if (process != null && process.isAlive()) process.destroyForcibly();
            config.delete();
        }
    }

    private void reject(PluginCall call, String message) { call.reject(message); }
}
