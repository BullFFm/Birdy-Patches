package app.tvpatches.extension.youtubetv;

import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * A dialog drawn like YouTube TV's own confirmation panel: a dark rounded panel on the right side
 * of the screen, title and message at the top, and full-width pill buttons at the bottom (white
 * when focused). Works with a remote (D-pad up/down, OK, Back).
 */
final class TvDialog {
    interface OnButton {
        void onClick(int index);
    }

    private static final int PANEL = 0xFF212121;
    private static final int SCRIM = 0x99000000;
    private static final int TEXT = 0xFFF1F1F1;
    private static final int TEXT_SECONDARY = 0xFFAAAAAA;
    private static final int BUTTON = 0x1AFFFFFF;
    private static final int BUTTON_FOCUSED = 0xFFF1F1F1;
    private static final int BUTTON_PRESSED = 0xFFD0D0D0;
    private static final int BUTTON_TEXT_FOCUSED = 0xFF0F0F0F;

    private static final Typeface FONT_MEDIUM = Typeface.create("sans-serif-medium", Typeface.NORMAL);
    private static final Typeface FONT_REGULAR = Typeface.create("sans-serif", Typeface.NORMAL);

    private static final ColorStateList BUTTON_TEXT_COLORS = new ColorStateList(
            new int[][]{
                    new int[]{android.R.attr.state_focused},
                    new int[]{android.R.attr.state_pressed},
                    new int[]{}
            },
            new int[]{BUTTON_TEXT_FOCUSED, BUTTON_TEXT_FOCUSED, TEXT}
    );

    final Dialog dialog;
    final TextView title;
    final TextView message;
    private final Activity activity;
    private final float u;
    private final boolean rtl;

    private TvDialog(Activity activity, String titleText, String messageText, View extra,
                     String[] buttons, boolean cancelable, OnButton onButton) {
        this.activity = activity;

        DisplayMetrics dm = activity.getResources().getDisplayMetrics();
        int screenWidth = Math.max(dm.widthPixels, dm.heightPixels);
        u = screenWidth / 1280f;
        rtl = I18n.isRtl();

        dialog = new Dialog(activity, android.R.style.Theme_Translucent_NoTitleBar_Fullscreen);
        dialog.setCancelable(cancelable);
        dialog.setCanceledOnTouchOutside(cancelable);

        FrameLayout root = new FrameLayout(activity);
        root.setLayoutDirection(rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        root.setBackgroundColor(SCRIM);

        if (cancelable) {
            root.setOnClickListener(v -> dialog.cancel());
        }

        LinearLayout panel = new LinearLayout(activity);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setClickable(true);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(PANEL);
        bg.setCornerRadius(px(24));
        panel.setBackground(bg);
        panel.setPadding(px(24), px(24), px(24), px(24));

        FrameLayout.LayoutParams panelParams =
                new FrameLayout.LayoutParams(px(456), ViewGroup.LayoutParams.MATCH_PARENT, Gravity.END);
        panelParams.setMargins(px(24), px(24), px(24), px(24));
        root.addView(panel, panelParams);

        ScrollView scrollView = new ScrollView(activity);
        scrollView.setVerticalScrollBarEnabled(false);
        scrollView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        scrollView.setFocusable(false);

        LinearLayout content = new LinearLayout(activity);
        content.setOrientation(LinearLayout.VERTICAL);

        title = text(activity, titleText, 22, TEXT, FONT_MEDIUM);
        content.addView(title);

        message = text(activity, messageText, 18, TEXT_SECONDARY, FONT_REGULAR);
        message.setLineSpacing(px(4), 1f);
        LinearLayout.LayoutParams messageParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        messageParams.topMargin = px(20);
        content.addView(message, messageParams);

        if (extra != null) {
            LinearLayout.LayoutParams extraParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            extraParams.topMargin = px(28);
            content.addView(extra, extraParams);
        }

        scrollView.addView(content, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout.LayoutParams scrollParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        scrollParams.bottomMargin = px(16);
        panel.addView(scrollView, scrollParams);

        String[] safeButtons = buttons != null ? buttons : new String[0];
        TextView first = null;
        for (int i = 0; i < safeButtons.length; i++) {
            final int index = i;
            TextView button = button(activity, safeButtons[i]);
            button.setOnClickListener(v -> {
                dismiss();
                if (onButton != null) onButton.onClick(index);
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, px(64));
            if (i > 0) params.topMargin = px(16);
            panel.addView(button, params);
            if (first == null) first = button;
        }

        dialog.setContentView(root);
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
        }

        if (cancelable && onButton != null && safeButtons.length > 0) {
            dialog.setOnCancelListener(d -> onButton.onClick(safeButtons.length - 1));
        }

        dialog.setOnKeyListener((d, keyCode, event) ->
                !cancelable && (keyCode == KeyEvent.KEYCODE_BACK || keyCode == KeyEvent.KEYCODE_ESCAPE));

        if (first != null) {
            final TextView focus = first;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focus.setFocusedByDefault(true);
            }
            dialog.setOnShowListener(d -> focus.post(focus::requestFocus));
        }
    }

    static TvDialog show(Activity activity, String title, String message, View extra,
                         String[] buttons, boolean cancelable, OnButton onButton) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return null;
        TvDialog d = new TvDialog(activity, title, message, extra, buttons, cancelable, onButton);
        try {
            d.dialog.show();
        } catch (Throwable ignored) {
            return null;
        }
        return d;
    }

    void dismiss() {
        try {
            if (dialog != null && dialog.isShowing()
                    && !activity.isFinishing() && !activity.isDestroyed()) {
                dialog.dismiss();
            }
        } catch (Throwable ignored) {
        }
    }

    int px(float value) {
        return Math.round(value * u);
    }

    private TextView text(Activity activity, String value, float size, int color, Typeface face) {
        TextView view = new TextView(activity);
        view.setText(value);
        view.setTextDirection(rtl ? View.TEXT_DIRECTION_RTL : View.TEXT_DIRECTION_LTR);
        view.setGravity(Gravity.START);
        view.setTextColor(color);
        view.setTextSize(TypedValue.COMPLEX_UNIT_PX, px(size));
        view.setTypeface(face);
        return view;
    }

    private TextView button(Activity activity, String label) {
        TextView view = text(activity, label, 18, TEXT, FONT_MEDIUM);
        view.setGravity(Gravity.CENTER);
        view.setFocusable(true);
        view.setFocusableInTouchMode(true);
        view.setClickable(true);
        view.setTextColor(BUTTON_TEXT_COLORS);

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_pressed}, pill(BUTTON_PRESSED));
        states.addState(new int[]{android.R.attr.state_focused}, pill(BUTTON_FOCUSED));
        states.addState(new int[]{}, pill(BUTTON));
        view.setBackground(states);
        return view;
    }

    private GradientDrawable pill(int color) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(px(32));
        return d;
    }
}
