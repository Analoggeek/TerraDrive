package com.terradrive.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Data;
import androidx.work.ForegroundInfo;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.util.concurrent.TimeUnit;

/** Durable, OS-managed single-file upload/download worker. */
public final class TerraTransferWorker extends Worker {
    static final String TAG = "terradrive-transfer";
    static final String KEY_ACCOUNT = "accountId";
    static final String KEY_DIRECTION = "direction";
    static final String KEY_URI = "uri";
    static final String KEY_PARENT = "parentPath";
    static final String KEY_PATH = "cloudPath";
    static final String KEY_NAME = "fileName";
    static final String CHANNEL_ID = "terradrive-transfers";
    private static final long MAX_FILE_BYTES = 4L * 1024L * 1024L * 1024L;

    private final AndroidDriveStore store;
    private final AndroidRclone rclone;

    public TerraTransferWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
        store = new AndroidDriveStore(context);
        rclone = new AndroidRclone(context, store);
    }

    @NonNull @Override public Result doWork() {
        String accountId = getInputData().getString(KEY_ACCOUNT);
        String direction = getInputData().getString(KEY_DIRECTION);
        String uriValue = getInputData().getString(KEY_URI);
        if (accountId == null || direction == null || uriValue == null) return Result.failure();
        File temp = null;
        try {
            setForeground(createForegroundInfo(direction, "Preparing transfer…"));
            Uri uri = Uri.parse(uriValue);
            if ("upload".equals(direction)) {
                String parent = safePath(getInputData().getString(KEY_PARENT));
                String name = safeName(displayName(uri));
                temp = File.createTempFile("terradrive-upload-", ".part", getApplicationContext().getCacheDir());
                long bytes = copyUriToFile(uri, temp);
                if (bytes > MAX_FILE_BYTES) throw new IOException("Files larger than 4 GiB are not supported yet.");
                String destination = parent.isEmpty() ? name : parent + "/" + name;
                ensureRemoteMissing(accountId, destination);
                setProgressAsync(new Data.Builder().putInt("completed", 0).putInt("total", 1).putString("current", name).build());
                setForeground(createForegroundInfo(direction, "Uploading " + name));
                rclone.runTransfer(accountId, (done, total) -> setProgressAsync(new Data.Builder()
                        .putLong("bytesDone", done).putLong("bytesTotal", total)
                        .putString("current", name).build()),
                        "copyto", temp.getAbsolutePath(), rclone.remotePath(accountId, destination));
                setProgressAsync(new Data.Builder().putInt("completed", 1).putInt("total", 1).putString("current", name).build());
            } else if ("download".equals(direction)) {
                String cloudPath = safePath(getInputData().getString(KEY_PATH));
                if (cloudPath.isEmpty()) throw new IOException("The selected cloud path is invalid.");
                String name = cloudPath.substring(cloudPath.lastIndexOf('/') + 1);
                temp = File.createTempFile("terradrive-download-", ".part", getApplicationContext().getCacheDir());
                setProgressAsync(new Data.Builder().putInt("completed", 0).putInt("total", 1).putString("current", name).build());
                setForeground(createForegroundInfo(direction, "Downloading " + name));
                rclone.runTransfer(accountId, (done, total) -> setProgressAsync(new Data.Builder()
                        .putLong("bytesDone", done).putLong("bytesTotal", total)
                        .putString("current", name).build()),
                        "copyto", rclone.remotePath(accountId, cloudPath), temp.getAbsolutePath());
                if (temp.length() > MAX_FILE_BYTES) throw new IOException("Files larger than 4 GiB are not supported yet.");
                try (InputStream input = new java.io.FileInputStream(temp);
                     OutputStream output = getApplicationContext().getContentResolver().openOutputStream(uri, "w")) {
                    if (output == null) throw new IOException("Android could not open the selected destination.");
                    byte[] buffer = new byte[64 * 1024];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (isStopped()) throw new IOException("Transfer cancelled.");
                        output.write(buffer, 0, count);
                    }
                    output.flush();
                }
                setProgressAsync(new Data.Builder().putInt("completed", 1).putInt("total", 1).putString("current", name).build());
            } else {
                return Result.failure();
            }
            return Result.success(new Data.Builder().putString("direction", direction).putString("status", "completed").build());
        } catch (Exception exception) {
            if (isStopped()) return Result.failure();
            if (getRunAttemptCount() < 2) return Result.retry();
            return Result.failure(new Data.Builder().putString("error", safeError(exception)).build());
        } finally {
            if (temp != null && temp.exists()) temp.delete();
        }
    }

    @NonNull @Override public ForegroundInfo getForegroundInfo() {
        String direction = getInputData().getString(KEY_DIRECTION);
        return createForegroundInfo(direction == null ? "transfer" : direction, "Working in the background…");
    }

    private ForegroundInfo createForegroundInfo(String direction, String message) {
        Context context = getApplicationContext();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "TerraDrive transfers", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Progress and status for cloud file transfers.");
            manager.createNotificationChannel(channel);
        }
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        PendingIntent pending = launch == null ? null : PendingIntent.getActivity(context, 0, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        String title = "upload".equals(direction) ? "Uploading to TerraDrive" : "Downloading from TerraDrive";
        Notification notification = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(com.terradrive.mobile.R.drawable.ic_stat_transfer)
                .setContentTitle(title)
                .setContentText(message)
                .setContentIntent(pending)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
        int id = (int) (getId().getMostSignificantBits() & 0x7fffffff);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            return new ForegroundInfo(id, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        }
        return new ForegroundInfo(id, notification);
    }

    private String displayName(Uri uri) throws IOException {
        try (android.database.Cursor cursor = getApplicationContext().getContentResolver().query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) return cursor.getString(index);
            }
        }
        String value = uri.getLastPathSegment();
        return value == null ? "upload.bin" : value;
    }

    private long copyUriToFile(Uri uri, File destination) throws IOException {
        long total = 0;
        try (InputStream input = getApplicationContext().getContentResolver().openInputStream(uri);
             OutputStream output = new FileOutputStream(destination)) {
            if (input == null) throw new IOException("Android can no longer access the selected file. Select it again.");
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (isStopped()) throw new IOException("Transfer cancelled.");
                total += count;
                if (total > MAX_FILE_BYTES) throw new IOException("Files larger than 4 GiB are not supported yet.");
                output.write(buffer, 0, count);
            }
        }
        return total;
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

    private static String safePath(String value) throws IOException {
        String path = value == null ? "" : value.replace('\\', '/').replaceAll("^/+|/+$", "");
        if (path.indexOf('\0') >= 0 || path.equals("..") || path.startsWith("../") || path.contains("/../") || path.endsWith("/..")) {
            throw new IOException("Invalid cloud path.");
        }
        return path;
    }

    private static String safeName(String value) throws IOException {
        String name = value == null ? "" : value.trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..") || name.contains("/") || name.contains("\\") || name.indexOf('\0') >= 0) {
            throw new IOException("The selected file has an invalid name.");
        }
        return name;
    }

    private static String safeError(Exception exception) {
        String message = exception.getMessage();
        if (message == null || message.trim().isEmpty()) return "Transfer failed. Check your connection and retry.";
        return message.length() > 220 ? message.substring(0, 220) : message;
    }
}
