package com.terradrive.mobile;

import android.content.Intent;
import android.net.Uri;
import android.database.Cursor;
import android.provider.OpenableColumns;
import com.getcapacitor.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;

import java.io.File;
import java.io.IOException;
import java.util.List;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "TerraMobile", permissions = {
        @Permission(alias = "notifications", strings = { android.Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "legacyStorage", strings = { android.Manifest.permission.WRITE_EXTERNAL_STORAGE })
})
public final class TerraMobilePlugin extends Plugin {
    private AndroidDriveStore store;
    private AndroidRclone rclone;

    @Override public void load() {
        store = new AndroidDriveStore(getContext());
        rclone = new AndroidRclone(getContext(), store);
    }

    @PluginMethod public void requestUpdateNotifications(PluginCall call) {
        if (android.os.Build.VERSION.SDK_INT < 29
                && getContext().checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("legacyStorage", call, "updatePermissionResult");
            return;
        }
        if (android.os.Build.VERSION.SDK_INT >= 33
                && getContext().checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("notifications", call, "updatePermissionResult");
            return;
        }
        resolveUpdatePermission(call);
    }

    @PermissionCallback private void updatePermissionResult(PluginCall call) {
        if (android.os.Build.VERSION.SDK_INT < 29
                && getContext().checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            call.reject("Storage permission is needed to save the update in Android Downloads.");
            return;
        }
        resolveUpdatePermission(call);
    }

    private void resolveUpdatePermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", android.os.Build.VERSION.SDK_INT < 33
                || getContext().checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        call.resolve(result);
    }

    @PluginMethod public void downloadUpdate(PluginCall call) {
        String url = call.getString("url", "");
        String version = call.getString("version", "");
        android.net.Uri uri = android.net.Uri.parse(url);
        if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost()) || uri.getPath() == null
                || !uri.getPath().startsWith("/Analoggeek/TerraDrive/releases/download/")
                || !uri.getLastPathSegment().startsWith("TerraDrive-Android-") || !uri.getPath().endsWith(".apk")
                || !version.matches("v?[0-9]+\\.[0-9]+\\.[0-9]+")) {
            call.reject("This is not a trusted TerraDrive APK download.");
            return;
        }
        try {
            android.app.DownloadManager manager = (android.app.DownloadManager) getContext().getSystemService(android.content.Context.DOWNLOAD_SERVICE);
            android.app.DownloadManager.Request request = new android.app.DownloadManager.Request(uri)
                    .setTitle("TerraDrive " + version)
                    .setDescription("Downloading update. Android will notify you when it is ready to install.")
                    .setMimeType("application/vnd.android.package-archive")
                    .setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setAllowedOverMetered(true)
                    .setAllowedOverRoaming(false)
                    .setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS,
                            "TerraDrive-update-" + version.replaceFirst("^v", "") + ".apk");
            long id = manager.enqueue(request);
            getContext().getSharedPreferences("terradrive-updates", android.content.Context.MODE_PRIVATE)
                    .edit().putLong("download_id", id).apply();
            JSObject result = new JSObject();
            result.put("downloadId", id);
            call.resolve(result);
        } catch (Exception exception) { call.reject("Could not start the Android update download."); }
    }

    @PluginMethod public void getUpdateStatus(PluginCall call) {
        long id = getContext().getSharedPreferences("terradrive-updates", android.content.Context.MODE_PRIVATE).getLong("download_id", -1);
        JSObject result = new JSObject();
        if (id < 0) { result.put("status", "idle"); call.resolve(result); return; }
        android.app.DownloadManager manager = (android.app.DownloadManager) getContext().getSystemService(android.content.Context.DOWNLOAD_SERVICE);
        android.database.Cursor cursor = manager.query(new android.app.DownloadManager.Query().setFilterById(id));
        try {
            if (cursor == null || !cursor.moveToFirst()) { result.put("status", "idle"); }
            else {
                int state = cursor.getInt(cursor.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_STATUS));
                long downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = cursor.getLong(cursor.getColumnIndexOrThrow(android.app.DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                String label = state == android.app.DownloadManager.STATUS_SUCCESSFUL ? "ready"
                        : state == android.app.DownloadManager.STATUS_FAILED ? "error"
                        : state == android.app.DownloadManager.STATUS_RUNNING || state == android.app.DownloadManager.STATUS_PENDING ? "downloading" : "paused";
                result.put("status", label); result.put("downloaded", downloaded); result.put("total", total);
            }
        } finally { if (cursor != null) cursor.close(); }
        call.resolve(result);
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

    @PluginMethod public void refreshQuota(PluginCall call) {
        String accountId = call.getString("accountId", "");
        new Thread(() -> {
            try {
                String output = rclone.run(accountId, "about", rclone.remotePath(accountId, ""));
                long total = parseQuotaBytes(output, "Total");
                long used = parseQuotaBytes(output, "Used");
                if (total <= 0L) throw new IOException("TeraBox did not return a storage limit.");
                store.setQuota(accountId, total, used);
                JSONObject account = store.find(accountId);
                JSObject response = new JSObject();
                response.put("account", AndroidDriveStore.publicAccount(account));
                call.resolve(response);
            } catch (Exception exception) { call.reject("TeraBox quota is unavailable right now. Try again later."); }
        }, "terradrive-quota").start();
    }

    private static long parseQuotaBytes(String output, String label) throws IOException {
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("(?im)^\\s*" + label + ":\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(B|KiB|MiB|GiB|TiB)\\b").matcher(output);
        if (!matcher.find()) throw new IOException("Quota field unavailable.");
        double value = Double.parseDouble(matcher.group(1));
        String unit = matcher.group(2);
        int power = unit.equals("B") ? 0 : unit.equals("KiB") ? 1 : unit.equals("MiB") ? 2 : unit.equals("GiB") ? 3 : 4;
        return (long) (value * Math.pow(1024, power));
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

    @PluginMethod public void listFiles(PluginCall call) {
        String accountId = call.getString("accountId", "");
        String folder = call.getString("path", "");
        new Thread(() -> {
            try {
                String safePath = safeCloudPath(folder);
                JSONArray entries = rclone.list(accountId, safePath);
                JSONArray result = new JSONArray();
                for (int i = 0; i < entries.length(); i++) {
                    JSONObject entry = entries.getJSONObject(i);
                    String name = entry.optString("Name", "");
                    if (name.isEmpty() || name.contains("/") || name.equals(".") || name.equals("..")) continue;
                    boolean directory = entry.optBoolean("IsDir");
                    JSONObject item = new JSONObject();
                    item.put("name", name);
                    item.put("path", safePath.isEmpty() ? name : safePath + "/" + name);
                    item.put("kind", directory ? "folder" : "file");
                    item.put("sizeBytes", directory ? 0L : Math.max(0L, entry.optLong("Size", 0L)));
                    item.put("modifiedAt", entry.optString("ModTime", ""));
                    result.put(item);
                }
                JSObject response = new JSObject();
                response.put("entries", result);
                call.resolve(response);
            } catch (Exception exception) { call.reject("Could not list this TeraBox folder. Check your connection and session."); }
        }, "terradrive-list-files").start();
    }

    @PluginMethod public void uploadFiles(PluginCall call) {
        String accountId = call.getString("accountId", "");
        String parentPath = safeCloudPath(call.getString("parentPath", ""));
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "uploadFilesResult");
    }

    @ActivityCallback private void uploadFilesResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        String accountId = call.getString("accountId", "");
        String parentPath = safeCloudPath(call.getString("parentPath", ""));
        Intent data = result.getData();
        List<Uri> selected = new java.util.ArrayList<>();
        if (data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) selected.add(data.getClipData().getItemAt(i).getUri());
        } else if (data.getData() != null) selected.add(data.getData());
        try {
            JSONArray queued = new JSONArray();
            int grantedFlags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            for (Uri uri : selected) {
                getContext().getContentResolver().takePersistableUriPermission(uri, grantedFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION);
                String name = safeCloudName(displayName(uri));
                UUID transferId = enqueueTransfer(accountId, "upload", uri.toString(), parentPath, "", name);
                JSONObject item = new JSONObject();
                item.put("id", transferId.toString());
                item.put("name", name);
                queued.put(item);
            }
            JSObject response = new JSObject();
            response.put("cancelled", false);
            response.put("queued", queued);
            call.resolve(response);
        } catch (Exception exception) {
            call.reject(exception.getMessage() == null ? "Could not queue this upload. Select a source that supports persistent access." : exception.getMessage());
        }
    }

    @PluginMethod public void downloadFile(PluginCall call) {
        String path = safeCloudPath(call.getString("path", ""));
        if (path.isEmpty()) { call.reject("Choose a file to download."); return; }
        String suggested = path.substring(path.lastIndexOf('/') + 1);
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeTypeForName(suggested));
        intent.putExtra(Intent.EXTRA_TITLE, suggested);\n        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "downloadFileResult");
    }

    @ActivityCallback private void downloadFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        String accountId = call.getString("accountId", "");
        String path = safeCloudPath(call.getString("path", ""));
        Uri destination = result.getData().getData();
        try {
            int grantedFlags = result.getData().getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getContext().getContentResolver().takePersistableUriPermission(destination, grantedFlags);
            UUID transferId = enqueueTransfer(accountId, "download", destination.toString(), "", path, path.substring(path.lastIndexOf("/") + 1));
            JSObject response = new JSObject();
            response.put("cancelled", false);
            response.put("transferId", transferId.toString());
            response.put("name", path.substring(path.lastIndexOf('/') + 1));
            call.resolve(response);
        } catch (Exception exception) {
            call.reject("Could not queue this download. Choose a destination that supports persistent document access.");
        }
    }


    private UUID enqueueTransfer(String accountId, String direction, String uri, String parentPath, String cloudPath, String fileName) {
        Data input = new Data.Builder()
                .putString(TerraTransferWorker.KEY_ACCOUNT, accountId)
                .putString(TerraTransferWorker.KEY_DIRECTION, direction)
                .putString(TerraTransferWorker.KEY_URI, uri)
                .putString(TerraTransferWorker.KEY_PARENT, parentPath)
                .putString(TerraTransferWorker.KEY_PATH, cloudPath)
                .putString(TerraTransferWorker.KEY_NAME, fileName)
                .build();
        Constraints constraints = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(TerraTransferWorker.class)
                .setInputData(input)
                .setConstraints(constraints)
                .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .addTag(TerraTransferWorker.TAG)
                .build();
        WorkManager.getInstance(getContext()).enqueueUniqueWork("terradrive-transfer-" + request.getId(), ExistingWorkPolicy.KEEP, request);
        return request.getId();
    }

    @PluginMethod public void listTransfers(PluginCall call) {
        new Thread(() -> {
            try {
                java.util.List<WorkInfo> infos = WorkManager.getInstance(getContext())
                        .getWorkInfosByTag(TerraTransferWorker.TAG).get(10, TimeUnit.SECONDS);
                JSONArray transfers = new JSONArray();
                for (WorkInfo info : infos) {
                    JSONObject item = new JSONObject();
                    item.put("id", info.getId().toString());
                    item.put("state", info.getState().name().toLowerCase(java.util.Locale.ROOT));
                    item.put("direction", info.getInputData().getString(TerraTransferWorker.KEY_DIRECTION));
                    item.put("accountId", info.getInputData().getString(TerraTransferWorker.KEY_ACCOUNT));
                    item.put("cloudPath", info.getInputData().getString(TerraTransferWorker.KEY_PATH));
                    item.put("name", info.getInputData().getString(TerraTransferWorker.KEY_NAME));
                    item.put("completed", info.getProgress().getInt("completed", 0));
                    item.put("total", info.getProgress().getInt("total", 1));
                    item.put("bytesDone", info.getProgress().getLong("bytesDone", 0L));
                    item.put("bytesTotal", info.getProgress().getLong("bytesTotal", 0L));
                    item.put("current", info.getProgress().getString("current"));
                    item.put("error", info.getOutputData().getString("error"));
                    transfers.put(item);
                }
                JSObject response = new JSObject();
                response.put("transfers", transfers);
                call.resolve(response);
            } catch (Exception exception) { call.reject("Could not read the transfer queue."); }
        }, "terradrive-transfer-list").start();
    }

    @PluginMethod public void cancelTransfer(PluginCall call) {
        String id = call.getString("transferId", "");
        try {
            WorkManager.getInstance(getContext()).cancelWorkById(UUID.fromString(id));
            call.resolve();
        } catch (Exception exception) { call.reject("Could not cancel this transfer."); }
    }

    @PluginMethod public void retryTransfer(PluginCall call) {
        String id = call.getString("transferId", "");
        new Thread(() -> {
            try {
                WorkInfo previous = WorkManager.getInstance(getContext()).getWorkInfoById(UUID.fromString(id)).get(10, TimeUnit.SECONDS);
                if (previous == null || previous.getState() != WorkInfo.State.FAILED) {
                    call.reject("Only a failed transfer can be retried.");
                    return;
                }
                Data input = previous.getInputData();
                OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(TerraTransferWorker.class)
                        .setInputData(input)
                        .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                        .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                        .addTag(TerraTransferWorker.TAG)
                        .build();
                WorkManager.getInstance(getContext()).enqueueUniqueWork("terradrive-transfer-" + request.getId(), ExistingWorkPolicy.KEEP, request);
                JSObject response = new JSObject();
                response.put("transferId", request.getId().toString());
                call.resolve(response);
            } catch (Exception exception) { call.reject("Could not retry this transfer. The selected file may need to be chosen again."); }
        }, "terradrive-transfer-retry").start();
    }

    private String displayName(Uri uri) throws IOException {
        try (Cursor cursor = getContext().getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) return cursor.getString(index);
            }
        }
        String name = uri.getLastPathSegment();
        return name == null ? "upload.bin" : name;
    }

    private long copyUriToFile(Uri uri, File destination) throws IOException {
        long total = 0;
        try (java.io.InputStream input = getContext().getContentResolver().openInputStream(uri);
             java.io.OutputStream output = new java.io.FileOutputStream(destination)) {
            if (input == null) throw new IOException("Android could not read the selected file.");
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) {
                total += count;
                if (total > 4L * 1024L * 1024L * 1024L) throw new IOException("Files larger than 4 GiB are not supported yet.");
                output.write(buffer, 0, count);
            }
        }
        return total;
    }

    private static String mimeTypeForName(String name) {
        String extension = android.webkit.MimeTypeMap.getFileExtensionFromUrl(name);
        String mime = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
        return mime == null ? "application/octet-stream" : mime;
    }

    @PluginMethod public void createFolder(PluginCall call) {
        String accountId = call.getString("accountId", "");
        String parent = call.getString("parentPath", "");
        String name = safeCloudName(call.getString("name", ""));
        runFileCommand(call, accountId, () -> rclone.run(accountId, "mkdir", rclone.remotePath(accountId, joinCloudPath(parent, name))));
    }

    @PluginMethod public void renameFile(PluginCall call) {
        String accountId = call.getString("accountId", "");
        String source = safeCloudPath(call.getString("path", ""));
        String name = safeCloudName(call.getString("name", ""));
        if (source.isEmpty()) { call.reject("Cannot rename an account root."); return; }
        String parent = source.contains("/") ? source.substring(0, source.lastIndexOf('/')) : "";
        String destination = joinCloudPath(parent, name);
        runFileCommand(call, accountId, () -> {
            ensureRemoteMissing(accountId, destination);
            return rclone.run(accountId, "moveto", rclone.remotePath(accountId, source), rclone.remotePath(accountId, destination));
        });
    }

    @PluginMethod public void moveFile(PluginCall call) {
        String accountId = call.getString("accountId", "");
        String source = safeCloudPath(call.getString("path", ""));
        String destinationFolder = safeCloudPath(call.getString("destinationFolder", ""));
        if (source.isEmpty()) { call.reject("Cannot move an account root."); return; }
        String name = source.substring(source.lastIndexOf('/') + 1);
        String destination = joinCloudPath(destinationFolder, name);
        if (destination.equals(source) || destination.startsWith(source + "/")) { call.reject("A folder cannot be moved inside itself."); return; }
        runFileCommand(call, accountId, () -> {
            ensureRemoteMissing(accountId, destination);
            return rclone.run(accountId, "moveto", rclone.remotePath(accountId, source), rclone.remotePath(accountId, destination));
        });
    }

    @PluginMethod public void copyFile(PluginCall call) {
        String accountId = call.getString("accountId", "");
        String source = safeCloudPath(call.getString("path", ""));
        String destinationFolder = safeCloudPath(call.getString("destinationFolder", ""));
        if (source.isEmpty()) { call.reject("Cannot copy an account root."); return; }
        String name = source.substring(source.lastIndexOf('/') + 1);
        String destination = joinCloudPath(destinationFolder, name);
        if (destination.equals(source) || destination.startsWith(source + "/")) { call.reject("A folder cannot be copied inside itself."); return; }
        new Thread(() -> {
            try {
                JSONObject entry = findAndroidEntry(accountId, source);
                ensureAndroidCopyWithinLimit(accountId, source, entry);
                ensureRemoteMissing(accountId, destination);
                String operation = entry.optBoolean("IsDir") ? "copy" : "copyto";
                rclone.runTransfer(accountId, operation, rclone.remotePath(accountId, source), rclone.remotePath(accountId, destination));
                call.resolve();
            } catch (Exception exception) { call.reject("Could not copy this TeraBox item."); }
        }, "terradrive-copy-file").start();
    }

    @PluginMethod public void deleteFile(PluginCall call) {
        String accountId = call.getString("accountId", "");
        String source = safeCloudPath(call.getString("path", ""));
        if (source.isEmpty()) { call.reject("Cannot delete an account root."); return; }
        new Thread(() -> {
            try {
                JSONObject entry = findAndroidEntry(accountId, source);
                rclone.run(accountId, entry.optBoolean("IsDir") ? "purge" : "deletefile", rclone.remotePath(accountId, source));
                call.resolve();
            } catch (Exception exception) { call.reject("Could not delete this TeraBox item."); }
        }, "terradrive-delete-file").start();
    }

    private interface AndroidFileCommand { String run() throws Exception; }

    private void runFileCommand(PluginCall call, String accountId, AndroidFileCommand command) {
        new Thread(() -> {
            try { command.run(); call.resolve(); }
            catch (Exception exception) { call.reject("The TeraBox file operation failed. Check the session and network."); }
        }, "terradrive-file-command").start();
    }

    private void ensureRemoteMissing(String accountId, String path) throws Exception {
        String parent = path.contains("/") ? path.substring(0, path.lastIndexOf('/')) : "";
        String name = path.substring(path.lastIndexOf('/') + 1);
        JSONArray siblings = rclone.list(accountId, parent);
        for (int i = 0; i < siblings.length(); i++) {
            if (name.equals(siblings.getJSONObject(i).optString("Name"))) {
                throw new IOException("An item with this name already exists in the destination folder.");
            }
        }
    }

    private void ensureAndroidCopyWithinLimit(String accountId, String path, JSONObject entry) throws Exception {
        if (!entry.optBoolean("IsDir")) {
            if (entry.optLong("Size", 0L) > 4L * 1024L * 1024L * 1024L) throw new IOException("Files larger than 4 GiB cannot be copied yet.");
            return;
        }
        JSONArray children = rclone.list(accountId, path);
        for (int i = 0; i < children.length(); i++) {
            JSONObject child = children.getJSONObject(i);
            String name = child.optString("Name", "");
            if (name.isEmpty() || name.contains("/") || name.equals(".") || name.equals("..")) continue;
            ensureAndroidCopyWithinLimit(accountId, path + "/" + name, child);
        }
    }

    private JSONObject findAndroidEntry(String accountId, String path) throws Exception {
        String parent = path.contains("/") ? path.substring(0, path.lastIndexOf('/')) : "";
        String name = path.substring(path.lastIndexOf('/') + 1);
        JSONArray entries = rclone.list(accountId, parent);
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.getJSONObject(i);
            if (name.equals(entry.optString("Name"))) return entry;
        }
        throw new IllegalArgumentException("Cloud item no longer exists.");
    }

    private static String safeCloudPath(String value) {
        String path = value == null ? "" : value.replace('\\', '/').replaceAll("^/+|/+$", "");
        if (path.indexOf('\0') >= 0 || path.equals("..") || path.startsWith("../") || path.contains("/../") || path.endsWith("/..")) {
            throw new IllegalArgumentException("Invalid cloud path.");
        }
        return path;
    }

    private static String safeCloudName(String value) {
        String name = value == null ? "" : value.trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..") || name.contains("/") || name.contains("\\") || name.indexOf('\0') >= 0) {
            throw new IllegalArgumentException("Enter a valid file or folder name.");
        }
        return name;
    }

    private static String joinCloudPath(String parent, String name) {
        String safeParent = safeCloudPath(parent);
        return safeParent.isEmpty() ? name : safeParent + "/" + name;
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

    @PluginMethod public void setDisplayName(PluginCall call) {
        String id = call.getString("accountId", "");
        String displayName = call.getString("displayName", "");
        try {
            store.setDisplayName(id, displayName);
            TerraDocumentsProvider.notifyRoots(getContext());
            call.resolve();
        } catch (Exception exception) { reject(call, exception.getMessage()); }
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
