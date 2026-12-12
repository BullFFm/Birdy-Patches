package app.tvpatches.extension.youtubetv;

import android.app.Activity;
import android.app.Dialog;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * BirdyTV splash screen. The "Custom branding" patch turns off Cobalt's built-in splash (YouTube
 * logo) and shows this view on top of the window instead: the app icon and name on the BirdyTV
 * gradient. It is removed when the web app calls hideSplashScreen, or after a time limit.
 */
@SuppressWarnings("unused")
public final class SplashOverlay {
    private static final long MAX_SHOW_MS = 20000L;
    private static final long HIDE_DELAY_MS = 700L;
    private static final long FADE_DURATION_MS = 300L;
    private static final int GRADIENT_START = 0xFF12070A;
    private static final int GRADIENT_END = 0xFF24080E;
    private static final int ACCENT_RED = 0xFFFF2028;
    private static final int TEXT_WHITE = 0xFFFFFFFF;

    private static final Typeface BOLD_TYPEFACE = createBoldTypeface();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final AtomicReference<Dialog> currentDialog = new AtomicReference<>(null);
    private static final AtomicBoolean hideScheduled = new AtomicBoolean(false);

    private static final Runnable autoHideRunnable = SplashOverlay::hide;
    private static final Runnable delayedHideRunnable = SplashOverlay::performHideNow;

    private SplashOverlay() {
    }

    private static Typeface createBoldTypeface() {
        try {
            Typeface tf = Typeface.create("sans-serif", Typeface.BOLD);
            return tf != null ? tf : Typeface.DEFAULT_BOLD;
        } catch (Throwable ignored) {
            return Typeface.DEFAULT_BOLD;
        }
    }

    private static boolean isActivityInvalid(Activity activity) {
        if (activity == null || activity.isFinishing()) return true;
        return Build.VERSION.SDK_INT >= 17 && activity.isDestroyed();
    }

    /** Called at the end of CobaltActivity.onCreate. */
    public static void show(Activity activity) {
        Log.i(TvScripts.TAG, "splash show called");
        try {
            String name = TvScripts.brandingName();
            if (name == null || name.isEmpty() || isActivityInvalid(activity)) return;

            Dialog existing = currentDialog.get();
            if (existing != null && existing.isShowing()) return;

            float u = Math.max(activity.getResources().getDisplayMetrics().widthPixels,
                    activity.getResources().getDisplayMetrics().heightPixels) / 1280f;

            FrameLayout root = new FrameLayout(activity);
            root.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                    new int[]{GRADIENT_START, GRADIENT_END}));
            root.setClickable(true);

            LinearLayout row = new LinearLayout(activity);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);

            PackageManager pm = activity.getPackageManager();
            Drawable appIcon = pm != null ? pm.getApplicationIcon(activity.getPackageName()) : null;
            if (appIcon != null) {
                ImageView icon = new ImageView(activity);
                icon.setImageDrawable(appIcon);
                int size = Math.round(120 * u);
                row.addView(icon, new LinearLayout.LayoutParams(size, size));
            }

            TextView text = new TextView(activity);
            SpannableString label = new SpannableString(name);
            if (name.length() > 2 && name.endsWith("TV")) {
                label.setSpan(new ForegroundColorSpan(ACCENT_RED), name.length() - 2, name.length(),
                        Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            text.setText(label);
            text.setTextColor(TEXT_WHITE);
            text.setTypeface(BOLD_TYPEFACE);
            text.setTextSize(TypedValue.COMPLEX_UNIT_PX, 72 * u);
            LinearLayout.LayoutParams textParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (appIcon != null) {
                textParams.leftMargin = Math.round(28 * u);
            }
            row.addView(text, textParams);

            root.addView(row, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));

            // Its own window: Cobalt draws the page on a surface that covers normal views.
            Dialog dialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
            dialog.setContentView(root);
            dialog.setCancelable(false);
            dialog.setOnDismissListener(d -> {
                MAIN_HANDLER.removeCallbacks(autoHideRunnable);
                MAIN_HANDLER.removeCallbacks(delayedHideRunnable);
                hideScheduled.set(false);
                currentDialog.compareAndSet(dialog, null);
            });
            Window window = dialog.getWindow();
            if (window != null) {
                window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
                window.setWindowAnimations(0);
            }
            dialog.show();
            currentDialog.set(dialog);
            hideScheduled.set(false);
            Log.i(TvScripts.TAG, "splash overlay shown");

            MAIN_HANDLER.removeCallbacks(autoHideRunnable);
            MAIN_HANDLER.postDelayed(autoHideRunnable, MAX_SHOW_MS);
        } catch (Throwable t) {
            Log.w(TvScripts.TAG, "splash overlay failed", t);
        }
    }

    /** Called from StarboardBridge.hideSplashScreen (any thread). */
    public static void hide() {
        MAIN_HANDLER.removeCallbacks(autoHideRunnable);
        if (hideScheduled.compareAndSet(false, true)) {
            // A short delay: the web app reports "ready" slightly before it has drawn.
            MAIN_HANDLER.postDelayed(delayedHideRunnable, HIDE_DELAY_MS);
        }
    }

    private static void performHideNow() {
        Dialog dialog = currentDialog.getAndSet(null);
        Log.i(TvScripts.TAG, "splash hide requested (shown=" + (dialog != null) + ")");
        if (dialog == null) return;

        Window window = dialog.getWindow();
        View view = window != null ? window.getDecorView() : null;
        if (view == null) {
            dismissSafely(dialog);
            return;
        }
        view.animate().alpha(0f).setDuration(FADE_DURATION_MS).withEndAction(() -> dismissSafely(dialog)).start();
    }

    private static void dismissSafely(Dialog dialog) {
        try {
            dialog.dismiss();
        } catch (Exception ignored) {
        }
    }
}
