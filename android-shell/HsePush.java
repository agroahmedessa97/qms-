package __PKG__;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Local notifications for the shell: ask the server what is new for this user,
 * show an Android notification for each new item. No Firebase, no external SDK.
 */
final class HsePush {

    static final String TAG = "HSE_PUSH";
    static final String PREFS = "hse_push";
    static final String CH_NEW = "hse_default";
    static final String CH_SVC = "hse_service";
    static final int SVC_ID = 7411;
    static final long INTERVAL_MS = 60000L;

    /* set per app at build time */
    static final String SB_URL = "__SUPABASE_URL__";
    static final String SB_KEY = "__SUPABASE_KEY__";
    static final String RPC = "__PUSH_RPC__";
    static final String SESSION_KEY = "__SB_SESSION_KEY__";

    private HsePush() {
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** A shell with no notification endpoint configured simply does not poll. */
    static boolean configured() {
        return RPC.length() > 0 && SB_URL.startsWith("http");
    }

    /** True when the system will actually show a notification. */
    static boolean permissionGranted(Context c) {
        if (Build.VERSION.SDK_INT < 33) return true;
        try {
            return c.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        } catch (Throwable t) {
            return true;
        }
    }

    /** Notifications can really arrive: endpoint configured, permission granted, session stored. */
    static boolean isEnabled(Context c) {
        return configured() && permissionGranted(c)
                && prefs(c).getString("access", "").length() > 0;
    }

    /** What the web panel needs to decide between an enable button and "مفعّلة". */
    static String stateJson(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("configured", configured());
            o.put("permission", permissionGranted(c) ? "granted" : "denied");
            o.put("session", prefs(c).getString("access", "").length() > 0);
            o.put("enabled", isEnabled(c));
            o.put("lastSeq", prefs(c).getLong("seq", 0L));
            o.put("paused", prefs(c).getBoolean("paused", false));
        } catch (Throwable ignored) {
        }
        return o.toString();
    }

    static void createChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel a = new NotificationChannel(CH_NEW, "إشعارات السلامة",
                    NotificationManager.IMPORTANCE_HIGH);
            a.setShowBadge(true);
            nm.createNotificationChannel(a);
            NotificationChannel b = new NotificationChannel(CH_SVC, "متابعة إشعارات السلامة",
                    NotificationManager.IMPORTANCE_LOW);
            b.setShowBadge(false);
            nm.createNotificationChannel(b);
        } catch (Throwable t) {
            Log.i(TAG, "channels failed: " + t);
        }
    }

    /* ---------------- session ---------------- */

    static void setSession(Context c, String access, String refresh, String company) {
        SharedPreferences.Editor e = prefs(c).edit();
        if (access != null && access.length() > 0) e.putString("access", access);
        if (refresh != null && refresh.length() > 0) e.putString("refresh", refresh);
        if (company != null) e.putString("company", company);
        e.putBoolean("paused", false);
        e.apply();
        Log.i(TAG, "session set company=" + company + " accessLen=" + (access == null ? 0 : access.length()));
        ensureService(c);
    }

    static void clearSession(Context c) {
        prefs(c).edit().remove("access").remove("refresh").remove("company")
                .putBoolean("paused", true).apply();
        try {
            c.stopService(new Intent(c, PushService.class));
        } catch (Throwable ignored) {
        }
        Log.i(TAG, "session cleared");
    }

    static boolean needsSession(Context c) {
        return configured() && prefs(c).getString("access", "").length() == 0;
    }

    static String lastSeqStr(Context c) {
        return String.valueOf(prefs(c).getLong("seq", 0L));
    }

    /** Shown in the ongoing notification so the running build is visible without JS. */
    static String appVersion(Context c) {
        try {
            return String.valueOf(c.getPackageManager()
                    .getPackageInfo(c.getPackageName(), 0).versionName);
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * Until the web app calls setSession, take the session it already keeps in
     * localStorage. The argument is the JSON-encoded value evaluateJavascript
     * handed back, so it arrives as a quoted string.
     */
    static void adoptSession(Context c, String jsValue) {
        if (jsValue == null || jsValue.length() < 3 || "null".equals(jsValue)) return;
        try {
            String raw = new JSONArray("[" + jsValue + "]").getString(0);
            if (raw == null || raw.length() < 5) return;
            JSONObject o = new JSONObject(raw);
            String at = o.optString("access_token", "");
            if (at.length() == 0) return;
            setSession(c, at, o.optString("refresh_token", ""), o.optString("company_id", ""));
            Log.i(TAG, "session adopted from page storage");
        } catch (Throwable ignored) {
        }
    }

    static void ensureService(Context c) {
        if (!configured()) return;
        if (prefs(c).getString("access", "").length() == 0) return;
        if (prefs(c).getBoolean("paused", false)) return;
        try {
            Intent i = new Intent(c, PushService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Throwable t) {
            Log.i(TAG, "service start refused: " + t);
        }
    }

    /* ---------------- polling ---------------- */

    /** One poll. Returns how many new notifications were shown. */
    static int pollOnce(Context c) {
        if (!configured()) {
            Log.i(TAG, "poll skipped: notifications not configured for this app");
            return 0;
        }
        SharedPreferences sp = prefs(c);
        if (sp.getBoolean("paused", false)) {
            Log.i(TAG, "poll skipped: paused, waiting for setSession");
            return 0;
        }
        String token = sp.getString("access", "");
        if (token.length() == 0) {
            Log.i(TAG, "poll skipped: no session");
            return 0;
        }
        long since = sp.getLong("seq", 0L);
        String body = "{\"p_since\":" + since + ",\"p_limit\":20}";

        Http h = post(c, "/rest/v1/rpc/" + RPC, body, token);
        if (h.code == 401) {
            Log.i(TAG, "poll 401, refreshing token");
            if (!refresh(c)) {
                sp.edit().putBoolean("paused", true).apply();
                Log.i(TAG, "refresh failed, poll paused until setSession");
                return 0;
            }
            token = sp.getString("access", "");
            h = post(c, "/rest/v1/rpc/" + RPC, body, token);
        }
        if (h.code == 403) {
            Log.i(TAG, "poll 403: server sees no session, waiting for setSession");
            return 0;
        }
        if (h.code != 200) {
            Log.i(TAG, "poll http=" + h.code + " " + trim(h.body));
            return 0;
        }

        int n = 0;
        long cursor = since;
        try {
            JSONObject o = new JSONObject(h.body);
            cursor = o.optLong("cursor", since);
            JSONArray items = o.optJSONArray("items");
            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it == null) continue;
                    notifyItem(c, it);
                    n++;
                }
            }
        } catch (Throwable t) {
            Log.i(TAG, "poll parse failed: " + t + " " + trim(h.body));
            return 0;
        }
        sp.edit().putLong("seq", cursor).apply();
        Log.i(TAG, "poll since=" + since + " got=" + n + " cursor=" + cursor);
        return n;
    }

    private static void notifyItem(Context c, JSONObject it) {
        long seq = it.optLong("seq", 0L);
        String title = it.optString("title", "إشعار جديد");
        String text = it.optString("body", "");
        String url = it.optString("url", "");
        String kind = it.optString("kind", "");

        Intent open = new Intent(c, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (url.length() > 0) open.putExtra("push_url", url);
        if (kind.length() > 0) open.putExtra("push_kind", kind);
        int id = (int) (seq & 0x7fffffff);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(c, id, open, flags);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(c, CH_NEW)
                : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .setWhen(System.currentTimeMillis());
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(id, b.build());
        } catch (Throwable t) {
            Log.i(TAG, "notify failed: " + t);
        }
    }

    static boolean refresh(Context c) {
        SharedPreferences sp = prefs(c);
        String rt = sp.getString("refresh", "");
        if (rt.length() == 0) return false;
        Http h = post(c, "/auth/v1/token?grant_type=refresh_token",
                "{\"refresh_token\":" + JSONObject.quote(rt) + "}", null);
        if (h.code != 200) {
            Log.i(TAG, "refresh http=" + h.code + " " + trim(h.body));
            return false;
        }
        try {
            JSONObject o = new JSONObject(h.body);
            String at = o.optString("access_token", "");
            String nr = o.optString("refresh_token", "");
            if (at.length() == 0) return false;
            SharedPreferences.Editor e = sp.edit().putString("access", at).putBoolean("paused", false);
            if (nr.length() > 0) e.putString("refresh", nr);
            e.apply();
            Log.i(TAG, "token refreshed");
            return true;
        } catch (Throwable t) {
            Log.i(TAG, "refresh parse failed: " + t);
            return false;
        }
    }

    /* ---------------- http ---------------- */

    static final class Http {
        int code = -1;
        String body = "";
    }

    static Http post(Context c, String path, String json, String bearer) {
        Http h = new Http();
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(SB_URL + path).openConnection();
            con.setRequestMethod("POST");
            con.setConnectTimeout(15000);
            con.setReadTimeout(20000);
            con.setDoOutput(true);
            con.setRequestProperty("apikey", SB_KEY);
            con.setRequestProperty("Content-Type", "application/json");
            if (bearer != null && bearer.length() > 0) {
                con.setRequestProperty("Authorization", "Bearer " + bearer);
            }
            byte[] out = json.getBytes(StandardCharsets.UTF_8);
            con.setFixedLengthStreamingMode(out.length);
            OutputStream os = con.getOutputStream();
            os.write(out);
            os.flush();
            os.close();
            h.code = con.getResponseCode();
            InputStream is = h.code >= 400 ? con.getErrorStream() : con.getInputStream();
            h.body = read(is);
        } catch (Throwable t) {
            Log.i(TAG, "http failed " + path + ": " + t);
            h.code = -1;
        } finally {
            if (con != null) con.disconnect();
        }
        return h;
    }

    private static String read(InputStream is) {
        if (is == null) return "";
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
            return new String(bo.toByteArray(), StandardCharsets.UTF_8);
        } catch (Throwable t) {
            return "";
        } finally {
            try {
                is.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private static String trim(String s) {
        if (s == null) return "";
        return s.length() > 200 ? s.substring(0, 200) : s;
    }
}
