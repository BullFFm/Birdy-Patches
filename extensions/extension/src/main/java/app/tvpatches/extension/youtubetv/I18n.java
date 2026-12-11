package app.tvpatches.extension.youtubetv;

import android.app.Application;
import android.os.LocaleList;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** Offline native dialogs use the same generated catalogs as the web settings. */
final class I18n {
    private static final String PREFS = "farotv-language";
    private static final Pattern LANG_PATTERN = Pattern.compile("[a-z]{2,3}(-[a-z0-9]{2,8})*");
    private static volatile Application cachedApp;
    private static volatile String cachedLanguage;
    private static JSONObject catalogs;

    private I18n() {}

    private static Application application() {
        Application app = cachedApp;
        if (app != null) return app;
        try {
            app = (Application) Class.forName("android.app.ActivityThread")
                    .getMethod("currentApplication").invoke(null);
            if (app != null) cachedApp = app;
        } catch (Exception ignored) {}
        return app;
    }

    static void setLanguage(String language) {
        if (language == null) return;
        String normalized = language.trim().toLowerCase(Locale.ROOT).replace('_', '-');
        if (!LANG_PATTERN.matcher(normalized).matches()) return;
        cachedLanguage = normalized;
        Application app = application();
        if (app != null) app.getSharedPreferences(PREFS, 0).edit().putString("language", normalized).apply();
    }

    private static String language() {
        String lang = cachedLanguage;
        if (lang != null) return lang;
        Application app = application();
        if (app != null) {
            lang = app.getSharedPreferences(PREFS, 0).getString("language", null);
            if (lang == null) {
                LocaleList locales = app.getResources().getConfiguration().getLocales();
                if (!locales.isEmpty()) lang = locales.get(0).toLanguageTag();
            }
        }
        if (lang == null) lang = Locale.getDefault().toLanguageTag();
        cachedLanguage = lang;
        return lang;
    }

    static boolean isRtl() {
        String tag = language().toLowerCase(Locale.ROOT).replace('_', '-');
        int dash = tag.indexOf('-');
        String base = dash == -1 ? tag : tag.substring(0, dash);
        return "ar".equals(base) || "he".equals(base) || "iw".equals(base) || "fa".equals(base) || "ur".equals(base);
    }

    static String text(String key, String... values) {
        try {
            if (catalogs == null) catalogs = new JSONObject(TvTranslationsPayload.JSON);
            String requested = language().toLowerCase(Locale.ROOT).replace('_', '-');
            JSONObject selected = catalogs.optJSONObject(requested);
            if (selected == null) {
                int dash = requested.indexOf('-');
                if (dash != -1) selected = catalogs.optJSONObject(requested.substring(0, dash));
            }
            JSONObject fallback = catalogs.optJSONObject("en");
            String text = (selected != null && selected.has(key))
                    ? selected.getString(key)
                    : (fallback != null ? fallback.optString(key, key) : key);
            for (int i = 0; i + 1 < values.length; i += 2) text = text.replace("{" + values[i] + "}", values[i + 1]);
            return text;
        } catch (Exception ignored) { return key; }
    }
}
