/*
 * Runs the YouTV script bundle (src/main/js) inside the youtube.com/tv web app.
 *
 * The injection technique (native WebContentsImpl.evaluateJavaScript reached through
 * org.jni_zero.GEN_JNI, the native pointer found by type) comes from:
 *   - ysamjo/morphe-patches (GPLv3), CobaltScriptInjector
 *   - DylanDuff/utv-runtime (MIT), RuntimeObserver
 *
 * Licensed under GPLv3, see the NOTICE file.
 */
package app.tvpatches.extension.youtubetv;

import android.util.Log;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

@SuppressWarnings("unused")
public final class TvScripts {
    static final String TAG = "TvPatches";
    private static final String LOG_PREFIX = "tvp:";

    private static Object webContents;
    private static Field pointerField;
    private static Method evaluateJavaScript;

    private TvScripts() {
    }

    /** Called from the patched StartupGuardNavigationObserver constructor. */
    public static void setWebContents(Object contents) {
        webContents = contents;
        pointerField = null;
    }

    /** Called on primaryMainDocumentElementAvailable and didFinishNavigationInPrimaryMainFrame. */
    public static void onPageEvent(String event) {
        if (inject()) {
            Log.d(TAG, "scripts injected (" + event + ")");
        }
    }

    /** The script logs by setting document.title to "tvp:<message>". */
    public static void onTitle(String title) {
        if (title == null || !title.startsWith(LOG_PREFIX)) return;
        String message = title.substring(LOG_PREFIX.length());
        // Every command starts with '@'; plain log lines skip the whole chain below.
        if (message.isEmpty() || message.charAt(0) != '@') {
            Log.i(TAG, message);
            return;
        }
        if (message.startsWith("@locale ")) {
            String language = message.substring(8);
            I18n.setLanguage(language);
            Log.i(TAG, "UI language: " + language);
        } else if (message.startsWith("@pip ")) {
            PipHelper.setPipEnabled(isOn(message, 5));
        } else if (message.startsWith("@playing ")) {
            boolean playing = isOn(message, 9);
            PipHelper.setVideoPlaying(playing);
            BackgroundPlay.setVideoPlaying(playing);
        } else if (message.startsWith("@bgplay ")) {
            BackgroundPlay.setEnabled(isOn(message, 8));
        } else if (message.equals("@enterpip")) {
            PipHelper.enterPipNow();
        } else if (message.equals("@search")) {
            PipHelper.sendSearchKey();
        } else if (message.equals("@home")) {
            PipHelper.openHome();
        } else if (message.equals("@nextshort")) {
            PipHelper.sendDpadDown();
        } else if (message.equals("@fixlinks_stock")) {
            PipHelper.openAppLinksSettings(true);
        } else if (message.equals("@fixlinks_birdy") || message.equals("@fixlinks")) {
            PipHelper.openAppLinksSettings(false);
        } else if (message.startsWith("@boost ")) {
            AudioBoostHelper.setBoost(isOn(message, 7));
        } else if (message.startsWith(NetBridge.REQUEST_PREFIX)) {
            NetBridge.handle(message);
        } else if (message.startsWith(NetBridge.TRANSLATE_PREFIX)) {
            NetBridge.handleTranslate(message);
        } else {
            Log.i(TAG, message);
        }
    }

    /** The "1" flag after a command such as "@pip 1". */
    private static boolean isOn(String message, int from) {
        return "1".equals(message.substring(from).trim());
    }

    private static boolean inject() {
        String prefix = prefix();
        // Separate evaluations in order instead of one concatenated string: that would copy
        // the whole bundle (over a megabyte as UTF-16) once and keep the copy for good.
        // The prefix only assigns globals, so the order keeps the behaviour of one script.
        return evaluate("window.__birdyTzOffsetMin=" + timeZoneOffsetMinutes() + ";" + prefix)
                && evaluate(TvScriptsPayload.SCRIPT);
    }

    private static int timeZoneOffsetMinutes() {
        return java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000;
    }

    /** Runs JavaScript in the page. Call on the main thread. */
    static boolean evaluate(String javaScript) {
        try {
            Object contents = webContents;
            if (contents == null) return false;

            if (pointerField == null) pointerField = findNativePointerField(contents);
            if (pointerField == null) {
                Log.w(TAG, "native pointer field not found");
                return false;
            }
            long pointer = pointerField.getLong(contents);
            if (pointer == 0L) return false;

            if (evaluateJavaScript == null) evaluateJavaScript = findEvaluateJavaScript();
            if (evaluateJavaScript == null) {
                Log.w(TAG, "evaluateJavaScript native not found");
                return false;
            }

            evaluateJavaScript.invoke(null, pointer, javaScript, null);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "script injection failed", t);
            return false;
        }
    }

    /** Replaced by the "Custom branding" patch with the app name. Empty: no branding. */
    private static String getBrandingName() {
        return "";
    }

    /** The app name set by "Custom branding", or "" when that patch is not applied. */
    static String brandingName() {
        String name = getBrandingName();
        return name == null ? "" : name;
    }

    private static String cachedPrefix;

    /** Enabled only when the optional diagnostic patch is selected. */
    private static boolean getDiagnosticsEnabled() {
        return false;
    }

    static boolean diagnosticsEnabled() {
        return getDiagnosticsEnabled();
    }

    /** Globals the bundle reads (diagnostics flag, branding, YouTube version); built once. */
    private static String prefix() {
        if (cachedPrefix == null) {
            String name = getBrandingName();
            StringBuilder prefix = new StringBuilder();
            if (diagnosticsEnabled()) prefix.append("window.__farotvDiagnostics=true;\n");
            if (name != null && !name.isEmpty()) {
                String escaped = name.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ")
                        .replace('\r', ' ').replace((char) 0x2028, ' ').replace((char) 0x2029, ' ');
                prefix.append("window.__youtvBranding=\"").append(escaped).append("\";\n");
            }
            String youtube = appVersion();
            if (!youtube.isEmpty()) prefix.append("window.__youtubeVersion=\"").append(youtube).append("\";\n");
            cachedPrefix = prefix.toString();
        }
        return cachedPrefix;
    }

    /** versionName of the installed app (YouTube for Android TV), shown in Settings > Acerca de. */
    private static String appVersion() {
        try {
            android.app.Application app = (android.app.Application) Class.forName("android.app.ActivityThread")
                    .getMethod("currentApplication").invoke(null);
            if (app == null) return "";
            String name = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName;
            return name == null ? "" : name.replaceAll("[^0-9A-Za-z._-]", "");
        } catch (Throwable t) {
            return "";
        }
    }

    /** The only long field of WebContentsImpl holds the native pointer (its name is obfuscated). */
    private static Field findNativePointerField(Object contents) {
        for (Class<?> type = contents.getClass(); type != null && type != Object.class;
             type = type.getSuperclass()) {
            for (Field field : type.getDeclaredFields()) {
                if (field.getType() != long.class) continue;
                try {
                    field.setAccessible(true);
                    if (field.getLong(contents) != 0L) return field;
                } catch (Throwable ignored) {
                }
            }
        }
        return null;
    }

    /** R8 removed the Java wrapper, but the JNI stub is still registered. */
    private static Method findEvaluateJavaScript() throws ClassNotFoundException {
        Class<?> genJni = Class.forName("org.jni_zero.GEN_JNI");
        for (Method method : genJni.getDeclaredMethods()) {
            if (!method.getName().endsWith("WebContentsImpl_evaluateJavaScript")) continue;
            Class<?>[] parameters = method.getParameterTypes();
            if (parameters.length == 3 && parameters[0] == long.class) {
                method.setAccessible(true);
                return method;
            }
        }
        return null;
    }
}
