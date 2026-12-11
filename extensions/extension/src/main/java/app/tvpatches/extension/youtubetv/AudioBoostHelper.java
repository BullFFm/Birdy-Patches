package app.tvpatches.extension.youtubetv;

import android.media.audiofx.LoudnessEnhancer;
import android.util.Log;

final class AudioBoostHelper {
    private static final int BOOST_GAIN_MB = 1000; // +10 dB (~+100% perceived loudness)
    private static LoudnessEnhancer enhancer;
    private static boolean enabled;

    private AudioBoostHelper() {
    }

    static synchronized void setBoost(boolean enable) {
        if (enable == enabled && (!enable || enhancer != null)) return;
        try {
            if (enable) {
                if (enhancer == null) {
                    enhancer = new LoudnessEnhancer(0);
                }
                enhancer.setTargetGain(BOOST_GAIN_MB);
                enhancer.setEnabled(true);
                enabled = true;
                Log.i(TvScripts.TAG, "audio-boost: enabled (+" + BOOST_GAIN_MB + " mB)");
            } else {
                releaseSafely();
                enabled = false;
                Log.i(TvScripts.TAG, "audio-boost: disabled");
            }
        } catch (Throwable t) {
            releaseSafely();
            enabled = false;
            Log.w(TvScripts.TAG, "audio-boost: failed: " + t);
        }
    }

    private static void releaseSafely() {
        LoudnessEnhancer current = enhancer;
        enhancer = null;
        if (current != null) {
            try {
                current.setEnabled(false);
            } catch (Throwable ignored) {
            }
            try {
                current.release();
            } catch (Throwable ignored) {
            }
        }
    }
}
