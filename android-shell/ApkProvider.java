package __PKG__;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Hands files to other apps by content:// URI, which is the only way modern Android
 * accepts them: the downloaded update APK for the installer, and a camera capture
 * target for the camera app. Nothing else is served.
 */
public class ApkProvider extends ContentProvider {

    @Override
    public boolean onCreate() {
        return true;
    }

    private File resolve(Uri uri) {
        String seg = uri == null ? null : uri.getLastPathSegment();
        if (seg == null || seg.length() == 0 || seg.contains("/") || seg.contains("..")) return null;
        if ("update.apk".equals(seg)) return HseUpdate.apkFile(getContext());
        File dir = new File(getContext().getCacheDir(), "capture");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, seg);
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = resolve(uri);
        if (f == null) throw new FileNotFoundException("unknown file");
        if (mode != null && mode.indexOf('w') >= 0) {
            File dir = f.getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            try {
                return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_WRITE_ONLY
                        | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE);
            } catch (Throwable t) {
                throw new FileNotFoundException("cannot write " + f.getName());
            }
        }
        if (!f.exists()) throw new FileNotFoundException("missing " + f.getName());
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        String seg = uri == null ? "" : String.valueOf(uri.getLastPathSegment());
        if (seg.endsWith(".apk")) return "application/vnd.android.package-archive";
        if (seg.endsWith(".jpg") || seg.endsWith(".jpeg")) return "image/jpeg";
        return "application/octet-stream";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] args) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        return 0;
    }
}
