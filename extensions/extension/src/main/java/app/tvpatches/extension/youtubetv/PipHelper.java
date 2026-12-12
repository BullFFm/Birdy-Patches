package app.tvpatches.extension.youtubetv;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import android.util.Rational;
import android.view.KeyEvent;
import android.widget.Toast;

import java.lang.ref.WeakReference;

/**
 * Picture-in-Picture (PiP) helper for BirdyTV.
 * Triggered from CobaltActivity.onUserLeaveHint() when video playback is active,
 * or explicitly via "@enterpip" from JS.
 */
@SuppressWarnings("unused")
public final class PipHelper {
    private static final String STOCK_YOUTUBE_TV_PKG = "com.google.android.youtube.tv";
    private static final Uri HOME_URI = Uri.parse("https://www.youtube.com/tv#/");
    private static final Uri UNPACKAGED_VIEW_URI = Uri.parse("https://www.youtube.com/tv");
    private static final Rational ASPECT_RATIO_16_9 =
            Build.VERSION.SDK_INT >= 26 ? new Rational(16, 9) : null;

    private static volatile boolean pipEnabled = true;
    private static volatile boolean videoPlaying = false;
    private static volatile WeakReference<Activity> activityRef = new WeakReference<>(null);

    private PipHelper() {
    }

    public static void setActivity(Activity activity) {
        activityRef = new WeakReference<>(activity);
    }

    public static void setPipEnabled(boolean enabled) {
        pipEnabled = enabled;
    }

    public static void setVideoPlaying(boolean playing) {
        videoPlaying = playing;
    }

    public static void onUserLeaveHint(Activity activity) {
        // PiP is triggered explicitly via the player PiP button (@enterpip).
    }

    private static boolean isActivityUsable(Activity activity) {
        if (activity == null || activity.isFinishing()) return false;
        return Build.VERSION.SDK_INT < 17 || !activity.isDestroyed();
    }

    public static void enterPipNow() {
        if (!pipEnabled) return;
        Activity activity = activityRef.get();
        if (isActivityUsable(activity)) {
            enterPip(activity);
        }
    }

    private static void dispatchKeyPress(int keyCode, String featureTag, String actionDesc) {
        final Activity activity = activityRef.get();
        if (!isActivityUsable(activity)) return;
        activity.runOnUiThread(() -> {
            if (!isActivityUsable(activity)) return;
            try {
                activity.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
                activity.dispatchKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, keyCode));
                Log.i(TvScripts.TAG, featureTag + ": dispatched " + actionDesc);
            } catch (Throwable t) {
                Log.w(TvScripts.TAG, featureTag + ": " + actionDesc + " failed", t);
            }
        });
    }

    public static void sendSearchKey() {
        dispatchKeyPress(KeyEvent.KEYCODE_SEARCH, "qnav", "KEYCODE_SEARCH");
    }

    public static void openHome() {
        final Activity activity = activityRef.get();
        if (!isActivityUsable(activity)) return;
        activity.runOnUiThread(() -> {
            if (!isActivityUsable(activity)) return;
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, HOME_URI);
                intent.setPackage(activity.getPackageName());
                intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                activity.startActivity(intent);
                Log.i(TvScripts.TAG, "qnav: launched Home deep link");
            } catch (Throwable t) {
                Log.w(TvScripts.TAG, "qnav: openHome failed", t);
            }
        });
    }

    public static void sendDpadDown() {
        dispatchKeyPress(KeyEvent.KEYCODE_DPAD_DOWN, "shorts", "KEYCODE_DPAD_DOWN");
    }

    public static void openAppLinksSettings(final boolean stockYouTube) {
        final Activity activity = activityRef.get();
        if (!isActivityUsable(activity)) return;
        activity.runOnUiThread(() -> {
            if (!isActivityUsable(activity)) return;
            PackageManager pm = activity.getPackageManager();
            String targetPkg = stockYouTube ? STOCK_YOUTUBE_TV_PKG : activity.getPackageName();
            if (stockYouTube) {
                if (pm == null) {
                    showToastSafely(activity, "Stock YouTube TV is not installed", Toast.LENGTH_SHORT);
                    return;
                }
                try {
                    pm.getPackageInfo(targetPkg, 0);
                } catch (Throwable notInstalled) {
                    showToastSafely(activity, "Stock YouTube TV is not installed", Toast.LENGTH_SHORT);
                    return;
                }
            }
            Uri pkgUri = Uri.fromParts("package", targetPkg, null);
            boolean opened = false;

            // Android 12+ devices that include the Open-by-default UI
            if (Build.VERSION.SDK_INT >= 31 && pm != null) {
                try {
                    Intent intent = new Intent("android.settings.APP_OPEN_BY_DEFAULT_SETTINGS", pkgUri);
                    if (intent.resolveActivity(pm) != null) {
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.startActivity(intent);
                        opened = true;
                        Log.i(TvScripts.TAG, "links: opened APP_OPEN_BY_DEFAULT_SETTINGS for " + targetPkg);
                        String hint = stockYouTube
                                ? "Turn OFF 'Open supported links' for YouTube"
                                : "Enable 'Open supported links' and select all YouTube links";
                        showToastSafely(activity, hint, Toast.LENGTH_LONG);
                    }
                } catch (Throwable t) {
                    Log.w(TvScripts.TAG, "links: APP_OPEN_BY_DEFAULT_SETTINGS unavailable, falling back", t);
                }
            }

            if (!opened && stockYouTube) {
                // Android TV: open Stock YouTube App Info so user can Disable it (or Clear defaults)
                try {
                    Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri);
                    details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(details);
                    opened = true;
                    Log.i(TvScripts.TAG, "links: opened stock YouTube App Info");
                    showToastSafely(activity,
                            "Tap 'Disable' on YouTube, then run Step 2 in BirdyTV",
                            Toast.LENGTH_LONG);
                } catch (Throwable t) {
                    Log.w(TvScripts.TAG, "links: stock YouTube App Info failed", t);
                }
            }

            if (!opened && !stockYouTube) {
                // Android TV: fire an unpackaged YouTube VIEW intent so Android pops up "Open with -> BirdyTV -> Always"
                try {
                    Intent testLink = new Intent(Intent.ACTION_VIEW, UNPACKAGED_VIEW_URI);
                    testLink.addCategory(Intent.CATEGORY_BROWSABLE);
                    testLink.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(testLink);
                    opened = true;
                    Log.i(TvScripts.TAG, "links: launched unpackaged YouTube VIEW intent for default picker");
                    showToastSafely(activity,
                            "Choose BirdyTV -> Always to open all YouTube links here",
                            Toast.LENGTH_LONG);
                } catch (Throwable t) {
                    Log.w(TvScripts.TAG, "links: unpackaged VIEW intent failed, opening App Info", t);
                    try {
                        Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri);
                        details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.startActivity(details);
                    } catch (Throwable ignored) {
                    }
                }
            }
        });
    }

    private static void showToastSafely(Activity activity, String text, int duration) {
        try {
            Toast.makeText(activity, text, duration).show();
        } catch (Throwable ignored) {
        }
    }

    private static void enterPip(Activity activity) {
        if (!isActivityUsable(activity) || Build.VERSION.SDK_INT < 26) return;
        try {
            if (activity.isInPictureInPictureMode()) return;
            PackageManager pm = activity.getPackageManager();
            if (pm != null && !pm.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
            PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder();
            if (ASPECT_RATIO_16_9 != null) {
                builder.setAspectRatio(ASPECT_RATIO_16_9);
            }
            activity.enterPictureInPictureMode(builder.build());
            Log.i(TvScripts.TAG, "pip: entered picture-in-picture mode");
        } catch (Throwable t) {
            Log.w(TvScripts.TAG, "pip: failed to enter PiP", t);
        }
    }
}
