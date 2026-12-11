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
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.lang.ref.WeakReference;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.TimeZone;

@SuppressWarnings("unused")
public final class TvScripts {
    static final String TAG = "TvPatches";
    private static final String LOG_PREFIX = "tvp:";
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private static volatile WeakReference<Object> webContentsRef = new WeakReference<>(null);
    private static volatile Field cachedPointerField;
    private static volatile Method cachedEvaluateMethod;
    private static volatile String cachedBaseScript;

    private TvScripts() {
    }

    /** Called from the patched StartupGuardNavigationObserver constructor. */
    public static void setWebContents(Object contents) {
        if (contents == null) {
            webContentsRef = new WeakReference<>(null);
            return;
        }
        Object current = webContentsRef.get();
        if (current != contents) {
            if (current != null && current.getClass() != contents.getClass()) {
                cachedPointerField = null;
            }
            webContentsRef = new WeakReference<>(contents);
        }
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
        if (message.isEmpty()) return;

        if (message.charAt(0) == '@') {
            handleCommand(message);
        } else if (message.startsWith(NetBridge.REQUEST_PREFIX)) {
            NetBridge.handle(message);
        } else if (message.startsWith(NetBridge.TRANSLATE_PREFIX)) {
            NetBridge.handleTranslate(message);
        } else {
            Log.i(TAG, message);
        }
    }

    private static void handleCommand(String message) {
        if (message.startsWith("@locale ")) {
            String locale = message.substring(8);
            I18n.setLanguage(locale);
            Log.i(TAG, "UI language: " + locale);
        } else if (message.startsWith("@pip ")) {
            PipHelper.setPipEnabled("1".equals(message.substring(5).trim()));
        } else if (message.startsWith("@playing ")) {
            boolean playing = "1".equals(message.substring(9).trim());
            PipHelper.setVideoPlaying(playing);
            BackgroundPlay.setVideoPlaying(playing);
        } else if (message.startsWith("@bgplay ")) {
            BackgroundPlay.setEnabled("1".equals(message.substring(8).trim()));
        } else if (message.startsWith("@boost ")) {
            AudioBoostHelper.setBoost("1".equals(message.substring(7).trim()));
        } else {
            switch (message) {
                case "@enterpip":
                    PipHelper.enterPipNow();
                    break;
                case "@search":
                    PipHelper.sendSearchKey();
                    break;
                case "@home":
                    PipHelper.openHome();
                    break;
                case "@nextshort":
                    PipHelper.sendDpadDown();
                    break;
                case "@fixlinks_stock":
                    PipHelper.openAppLinksSettings(true);
                    break;
                case "@fixlinks_birdy":
                case "@fixlinks":
                    PipHelper.openAppLinksSettings(false);
                    break;
                default:
                    Log.i(TAG, message);
                    break;
            }
        }
    }

    private static boolean inject() {
        int tzOffsetMin = TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000;
        if (!evaluate("window.__birdyTzOffsetMin=" + tzOffsetMin + ";")) {
            return false;
        }
        return evaluate(getBaseScript());
    }

    /** Runs JavaScript in the page. Safe to call from any thread. */
    static boolean evaluate(final String javaScript) {
        if (javaScript == null || javaScript.isEmpty()) return false;

        if (Looper.myLooper() != Looper.getMainLooper()) {
            MAIN_HANDLER.post(() -> evaluateInternal(javaScript));
            return true;
        }
        return evaluateInternal(javaScript);
    }

    private static boolean evaluateInternal(String javaScript) {
        try {
            Object contents = webContentsRef.get();
            if (contents == null) return false;

            Field ptrField = cachedPointerField;
            if (ptrField == null) {
                ptrField = findNativePointerField(contents);
                if (ptrField == null) {
                    Log.w(TAG, "native pointer field not found");
                    return false;
                }
                cachedPointerField = ptrField;
            }

            long pointer = ptrField.getLong(contents);
            if (!isValidNativePointer(pointer)) return false;

            Method evalMethod = cachedEvaluateMethod;
            if (evalMethod == null) {
                evalMethod = findEvaluateJavaScript();
                if (evalMethod == null) {
                    Log.w(TAG, "evaluateJavaScript native not found");
                    return false;
                }
                cachedEvaluateMethod = evalMethod;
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

    private static String getBaseScript() {
        String local = cachedBaseScript;
        if (local != null) return local;

        synchronized (TvScripts.class) {
            local = cachedBaseScript;
            if (local == null) {
                String payload = TvScriptsPayload.SCRIPT;
                StringBuilder sb = new StringBuilder(payload.length() + 192);
                if (diagnosticsEnabled()) {
                    sb.append("window.__farotvDiagnostics=true;\n");
                }
                String name = getBrandingName();
                if (name != null && !name.isEmpty()) {
                    sb.append("window.__youtvBranding=\"")
                      .append(escapeJsString(name))
                      .append("\";\n");
                }
                String youtube = appVersion();
                if (!youtube.isEmpty()) {
                    sb.append("window.__youtubeVersion=\"").append(youtube).append("\";\n");
                }
                sb.append(payload);
                local = sb.toString();
                cachedBaseScript = local;
            }
        }
        return local;
    }

    private static String escapeJsString(String input) {
        StringBuilder out = new StringBuilder(input.length() + 16);
        for (int i = 0; i < input.length(); i++) {
            char c = input.charAt(i);
            switch (c) {
                case '\\': out.append("\\\\"); break;
                case '"':  out.append("\\\""); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                case '\t': out.append("\\t"); break;
                case '\u2028': out.append("\\u2028"); break;
                case '\u2029': out.append("\\u2029"); break;
                default:
                    if (c < 0x20) {
                        out.append(String.format("\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
                    break;
            }
        }
        return out.toString();
    }

    /** versionName of the installed app (YouTube for Android TV), shown in Settings > Acerca de. */
    private static String appVersion() {
        try {
            Application app = (Application) Class.forName("android.app.ActivityThread")
                    .getMethod("currentApplication").invoke(null);
            if (app == null) return "";
            String name = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName;
            if (name == null) return "";

            StringBuilder clean = new StringBuilder(name.length());
            for (int i = 0; i < name.length(); i++) {
                char c = name.charAt(i);
                if ((c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') ||
                    (c >= 'a' && c <= 'z') || c == '.' || c == '_' || c == '-') {
                    clean.append(c);
                }
            }
            return clean.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    private static boolean isValidNativePointer(long ptr) {
        return ptr > 0x10000L && (ptr & 0x3L) == 0L;
    }

    /** The only long field of WebContentsImpl holds the native pointer (its name is obfuscated). */
    private static Field findNativePointerField(Object contents) {
        for (Class<?> type = contents.getClass(); type != null && type != Object.class;
             type = type.getSuperclass()) {
            for (Field field : type.getDeclaredFields()) {
                if (field.getType() != long.class) continue;
                try {
                    field.setAccessible(true);
                    long val = field.getLong(contents);
                    if (isValidNativePointer(val)) return field;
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
