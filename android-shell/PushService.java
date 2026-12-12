package __PKG__;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/**
 * Keeps the 60-second poll alive while the app is closed, with a low-importance
 * ongoing notification so the user can see it is running.
 */
public class PushService extends Service {

    private volatile boolean alive;
    private Thread worker;

    @Override
    public void onCreate() {
        super.onCreate();
        HsePush.createChannels(this);
        try {
            Notification n = foreground();
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(HsePush.SVC_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(HsePush.SVC_ID, n);
            }
        } catch (Throwable t) {
            Log.i(HsePush.TAG, "startForeground failed: " + t);
        }
    }

    private Notification foreground() {
        Intent open = new Intent(this, MainActivity.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 1, open, flags);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, HsePush.CH_SVC)
                : new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle("متابعة إشعارات السلامة")
                .setContentText("بيتابع الإشعارات · " + HsePush.appVersion(this))
                .setOngoing(true)
                .setShowWhen(false)
                .setContentIntent(pi)
                .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (worker == null) {
            alive = true;
            worker = new Thread(new Runnable() {
                public void run() {
                    loop();
                }
            }, "hse-push");
            worker.setDaemon(true);
            worker.start();
        }
        return START_STICKY;
    }

    private void loop() {
        while (alive) {
            try {
                HsePush.pollOnce(PushService.this);
            } catch (Throwable t) {
                Log.i(HsePush.TAG, "poll crashed: " + t);
            }
            try {
                Thread.sleep(HsePush.INTERVAL_MS);
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    /** Android 15 caps dataSync foreground runs; stop cleanly and let the job carry on. */
    @Override
    public void onTimeout(int startId) {
        Log.i(HsePush.TAG, "service timeout, stopping; the 15-minute job keeps polling");
        alive = false;
        stopSelf();
    }

    @Override
    public void onDestroy() {
        alive = false;
        if (worker != null) worker.interrupt();
        worker = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
