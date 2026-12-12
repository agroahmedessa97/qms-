package __PKG__;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.util.Log;

/**
 * The safety net under the foreground service: one poll every 15 minutes
 * (Android's own floor for periodic jobs), surviving reboots.
 */
public class PushJob extends JobService {

    static final int JOB_ID = 7412;

    static void schedule(Context c) {
        if (!HsePush.configured()) return;
        try {
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(c, PushJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(15L * 60L * 1000L)
                    .setPersisted(true)
                    .build();
            js.schedule(job);
        } catch (Throwable t) {
            Log.i(HsePush.TAG, "job schedule failed: " + t);
        }
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            public void run() {
                try {
                    HsePush.pollOnce(PushJob.this);
                } catch (Throwable t) {
                    Log.i(HsePush.TAG, "job poll crashed: " + t);
                }
                jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
