package app.tvpatches.extension.youtubetv;

import android.app.Application;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONObject;

/** Offline native dialogs use the same generated catalogs as the web settings. */
final class I18n {
    private static final String PREFS = "farotv-language";
    private static final Pattern LANGUAGE_TAG = Pattern.compile("[a-z]{2,3}(-[a-z0-9]{2,8})*");

    /** The process has one Application; looked up by reflection until it exists, then kept. */
    private static volatile Application app;
    /** The language the page last sent, as stored in the preferences (the only writer is this class). */
    private static volatile String storedLanguage;
    /** The preferences were read once and held no language; only setLanguage can change that now. */
    private static volatile boolean prefsChecked;
    private static volatile Lang lang;

    private I18n() {}

    /** Everything derived from one language tag, worked out once. */
    private static final class Lang {
        final String raw;
        final String tag;
        final boolean rtl;
        /** Only these two catalogs are kept; the parsed tree of the other languages is let go. */
        private volatile JSONObject selected;
        private volatile JSONObject fallback;
        private volatile boolean loaded;

        Lang(String raw) {
            this.raw = raw;
            this.tag = raw.toLowerCase(Locale.ROOT).replace('_', '-');
            this.rtl = tag.equals("ar") || tag.startsWith("ar-");
        }

        void load() throws Exception {
            JSONObject all = new JSONObject(TvTranslationsPayload.JSON);
            JSONObject sel = all.optJSONObject(tag);
            if (sel == null) {
                int dash = tag.indexOf('-');
                sel = all.optJSONObject(dash < 0 ? tag : tag.substring(0, dash));
            }
            fallback = all.getJSONObject("en");
            selected = sel;
            loaded = true;
        }
    }

    private static Application application() {
        Application a = app;
        if (a == null) {
            try {
                a = (Application) Class.forName("android.app.ActivityThread")
                        .getMethod("currentApplication").invoke(null);
            } catch (Exception ignored) { return null; }
            if (a != null) app = a;
        }
        return a;
    }

    static void setLanguage(String language) {
        if (language == null || !LANGUAGE_TAG.matcher(language).matches()) return;
        // The page sends this on every start; an unchanged language needs no preferences access.
        if (language.equals(storedLanguage)) return;
        Application a = application();
        if (a != null) {
            a.getSharedPreferences(PREFS, 0).edit().putString("language", language).apply();
            storedLanguage = language;
        }
    }

    private static String language() {
        String stored = storedLanguage;
        if (stored != null) return stored;
        Application a = application();
        String language = null;
        if (a != null) {
            if (!prefsChecked) {
                language = a.getSharedPreferences(PREFS, 0).getString("language", null);
                prefsChecked = true;
                if (language != null) storedLanguage = language;
            }
            if (language == null) language = a.getResources().getConfiguration().getLocales().get(0).toLanguageTag();
        }
        return language == null ? Locale.getDefault().toLanguageTag() : language;
    }

    private static Lang lang() {
        String raw = language();
        Lang l = lang;
        if (l == null || !l.raw.equals(raw)) lang = l = new Lang(raw);
        return l;
    }

    static boolean isRtl() {
        return lang().rtl;
    }

    static String text(String key, String... values) {
        try {
            Lang l = lang();
            if (!l.loaded) l.load();
            JSONObject selected = l.selected;
            String text = selected != null && selected.has(key) ? selected.getString(key) : l.fallback.optString(key, key);
            for (int i = 0; i + 1 < values.length; i += 2) text = text.replace("{" + values[i] + "}", values[i + 1]);
            return text;
        } catch (Exception ignored) { return key; }
    }
}
