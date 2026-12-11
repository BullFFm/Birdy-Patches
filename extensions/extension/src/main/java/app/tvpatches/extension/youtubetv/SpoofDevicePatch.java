package app.tvpatches.extension.youtubetv;

import android.system.Os;
import android.util.Log;

/**
 * Sets the environment variables read by libytvshim.so (see native/ytvshim) so the native engine
 * reports another device brand, model, manufacturer and chipset to YouTube.
 *
 * Called at the start of CobaltActivity.onCreate, before the engine library is loaded.
 */
@SuppressWarnings("unused")
public final class SpoofDevicePatch {
    private static final String[] VARIABLES = {
        "YTV_BRAND", "YTV_MODEL", "YTV_MANUFACTURER", "YTV_CHIPSET"
    };

    private static volatile boolean applied;

    private SpoofDevicePatch() {
    }

    /** Replaced by the patch: "brand|model|manufacturer|chipset" from the patch options. */
    private static String getPatchedValues() {
        return "";
    }

    public static void setEnvironment() {
        if (applied) return;

        try {
            String raw = getPatchedValues();
            if (raw == null || raw.isEmpty()) {
                applied = true;
                return;
            }

            boolean anySet = false;
            int start = 0;
            for (int i = 0; i < VARIABLES.length; i++) {
                int sep = raw.indexOf('|', start);
                String val = (sep == -1 ? raw.substring(start) : raw.substring(start, sep)).trim();

                if (!val.isEmpty()) {
                    Os.setenv(VARIABLES[i], val, true);
                    anySet = true;
                } else {
                    Os.unsetenv(VARIABLES[i]);
                }

                if (sep == -1) {
                    // Очищаем оставшиеся переменные, если разделителей было меньше 3
                    for (int j = i + 1; j < VARIABLES.length; j++) {
                        Os.unsetenv(VARIABLES[j]);
                    }
                    break;
                }
                start = sep + 1;
            }

            applied = true;
            if (anySet) {
                Log.i(TvScripts.TAG, "spoof device: " + raw);
            }
        } catch (Throwable t) {
            Log.w(TvScripts.TAG, "spoof device failed", t);
        }
    }
}