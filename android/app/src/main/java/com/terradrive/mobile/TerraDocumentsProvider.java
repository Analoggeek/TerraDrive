package com.terradrive.mobile;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.provider.DocumentsProvider;
import android.webkit.MimeTypeMap;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Android Storage Access Framework provider exposing each saved TeraBox account as a Files root. */
public final class TerraDocumentsProvider extends DocumentsProvider {
    static final String AUTHORITY = "com.terradrive.mobile.documents";
    private static final long MAX_UPLOAD_BYTES = 4L * 1024L * 1024L * 1024L;
    private static final String[] ROOT_COLUMNS = {
            DocumentsContract.Root.COLUMN_ROOT_ID,
            DocumentsContract.Root.COLUMN_DOCUMENT_ID,
            DocumentsContract.Root.COLUMN_TITLE,
            DocumentsContract.Root.COLUMN_FLAGS,
            DocumentsContract.Root.COLUMN_ICON,
            DocumentsContract.Root.COLUMN_SUMMARY,
            DocumentsContract.Root.COLUMN_AVAILABLE_BYTES,
            DocumentsContract.Root.COLUMN_MIME_TYPES
    };
    private static final String[] DOCUMENT_COLUMNS = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_FLAGS,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
    };

    private AndroidDriveStore store;
    private AndroidRclone rclone;
    private HandlerThread transferThread;
    private Handler transferHandler;

    @Override public boolean onCreate() {
        Context context = getContext();
        if (context == null) return false;
        store = new AndroidDriveStore(context);
        rclone = new AndroidRclone(context, store);
        transferThread = new HandlerThread("terradrive-document-transfers");
        transferThread.start();
        transferHandler = new Handler(transferThread.getLooper());
        return true;
    }

    static void notifyRoots(Context context) {
        Uri uri = DocumentsContract.buildRootsUri(AUTHORITY);
        context.getContentResolver().notifyChange(uri, null);
    }

    @Override public Cursor queryRoots(String[] projection) {
        MatrixCursor cursor = new MatrixCursor(projection == null ? ROOT_COLUMNS : projection);
        try {
            for (JSONObject account : store.list()) {
                if (!account.optBoolean("mounted", true)) continue;
                String id = account.getString("id");
                MatrixCursor.RowBuilder row = cursor.newRow();
                row.add(DocumentsContract.Root.COLUMN_ROOT_ID, id);
                row.add(DocumentsContract.Root.COLUMN_DOCUMENT_ID, encodeId(id, ""));
                row.add(DocumentsContract.Root.COLUMN_TITLE, "TerraDrive · " + account.optString("displayName", account.optString("email", "TeraBox")));
                row.add(DocumentsContract.Root.COLUMN_FLAGS,
                        DocumentsContract.Root.FLAG_SUPPORTS_CREATE
                                | DocumentsContract.Root.FLAG_SUPPORTS_IS_CHILD);
                row.add(DocumentsContract.Root.COLUMN_ICON, com.terradrive.mobile.R.mipmap.ic_launcher);
                row.add(DocumentsContract.Root.COLUMN_SUMMARY, "Private TeraBox session · Android Files");
                row.add(DocumentsContract.Root.COLUMN_AVAILABLE_BYTES, -1L);
                row.add(DocumentsContract.Root.COLUMN_MIME_TYPES, "*/*");
            }
        } catch (Exception ignored) { }
        return cursor;
    }

    @Override public Cursor queryDocument(String documentId, String[] projection) throws FileNotFoundException {
        DocId id = decodeId(documentId);
        MatrixCursor cursor = new MatrixCursor(projection == null ? DOCUMENT_COLUMNS : projection);
        try {
            JSONObject account = requireAccount(id.accountId);
            if (id.path.isEmpty()) {
                addDocumentRow(cursor, documentId, account.optString("displayName", account.optString("email", "TeraBox")),
                        DocumentsContract.Document.MIME_TYPE_DIR,
                        DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE,
                        0L, System.currentTimeMillis());
                return cursor;
            }
            JSONObject entry = findEntry(id.accountId, id.path);
            addEntryRow(cursor, id.accountId, id.path, entry);
            return cursor;
        } catch (Exception exception) {
            throw asFileNotFound("Could not read this TeraBox item.", exception);
        }
    }

    @Override public Cursor queryChildDocuments(String parentDocumentId, String[] projection, String sortOrder) throws FileNotFoundException {
        DocId parent = decodeId(parentDocumentId);
        MatrixCursor cursor = new MatrixCursor(projection == null ? DOCUMENT_COLUMNS : projection);
        try {
            requireAccount(parent.accountId);
            JSONArray children = rclone.list(parent.accountId, parent.path);
            List<JSONObject> sorted = new ArrayList<>();
            for (int i = 0; i < children.length(); i++) sorted.add(children.getJSONObject(i));
            sorted.sort((a, b) -> Boolean.compare(b.optBoolean("IsDir"), a.optBoolean("IsDir")));
            for (JSONObject entry : sorted) {
                String name = entry.optString("Name", "");
                if (name.isEmpty() || name.contains("/") || name.equals(".") || name.equals("..")) continue;
                String childPath = parent.path.isEmpty() ? name : parent.path + "/" + name;
                addEntryRow(cursor, parent.accountId, childPath, entry);
            }
            return cursor;
        } catch (Exception exception) {
            throw asFileNotFound("Could not list this TeraBox folder. Check your connection and session.", exception);
        }
    }

    @Override public String createDocument(String parentDocumentId, String mimeType, String displayName) throws FileNotFoundException {
        DocId parent = decodeId(parentDocumentId);
        String name = safeName(displayName);
        String path = parent.path.isEmpty() ? name : parent.path + "/" + name;
        try {
            requireAccount(parent.accountId);
            if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mimeType)) {
                rclone.run(parent.accountId, "mkdir", rclone.remotePath(parent.accountId, path));
            } else {
                rclone.run(parent.accountId, "touch", rclone.remotePath(parent.accountId, path));
            }
            notifyDocumentChanges(parent.accountId, parent.path);
            return encodeId(parent.accountId, path);
        } catch (Exception exception) {
            throw asFileNotFound("Could not create this item in TeraBox.", exception);
        }
    }

    @Override public void deleteDocument(String documentId) throws FileNotFoundException {
        DocId id = decodeId(documentId);
        if (id.path.isEmpty()) throw new FileNotFoundException("Cannot delete an account root.");
        String parent = parentPath(id.path);
        try {
            JSONObject entry = findEntry(id.accountId, id.path);
            if (entry.optBoolean("IsDir")) rclone.run(id.accountId, "purge", rclone.remotePath(id.accountId, id.path));
            else rclone.run(id.accountId, "deletefile", rclone.remotePath(id.accountId, id.path));
            notifyDocumentChanges(id.accountId, parent);
        } catch (Exception exception) {
            throw asFileNotFound("Could not delete this TeraBox item.", exception);
        }
    }

    @Override public String renameDocument(String documentId, String displayName) throws FileNotFoundException {
        DocId id = decodeId(documentId);
        if (id.path.isEmpty()) throw new FileNotFoundException("Cannot rename an account root.");
        String newPath = parentPath(id.path).isEmpty() ? safeName(displayName) : parentPath(id.path) + "/" + safeName(displayName);
        try {
            rclone.run(id.accountId, "moveto", rclone.remotePath(id.accountId, id.path), rclone.remotePath(id.accountId, newPath));
            notifyDocumentChanges(id.accountId, parentPath(id.path));
            return encodeId(id.accountId, newPath);
        } catch (Exception exception) {
            throw asFileNotFound("Could not rename this TeraBox item.", exception);
        }
    }

    @Override public String copyDocument(String sourceDocumentId, String targetParentDocumentId) throws FileNotFoundException {
        DocId source = decodeId(sourceDocumentId);
        DocId targetParent = decodeId(targetParentDocumentId);
        if (source.path.isEmpty() || !source.accountId.equals(targetParent.accountId)) {
            throw new FileNotFoundException("Copying account roots or copying between accounts is not supported.");
        }
        String originalName = source.path.substring(source.path.lastIndexOf('/') + 1);
        try {
            requireAccount(source.accountId);
            JSONObject entry = findEntry(source.accountId, source.path);
            ensureCopyWithinLimit(source.accountId, source.path, entry);
            JSONArray siblings = rclone.list(source.accountId, targetParent.path);
            String name = availableCopyName(siblings, originalName, entry.optBoolean("IsDir"));
            String targetPath = targetParent.path.isEmpty() ? name : targetParent.path + "/" + name;
            String sourceRemote = rclone.remotePath(source.accountId, source.path);
            String targetRemote = rclone.remotePath(source.accountId, targetPath);
            if (entry.optBoolean("IsDir")) rclone.run(source.accountId, "copy", sourceRemote, targetRemote);
            else rclone.run(source.accountId, "copyto", sourceRemote, targetRemote);
            notifyDocumentChanges(source.accountId, targetParent.path);
            return encodeId(source.accountId, targetPath);
        } catch (Exception exception) {
            throw asFileNotFound("Could not copy this TeraBox item. Files over 4 GiB are blocked before copying.", exception);
        }
    }

    private String availableCopyName(JSONArray siblings, String originalName, boolean directory) throws Exception {
        boolean occupied = false;
        for (int i = 0; i < siblings.length(); i++) {
            if (originalName.equals(siblings.getJSONObject(i).optString("Name"))) { occupied = true; break; }
        }
        if (!occupied) return originalName;
        int dot = directory ? -1 : originalName.lastIndexOf('.');
        String extension = dot > 0 ? originalName.substring(dot) : "";
        String stem = extension.isEmpty() ? originalName : originalName.substring(0, dot);
        for (int number = 1; number <= 999; number++) {
            String suffix = number == 1 ? " (copy)" : " (copy " + number + ")";
            String candidate = stem + suffix + extension;
            boolean candidateExists = false;
            for (int i = 0; i < siblings.length(); i++) {
                if (candidate.equals(siblings.getJSONObject(i).optString("Name"))) { candidateExists = true; break; }
            }
            if (!candidateExists) return candidate;
        }
        throw new IOException("Could not choose a free name for the copy.");
    }

    private void ensureCopyWithinLimit(String accountId, String path, JSONObject entry) throws Exception {
        if (!entry.optBoolean("IsDir")) {
            if (entry.optLong("Size", 0L) > MAX_UPLOAD_BYTES) throw new IOException("This file is larger than the 4 GiB per-file limit.");
            return;
        }
        JSONArray children = rclone.list(accountId, path);
        for (int i = 0; i < children.length(); i++) {
            JSONObject child = children.getJSONObject(i);
            String childName = child.optString("Name", "");
            if (childName.isEmpty() || childName.contains("/") || childName.equals(".") || childName.equals("..")) continue;
            String childPath = path + "/" + childName;
            ensureCopyWithinLimit(accountId, childPath, child);
        }
    }

    @Override public String moveDocument(String sourceDocumentId, String sourceParentDocumentId, String targetParentDocumentId) throws FileNotFoundException {
        DocId source = decodeId(sourceDocumentId);
        DocId oldParent = decodeId(sourceParentDocumentId);
        DocId newParent = decodeId(targetParentDocumentId);
        if (!source.accountId.equals(oldParent.accountId) || !source.accountId.equals(newParent.accountId)) {
            throw new FileNotFoundException("Moving between different TeraBox accounts is not supported.");
        }
        String name = source.path.substring(source.path.lastIndexOf('/') + 1);
        String targetPath = newParent.path.isEmpty() ? name : newParent.path + "/" + name;
        try {
            rclone.run(source.accountId, "moveto", rclone.remotePath(source.accountId, source.path), rclone.remotePath(source.accountId, targetPath));
            notifyDocumentChanges(source.accountId, oldParent.path);
            notifyDocumentChanges(source.accountId, newParent.path);
            return encodeId(source.accountId, targetPath);
        } catch (Exception exception) {
            throw asFileNotFound("Could not move this TeraBox item.", exception);
        }
    }

    @Override public ParcelFileDescriptor openDocument(String documentId, String mode, android.os.CancellationSignal signal) throws FileNotFoundException {
        DocId id = decodeId(documentId);
        if (id.path.isEmpty()) throw new FileNotFoundException("A folder cannot be opened as a file.");
        try {
            requireAccount(id.accountId);
            File local = File.createTempFile("td-file-", ".cache", getContext().getCacheDir());
            boolean writable = mode != null && mode.contains("w");
            if (!writable || (mode.contains("+") && !mode.contains("t"))) {
                rclone.run(id.accountId, "copyto", rclone.remotePath(id.accountId, id.path), local.getAbsolutePath());
            }
            if (!writable) {
                return ParcelFileDescriptor.open(local, ParcelFileDescriptor.MODE_READ_ONLY,
                        transferHandler, descriptor -> local.delete());
            }
            int flags = (mode.contains("+") ? ParcelFileDescriptor.MODE_READ_WRITE : ParcelFileDescriptor.MODE_WRITE_ONLY) | ParcelFileDescriptor.MODE_CREATE;
            if (mode.contains("a")) flags |= ParcelFileDescriptor.MODE_APPEND;
            else if (!mode.contains("+") || mode.contains("t")) flags |= ParcelFileDescriptor.MODE_TRUNCATE;
            return ParcelFileDescriptor.open(local, flags, transferHandler, descriptor -> {
                try {
                    if (local.length() > MAX_UPLOAD_BYTES) {
                        showUploadLimitNotice();
                        return;
                    }
                    rclone.run(id.accountId, "copyto", local.getAbsolutePath(), rclone.remotePath(id.accountId, id.path));
                    notifyDocumentChanges(id.accountId, parentPath(id.path));
                } catch (Exception exception) {
                    android.util.Log.e("TerraDrive", "Upload to TeraBox failed; check the saved session and network.");
                } finally {
                    local.delete();
                }
            });
        } catch (Exception exception) {
            throw asFileNotFound("Could not open this TeraBox file.", exception);
        }
    }

    private void showUploadLimitNotice() {
        Context context = getContext();
        if (context == null) return;
        new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(context,
                "Upload blocked: TerraDrive limits individual files to 4 GiB. Split this file into smaller parts.",
                Toast.LENGTH_LONG).show());
    }

    @Override public boolean isChildDocument(String parentDocumentId, String documentId) {
        try {
            DocId parent = decodeId(parentDocumentId);
            DocId child = decodeId(documentId);
            return parent.accountId.equals(child.accountId)
                    && (parent.path.isEmpty() || child.path.startsWith(parent.path + "/"));
        } catch (RuntimeException exception) { return false; }
    }

    private JSONObject findEntry(String accountId, String path) throws Exception {
        String parent = parentPath(path);
        String name = path.substring(path.lastIndexOf('/') + 1);
        JSONArray children = rclone.list(accountId, parent);
        for (int i = 0; i < children.length(); i++) {
            JSONObject entry = children.getJSONObject(i);
            if (name.equals(entry.optString("Name"))) return entry;
        }
        throw new FileNotFoundException("Cloud item no longer exists.");
    }

    private JSONObject requireAccount(String accountId) throws Exception {
        JSONObject account = store.find(accountId);
        if (account == null || !account.optBoolean("mounted", true)) throw new FileNotFoundException("This TeraBox account is not mounted.");
        return account;
    }

    private void addEntryRow(MatrixCursor cursor, String accountId, String path, JSONObject entry) throws Exception {
        String name = entry.optString("Name", path.substring(path.lastIndexOf('/') + 1));
        boolean directory = entry.optBoolean("IsDir");
        int flags = DocumentsContract.Document.FLAG_SUPPORTS_DELETE
                | DocumentsContract.Document.FLAG_SUPPORTS_RENAME
                | DocumentsContract.Document.FLAG_SUPPORTS_COPY;
        if (directory) flags |= DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE;
        else flags |= DocumentsContract.Document.FLAG_SUPPORTS_WRITE;
        addDocumentRow(cursor, encodeId(accountId, path), name,
                directory ? DocumentsContract.Document.MIME_TYPE_DIR : mimeType(name), flags,
                Math.max(0L, entry.optLong("Size", 0L)), modifiedAt(entry.optString("ModTime")));
    }

    private void addDocumentRow(MatrixCursor cursor, String id, String name, String mimeType, int flags, long size, long modified) {
        MatrixCursor.RowBuilder row = cursor.newRow();
        row.add(DocumentsContract.Document.COLUMN_DOCUMENT_ID, id);
        row.add(DocumentsContract.Document.COLUMN_DISPLAY_NAME, name);
        row.add(DocumentsContract.Document.COLUMN_MIME_TYPE, mimeType);
        row.add(DocumentsContract.Document.COLUMN_FLAGS, flags);
        row.add(DocumentsContract.Document.COLUMN_SIZE, size);
        row.add(DocumentsContract.Document.COLUMN_LAST_MODIFIED, modified);
    }

    private void notifyDocumentChanges(String accountId, String parentPath) {
        try {
            Uri uri = DocumentsContract.buildChildDocumentsUri(AUTHORITY, encodeId(accountId, parentPath));
            getContext().getContentResolver().notifyChange(uri, null);
        } catch (Exception ignored) { }
    }

    private static String safeName(String value) throws FileNotFoundException {
        if (value == null) throw new FileNotFoundException("A name is required.");
        String name = value.trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..") || name.contains("/") || name.contains("\\") || name.indexOf('\0') >= 0) {
            throw new FileNotFoundException("Use a file or folder name without path separators.");
        }
        return name;
    }

    private static String mimeType(String name) {
        int dot = name.lastIndexOf('.');
        if (dot >= 0 && dot < name.length() - 1) {
            String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT));
            if (type != null) return type;
        }
        return "application/octet-stream";
    }

    private static long modifiedAt(String value) {
        try {
            java.text.SimpleDateFormat format = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            format.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            return format.parse(value).getTime();
        } catch (Exception ignored) { return 0L; }
    }

    private static String parentPath(String path) {
        int slash = path.lastIndexOf('/');
        return slash < 0 ? "" : path.substring(0, slash);
    }

    private static String encodeId(String accountId, String path) {
        String raw = accountId + "\n" + path;
        return android.util.Base64.encodeToString(raw.getBytes(StandardCharsets.UTF_8),
                android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING);
    }

    private static DocId decodeId(String documentId) {
        try {
            String raw = new String(android.util.Base64.decode(documentId,
                    android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING), StandardCharsets.UTF_8);
            int split = raw.indexOf('\n');
            if (split <= 0) throw new IllegalArgumentException("Malformed document reference.");
            String path = raw.substring(split + 1).replace('\\', '/').replaceAll("^/+|/+$", "");
            if (path.equals("..") || path.startsWith("../") || path.contains("/../") || path.endsWith("/..")) throw new IllegalArgumentException("Invalid cloud path.");
            return new DocId(raw.substring(0, split), path);
        } catch (RuntimeException exception) { throw new IllegalArgumentException("Invalid Android file reference."); }
    }

    private static FileNotFoundException asFileNotFound(String message, Exception cause) {
        FileNotFoundException error = new FileNotFoundException(message);
        error.initCause(cause);
        return error;
    }

    private static final class DocId {
        final String accountId;
        final String path;
        DocId(String accountId, String path) { this.accountId = accountId; this.path = path; }
    }
}
