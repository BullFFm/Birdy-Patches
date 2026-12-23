package app.tvpatches.extension.youtubetv;

import android.media.audiofx.LoudnessEnhancer;
import android.util.Log;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Volume Boost: a LoudnessEnhancer on the global output mix. Creating, enabling and releasing it are
 * calls to the audio server, so they run on one worker thread and not on the thread that delivers
 * the page's command (page start is the busiest moment on a weak TV). A burst of commands makes one
 * pass that applies the last wish.
 */
final class AudioBoostHelper {
    private static final int GAIN_MB = 1000; // +10 dB (~+100% perceived loudness)

    private static final ExecutorService worker = newWorker();
    private static final AtomicBoolean pending = new AtomicBoolean();
    private static volatile boolean wanted;
    /** Touched only by the worker thread. */
    private static LoudnessEnhancer enhancer;

    private AudioBoostHelper() {
    }

    private static ExecutorService newWorker() {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(1, 1, 30L, TimeUnit.SECONDS,
                new LinkedBlockingQueue<Runnable>(), r -> {
                    Thread t = new Thread(r, "AudioBoost");
                    t.setDaemon(true);
                    return t;
                });
        pool.allowCoreThreadTimeOut(true);
        return pool;
    }

    static void setBoost(boolean enable) {
        wanted = enable;
        if (pending.compareAndSet(false, true)) worker.execute(AudioBoostHelper::apply);
    }

    private static void apply() {
        pending.set(false);   // before reading: a command that arrives from now on starts another pass
        boolean enable = wanted;
        try {
            if (enable) {
                if (enhancer == null) {
                    enhancer = new LoudnessEnhancer(0);
                }
                enhancer.setTargetGain(GAIN_MB);
                enhancer.setEnabled(true);
                Log.i(TvScripts.TAG, "audio-boost: enabled (+1000 mB)");
            } else {
                release(true);
                Log.i(TvScripts.TAG, "audio-boost: disabled");
            }
        } catch (Throwable t) {
            Log.w(TvScripts.TAG, "audio-boost: failed: " + t);
            // A half-set-up effect is dropped: the next command starts from a new one.
            if (enable) {
                try {
                    release(false);
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private static void release(boolean disableFirst) {
        LoudnessEnhancer e = enhancer;
        enhancer = null;
        if (e == null) return;
        try {
            if (disableFirst) e.setEnabled(false);
        } finally {
            e.release();
        }
    }
}
