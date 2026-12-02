package com.terradrive.mobile;

import android.content.Context;

import org.json.JSONArray;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.TimeUnit;

/** Shell-free bridge to the Android/ARM64 rclone binary bundled with the APK. */
final class AndroidRclone {
    private final Context context;
    private final AndroidDriveStore store;

    AndroidRclone(Context context, AndroidDriveStore store) {
        this.context = context.getApplicationContext();
        this.store = store;
    }

    JSONArray list(String accountId, String path) throws Exception {
        return new JSONArray(run(accountId, "lsjson", remotePath(accountId, path), "--max-depth", "1"));
    }

    String run(String accountId, String... command) throws Exception {
        return runWithTimeout(accountId, 90, command);
    }

    String runTransfer(String accountId, String... command) throws Exception {
        // Large cloud transfers may legitimately take much longer than metadata calls.
        return runWithTimeout(accountId, 6 * 60 * 60, command);
    }

    private String runWithTimeout(String accountId, long timeoutSeconds, String... command) throws Exception {
        String session = store.session(accountId);
        File config = null;
        Process process = null;
        try {
            File configDir = new File(context.getCacheDir(), "rclone-private");
            if (!configDir.exists() && !configDir.mkdirs()) throw new IOException("Cannot create private helper directory.");
            config = File.createTempFile("account-", ".conf", configDir);
            String remote = remoteName(accountId);
            String contents = "[" + remote + "]\ntype = terabox\ncookie = " + session + "\ndomain = https://www.terabox.com\n";
            try (FileOutputStream output = new FileOutputStream(config, false)) {
                output.write(contents.getBytes(StandardCharsets.UTF_8));
                output.getFD().sync();
            }
            config.setReadable(false, false);
            config.setReadable(true, true);
            config.setWritable(false, false);
            config.setWritable(true, true);

            File binary = new File(context.getApplicationInfo().nativeLibraryDir, "libterradrive_rclone.so");
            if (!binary.isFile()) throw new IOException("Android rclone helper is missing for this device architecture.");
            binary.setExecutable(true, true);
            List<String> args = new ArrayList<>();
            args.add(binary.getAbsolutePath());
            args.add("--config");
            args.add(config.getAbsolutePath());
            args.add("--log-level");
            args.add("ERROR");
            Collections.addAll(args, command);
            process = new ProcessBuilder(args).redirectErrorStream(true).start();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            Process running = process;
            Thread drain = new Thread(() -> drainOutput(running.getInputStream(), output), "terradrive-rclone-output");
            drain.setDaemon(true);
            drain.start();
            if (!process.waitFor(timeoutSeconds, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                throw new IOException("TeraBox did not respond in time. Check your connection and try again.");
            }
            drain.join(5000);
            String text = new String(output.toByteArray(), StandardCharsets.UTF_8);
            if (process.exitValue() != 0) {
                throw new IOException("TeraBox could not complete the request. Check that the saved browser session is still valid.");
            }
            return text;
        } finally {
            if (process != null && process.isAlive()) process.destroyForcibly();
            if (config != null && config.exists() && !config.delete()) {
                try (FileOutputStream wipe = new FileOutputStream(config, false)) { wipe.write(new byte[0]); } catch (IOException ignored) { }
                config.delete();
            }
            session = null;
        }
    }

    String remotePath(String accountId, String path) {
        String normalized = path == null ? "" : path.replace('\\', '/').replaceAll("^/+|/+$", "");
        if (normalized.equals("..") || normalized.startsWith("../") || normalized.contains("/../") || normalized.endsWith("/..")) {
            throw new IllegalArgumentException("Invalid cloud path.");
        }
        return remoteName(accountId) + ":" + normalized;
    }

    String remoteName(String accountId) {
        String compact = accountId.replace("-", "");
        return "td" + compact.substring(0, Math.min(12, compact.length()));
    }

    private void drainOutput(InputStream input, ByteArrayOutputStream output) {
        byte[] buffer = new byte[8192];
        int total = 0;
        try {
            int read;
            while ((read = input.read(buffer)) != -1) {
                if (total < 1024 * 1024) {
                    int allowed = Math.min(read, 1024 * 1024 - total);
                    output.write(buffer, 0, allowed);
                }
                total += read;
            }
        } catch (IOException ignored) { }
    }

    static String normalizeSession(String input) {
        if (input == null) throw new IllegalArgumentException("Enter the TeraBox browser session ID.");
        String raw = input.trim();
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("(?:^|;\\s*)ndus=([^;]+)", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(raw);
        String token = matcher.find() ? matcher.group(1) : raw.replaceFirst("(?i)^ndus=", "");
        token = token.trim();
        if (token.isEmpty() || token.length() > 16000 || token.matches(".*[\\s\\u0000;].*")) {
            throw new IllegalArgumentException("Enter only the NDUS session value, or a cookie string containing ndus=...");
        }
        return token;
    }
}
