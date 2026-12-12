package app.tvpatches.extension.youtubetv;

import android.app.Application;
import java.lang.reflect.Method;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** Offline native dialogs use the same generated catalogs as the web settings. */
final class I18n {
    private static final String PREFS = "farotv-language";
    private static final Pattern LANG_PATTERN = Pattern.compile("[a-z]{2,3}(-[a-z0-9]{2,8})*");
    private static final long LANG_CACHE_TTL_MS = 1000L;
    private static final Object LOCK = new Object();

    private static volatile Method currentApplicationMethod;
    private static volatile Application cachedApplication;
    private static volatile String cachedLanguageTag;
    private static volatile long cachedLanguageAtMs;
    private static volatile JSONObject catalogs;
    private static volatile JSONObject fallbackCatalog;

    private I18n() {}

    private static Application application() {
        Application app = cachedApplication;
        if (app != null) return app;

        synchronized (LOCK) {
            app = cachedApplication;
            if (app != null) return app;
            try {
                Method m = currentApplicationMethod;
                if (m == null) {
                    m = Class.forName("android.app.ActivityThread")
                            .getMethod("currentApplication");
                    currentApplicationMethod = m;
                }
                Object invoked = m.invoke(null);
                if (invoked instanceof Application) {
                    app = (Application) invoked;
                    cachedApplication = app;
                }
            } catch (Exception ignored) {}
            return app;
        }
    }

    static void setLanguage(String language) {
        if (language == null || !LANG_PATTERN.matcher(language).matches()) return;
        Application app = application();
        if (app != null) {
            app.getSharedPreferences(PREFS, 0).edit().putString("language", language).apply();
        }
        synchronized (LOCK) {
            cachedLanguageTag = language;
            cachedLanguageAtMs = System.currentTimeMillis();
        }
    }

    private static String language() {
        long now = System.currentTimeMillis();
        String cached = cachedLanguageTag;
        if (cached != null && (now - cachedLanguageAtMs) < LANG_CACHE_TTL_MS) {
            return cached;
        }

        Application app = application();
        String resolved = null;
        if (app != null) {
            resolved = app.getSharedPreferences(PREFS, 0).getString("language", null);
            if (resolved == null) {
                resolved = app.getResources().getConfiguration().getLocales().get(0).toLanguageTag();
            }
        }
        if (resolved == null) {
            resolved = Locale.getDefault().toLanguageTag();
        }

        synchronized (LOCK) {
            cachedLanguageTag = resolved;
            cachedLanguageAtMs = now;
        }
        return resolved;
    }

    static boolean isRtl() {
        String tag = language().toLowerCase(Locale.ROOT).replace('_', '-');
        return tag.equals("ar") || tag.startsWith("ar-");
    }

    private static JSONObject ensureCatalogs() throws Exception {
        JSONObject current = catalogs;
        if (current != null) return current;

        synchronized (LOCK) {
            current = catalogs;
            if (current != null) return current;
            JSONObject parsed = new JSONObject(TvTranslationsPayload.JSON);
            fallbackCatalog = parsed.optJSONObject("en");
            catalogs = parsed;
            return parsed;
        }
    }

    static String text(String key, String... values) {
        try {
            JSONObject root = ensureCatalogs();
            String requested = language().toLowerCase(Locale.ROOT).replace('_', '-');
            JSONObject selected = root.optJSONObject(requested);
            if (selected == null) {
                int dash = requested.indexOf('-');
                String baseLang = dash > 0 ? requested.substring(0, dash) : requested;
                selected = root.optJSONObject(baseLang);
            }

            String text = null;
            if (selected != null) {
                text = selected.optString(key, null);
            }
            if (text == null) {
                JSONObject fallback = fallbackCatalog != null ? fallbackCatalog : root.optJSONObject("en");
                text = fallback != null ? fallback.optString(key, key) : key;
            }

            if (values != null && values.length > 1) {
                for (int i = 0; i + 1 < values.length; i += 2) {
                    text = text.replace("{" + values[i] + "}", values[i + 1]);
                }
            }
            return text;
        } catch (Exception ignored) {
            return key;
        }
    }
}
