package app.tvpatches.extension.youtubetv;

import android.app.Activity;
import android.app.Dialog;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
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

import java.lang.ref.WeakReference;

/**
 * BirdyTV splash screen. The "Custom branding" patch turns off Cobalt's built-in splash (YouTube
 * logo) and shows this view on top of the window instead: the app icon and name on the BirdyTV
 * gradient. It is removed when the web app calls hideSplashScreen, or after a time limit.
 */
@SuppressWarnings("unused")
public final class SplashOverlay {
    private static final long MAX_SHOW_MS = 20000;
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final Typeface BOLD_FONT = Typeface.create("sans-serif", Typeface.BOLD);
    private static final WeakReference<Dialog> EMPTY_REF = new WeakReference<>(null);
    private static final Runnable TIMEOUT_HIDE = SplashOverlay::hideNow;
    private static WeakReference<Dialog> current = EMPTY_REF;

    private SplashOverlay() {
    }

    /** Called at the end of CobaltActivity.onCreate. */
    public static void show(Activity activity) {
        Log.i(TvScripts.TAG, "splash show called");
        try {
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
            String name = TvScripts.brandingName();
            if (name.isEmpty()) return;

            Dialog existing = current.get();
            if (existing != null && existing.isShowing()) return;

            float u = Math.max(activity.getResources().getDisplayMetrics().widthPixels,
                    activity.getResources().getDisplayMetrics().heightPixels) / 1280f;

            FrameLayout root = new FrameLayout(activity);
            root.setLayoutDirection(I18n.isRtl() ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
            root.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                    new int[]{0xFF12070A, 0xFF24080E}));
            root.setClickable(true);

            LinearLayout row = new LinearLayout(activity);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);

            ImageView icon = new ImageView(activity);
            Drawable appIcon = activity.getPackageManager().getApplicationIcon(activity.getPackageName());
            icon.setImageDrawable(appIcon);
            int size = Math.round(120 * u);
            row.addView(icon, new LinearLayout.LayoutParams(size, size));

            TextView text = new TextView(activity);
            SpannableString label = new SpannableString(name);
            if (name.length() > 2 && name.endsWith("TV")) {
                label.setSpan(new ForegroundColorSpan(0xFFFF2028), name.length() - 2, name.length(),
                        Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            text.setText(label);
            text.setTextColor(0xFFFFFFFF);
            text.setTypeface(BOLD_FONT);
            text.setTextSize(TypedValue.COMPLEX_UNIT_PX, 72 * u);
            LinearLayout.LayoutParams textParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            textParams.setMarginStart(Math.round(28 * u));
            row.addView(text, textParams);

            root.addView(row, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));

            // Its own window: Cobalt draws the page on a surface that covers normal views.
            Dialog dialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
            dialog.setContentView(root);
            dialog.setCancelable(false);
            Window window = dialog.getWindow();
            if (window != null) {
                window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
                window.setWindowAnimations(0);
            }
            dialog.show();
            current = new WeakReference<>(dialog);
            Log.i(TvScripts.TAG, "splash overlay shown");

            MAIN_HANDLER.removeCallbacks(TIMEOUT_HIDE);
            MAIN_HANDLER.postDelayed(TIMEOUT_HIDE, MAX_SHOW_MS);
        } catch (Throwable t) {
            Log.w(TvScripts.TAG, "splash overlay failed", t);
        }
    }

    /** Called from StarboardBridge.hideSplashScreen (any thread). */
    public static void hide() {
        // A short delay: the web app reports "ready" slightly before it has drawn.
        MAIN_HANDLER.postDelayed(SplashOverlay::hideNow, 700);
    }

    private static void hideNow() {
        MAIN_HANDLER.removeCallbacks(TIMEOUT_HIDE);
        Dialog dialog = current.get();
        Log.i(TvScripts.TAG, "splash hide requested (shown=" + (dialog != null) + ")");
        if (dialog == null) return;
        current = EMPTY_REF;
        Window window = dialog.getWindow();
        View view = window != null ? window.getDecorView() : null;
        if (view == null) {
            dismissSafely(dialog);
            return;
        }
        view.animate().alpha(0f).setDuration(300).withEndAction(() -> dismissSafely(dialog)).start();
    }

    private static void dismissSafely(Dialog dialog) {
        try {
            if (dialog != null && dialog.isShowing()) {
                dialog.dismiss();
            }
        } catch (Throwable ignored) {
        }
    }
}
