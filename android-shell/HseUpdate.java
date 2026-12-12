package __PKG__;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * In-app update: ask a small version.json whether a newer APK exists, download it
 * in the background, then hand it to Android's installer from inside the app, so
 * the user never has to find or download a file himself.
 */
final class HseUpdate {

    static final String TAG = "HSE_UPDATE";
    static final String FEED = "__UPDATE_FEED__";
    static final int NOTIF_ID = 7413;
    static final long CHECK_EVERY_MS = 30L * 60L * 1000L;

    /* idle | downloading | ready */
    static volatile String state = "idle";
    static volatile String readyName = "";
    static volatile String lastError = "";
    private static volatile long lastCheck = 0L;
    static Runnable onChange;

    private HseUpdate() {
    }

    static File apkFile(Context c) {
        File d = new File(c.getCacheDir(), "updates");
        if (!d.exists()) d.mkdirs();
        return new File(d, "update.apk");
    }

    static int myCode(Context c) {
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? (int) p.getLongVersionCode() : p.versionCode;
        } catch (Throwable t) {
            return 0;
        }
    }

    static void ping() {
        Runnable r = onChange;
        if (r == null) return;
        try {
            r.run();
        } catch (Throwable ignored) {
        }
    }

    /** Once the running app is at least as new as the downloaded file, drop the file. */
    static void cleanup(Context c) {
        try {
            File f = apkFile(c);
            if (!f.exists()) return;
            PackageInfo p = c.getPackageManager().getPackageArchiveInfo(f.getAbsolutePath(), 0);
            int code = 0;
            if (p != null) {
                code = Build.VERSION.SDK_INT >= 28 ? (int) p.getLongVersionCode() : p.versionCode;
            }
            if (code == 0 || code <= myCode(c)) {
                f.delete();
                if (!"downloading".equals(state)) state = "idle";
                readyName = "";
                Log.i(TAG, "removed update file (installed=" + myCode(c) + " file=" + code + ")");
                ping();
            }
        } catch (Throwable t) {
            Log.i(TAG, "cleanup failed: " + t);
        }
    }

    static void check(Context ctx, boolean force) {
        if (FEED.length() == 0) return;
        if (!force && System.currentTimeMillis() - lastCheck < CHECK_EVERY_MS) return;
        lastCheck = System.currentTimeMillis();
        final Context c = ctx.getApplicationContext();
        new Thread(new Runnable() {
            public void run() {
                try {
                    JSONObject j = new JSONObject(fetch(FEED + "?ts=" + System.currentTimeMillis()));
                    int code = j.optInt("versionCode", 0);
                    String url = j.optString("url", "");
                    String name = j.optString("versionName", "");
                    Log.i(TAG, "feed versionCode=" + code + " installed=" + myCode(c)
                            + " hasUrl=" + (url.length() > 0));
                    if (code <= myCode(c) || url.length() == 0) {
                        if (!"ready".equals(state) && !"downloading".equals(state)) {
                            state = "idle";
                            ping();
                        }
                        return;
                    }
                    download(c, url, name);
                } catch (Throwable t) {
                    Log.i(TAG, "check failed: " + t);
                    lastError = String.valueOf(t);
                    if (!"ready".equals(state) && !"downloading".equals(state)) state = "idle";
                    ping();
                }
            }
        }, "hse-update-check").start();
    }

    private static void download(Context c, String url, String name) {
        state = "downloading";
        ping();
        File f = apkFile(c);
        File tmp = new File(f.getAbsolutePath() + ".part");
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(url).openConnection();
            con.setConnectTimeout(20000);
            con.setReadTimeout(60000);
            con.setInstanceFollowRedirects(true);
            con.setRequestProperty("Accept", "application/octet-stream");
            int code = con.getResponseCode();
            if (code != 200) throw new RuntimeException("http " + code);
            InputStream is = con.getInputStream();
            FileOutputStream os = new FileOutputStream(tmp);
            byte[] buf = new byte[16384];
            int n;
            long total = 0L;
            while ((n = is.read(buf)) > 0) {
                os.write(buf, 0, n);
                total += n;
            }
            os.flush();
            os.close();
            is.close();
            if (tmp.length() < 100000L) throw new RuntimeException("file too small: " + tmp.length());
            if (f.exists()) f.delete();
            if (!tmp.renameTo(f)) throw new RuntimeException("rename failed");
            readyName = name;
            state = "ready";
            lastError = "";
            Log.i(TAG, "downloaded " + f.length() + " bytes (" + name + ")");
            ping();
            notifyReady(c);
        } catch (Throwable t) {
            Log.i(TAG, "download failed: " + t);
            tmp.delete();
            lastError = String.valueOf(t);
            state = "idle";
            ping();
        } finally {
            if (con != null) con.disconnect();
        }
    }

    private static void notifyReady(Context c) {
        try {
            HsePush.createChannels(c);
            Intent open = new Intent(c, MainActivity.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getActivity(c, NOTIF_ID, open, flags);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(c, HsePush.CH_NEW)
                    : new Notification.Builder(c);
            b.setSmallIcon(R.drawable.ic_stat_notify)
                    .setContentTitle("تحديث جاهز")
                    .setContentText("افتح التطبيق واضغط تثبيت")
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, b.build());
        } catch (Throwable t) {
            Log.i(TAG, "ready notification failed: " + t);
        }
    }

    /** Opens the installer. Returns false when the user still has to allow this source. */
    static boolean install(Context c) {
        File f = apkFile(c);
        if (!f.exists()) {
            state = "idle";
            ping();
            return false;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                if (!c.getPackageManager().canRequestPackageInstalls()) {
                    Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + c.getPackageName()));
                    s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    c.startActivity(s);
                    Log.i(TAG, "install permission missing, opened settings");
                    return false;
                }
            } catch (Throwable t) {
                Log.i(TAG, "permission check failed: " + t);
            }
        }
        try {
            Uri u = Uri.parse("content://" + c.getPackageName() + ".apkfiles/update.apk");
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(u, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            Log.i(TAG, "installer opened");
            return true;
        } catch (Throwable t) {
            Log.i(TAG, "installer failed: " + t);
            lastError = String.valueOf(t);
            return false;
        }
    }

    static String stateJson(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("state", state);
            o.put("versionName", readyName);
            o.put("error", lastError);
            boolean can = true;
            if (Build.VERSION.SDK_INT >= 26) {
                try {
                    can = c.getPackageManager().canRequestPackageInstalls();
                } catch (Throwable ignored) {
                }
            }
            o.put("canInstall", can);
        } catch (Throwable ignored) {
        }
        return o.toString();
    }

    private static String fetch(String url) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        try {
            con.setConnectTimeout(15000);
            con.setReadTimeout(20000);
            con.setRequestProperty("Cache-Control", "no-cache");
            int code = con.getResponseCode();
            if (code != 200) throw new RuntimeException("http " + code);
            InputStream is = con.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] b = new byte[4096];
            int n;
            while ((n = is.read(b)) > 0) bo.write(b, 0, n);
            is.close();
            return new String(bo.toByteArray(), "UTF-8");
        } finally {
            con.disconnect();
        }
    }
}
