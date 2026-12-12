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

import android.app.Application;
import android.util.Log;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.TimeZone;

@SuppressWarnings("unused")
public final class TvScripts {
    static final String TAG = "TvPatches";
    private static final String LOG_PREFIX = "tvp:";
    private static final int LOG_PREFIX_LEN = 4; // "tvp:".length()
    private static final Object LOCK = new Object();

    private static volatile Object webContents;
    private static volatile Field pointerField;
    private static volatile Method evaluateJavaScript;
    private static volatile String cachedScript;
    private static volatile String cachedAppVersion;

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
            if (Log.isLoggable(TAG, Log.DEBUG)) {
                Log.d(TAG, "scripts injected (" + event + ")");
            }
        }
    }

    /** The script logs by setting document.title to "tvp:<message>". */
    public static void onTitle(String title) {
        if (title == null || title.length() < LOG_PREFIX_LEN
                || !title.regionMatches(0, LOG_PREFIX, 0, LOG_PREFIX_LEN)) {
            return;
        }
        String message = title.substring(LOG_PREFIX_LEN);
        if (message.startsWith("@locale ")) {
            String lang = message.substring(8);
            I18n.setLanguage(lang);
            Log.i(TAG, "UI language: " + lang);
        } else if (message.startsWith("@pip ")) {
            PipHelper.setPipEnabled("1".equals(message.substring(5).trim()));
        } else if (message.startsWith("@playing ")) {
            boolean playing = "1".equals(message.substring(9).trim());
            PipHelper.setVideoPlaying(playing);
            BackgroundPlay.setVideoPlaying(playing);
        } else if (message.startsWith("@bgplay ")) {
            BackgroundPlay.setEnabled("1".equals(message.substring(8).trim()));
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
            AudioBoostHelper.setBoost("1".equals(message.substring(7).trim()));
        } else if (message.startsWith(NetBridge.REQUEST_PREFIX)) {
            NetBridge.handle(message);
        } else if (message.startsWith(NetBridge.TRANSLATE_PREFIX)) {
            NetBridge.handleTranslate(message);
        } else {
            Log.i(TAG, message);
        }
    }

    private static boolean inject() {
        String baseScript = script();
        int tzOffsetMin = TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000;
        StringBuilder payload = new StringBuilder(40 + baseScript.length());
        payload.append("window.__birdyTzOffsetMin=").append(tzOffsetMin).append(";\n").append(baseScript);
        return evaluate(payload.toString());
    }

    /** Runs JavaScript in the page. Call on the main thread. */
    static boolean evaluate(String javaScript) {
        try {
            Object contents = webContents;
            if (contents == null) return false;

            Field field = pointerField;
            if (field == null) {
                field = findNativePointerField(contents);
                if (field == null) {
                    Log.w(TAG, "native pointer field not found");
                    return false;
                }
                pointerField = field;
            }
            long pointer = field.getLong(contents);
            if (pointer == 0L) return false;

            Method evalMethod = evaluateJavaScript;
            if (evalMethod == null) {
                evalMethod = findEvaluateJavaScript();
                if (evalMethod == null) {
                    Log.w(TAG, "evaluateJavaScript native not found");
                    return false;
                }
                evaluateJavaScript = evalMethod;
            }

            evalMethod.invoke(null, pointer, javaScript, null);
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

    /** Enabled only when the optional diagnostic patch is selected. */
    private static boolean getDiagnosticsEnabled() {
        return false;
    }

    static boolean diagnosticsEnabled() {
        return getDiagnosticsEnabled();
    }

    private static String script() {
        String current = cachedScript;
        if (current != null) return current;

        synchronized (LOCK) {
            current = cachedScript;
            if (current != null) return current;

            StringBuilder prefix = new StringBuilder(160);
            if (diagnosticsEnabled()) {
                prefix.append("window.__farotvDiagnostics=true;\n");
            }
            String name = getBrandingName();
            if (name != null && !name.isEmpty()) {
                prefix.append("window.__youtvBranding=\"");
                for (int i = 0; i < name.length(); i++) {
                    char ch = name.charAt(i);
                    if (ch == '\\') {
                        prefix.append("\\\\");
                    } else if (ch == '\"') {
                        prefix.append("\\\"");
                    } else if (ch == '\n' || ch == '\r') {
                        prefix.append(' ');
                    } else {
                        prefix.append(ch);
                    }
                }
                prefix.append("\";\n");
            }
            String youtube = appVersion();
            if (!youtube.isEmpty()) {
                prefix.append("window.__youtubeVersion=\"").append(youtube).append("\";\n");
            }

            prefix.append(TvScriptsPayload.SCRIPT);
            current = prefix.toString();
            cachedScript = current;
            return current;
        }
    }

    private static String sanitizeVersionName(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if ((c >= '0' && c <= '9')
                    || (c >= 'A' && c <= 'Z')
                    || (c >= 'a' && c <= 'z')
                    || c == '.' || c == '_' || c == '-') {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    /** versionName of the installed app (YouTube for Android TV), shown in Settings > Acerca de. */
    private static String appVersion() {
        String cached = cachedAppVersion;
        if (cached != null) return cached;

        synchronized (LOCK) {
            cached = cachedAppVersion;
            if (cached != null) return cached;
            String resolved = "";
            try {
                Application app = (Application) Class.forName("android.app.ActivityThread")
                        .getMethod("currentApplication").invoke(null);
                if (app != null) {
                    String name = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName;
                    resolved = sanitizeVersionName(name);
                }
            } catch (Throwable ignored) {
            }
            cachedAppVersion = resolved;
            return resolved;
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
