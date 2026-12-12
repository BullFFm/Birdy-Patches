package app.tvpatches.extension.youtubetv;

import android.media.audiofx.LoudnessEnhancer;
import android.util.Log;

final class AudioBoostHelper {
    private static LoudnessEnhancer enhancer;

    private AudioBoostHelper() {
    }

    static synchronized void setBoost(boolean enable) {
        try {
            if (enable) {
                if (enhancer == null) {
                    enhancer = new LoudnessEnhancer(0);
                    enhancer.setTargetGain(1000); // +10 dB (~+100% perceived loudness)
                    enhancer.setEnabled(true);
                } else {
                    boolean alreadyEnabled = false;
                    try {
                        alreadyEnabled = enhancer.getEnabled();
                    } catch (Throwable ignored) {
                        releaseQuietly();
                        enhancer = new LoudnessEnhancer(0);
                    }
                    if (!alreadyEnabled) {
                        enhancer.setTargetGain(1000); // +10 dB (~+100% perceived loudness)
                        enhancer.setEnabled(true);
                    }
                }
                Log.i(TvScripts.TAG, "audio-boost: enabled (+1000 mB)");
            } else {
                if (enhancer != null) {
                    try {
                        enhancer.setEnabled(false);
                    } catch (Throwable ignored) {
                    }
                    releaseQuietly();
                }
                Log.i(TvScripts.TAG, "audio-boost: disabled");
            }
        } catch (Throwable t) {
            releaseQuietly();
            Log.w(TvScripts.TAG, "audio-boost: failed", t);
        }
    }

    private static void releaseQuietly() {
        if (enhancer != null) {
            try {
                enhancer.release();
            } catch (Throwable ignored) {
            }
            enhancer = null;
        }
    }
}
