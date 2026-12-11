package app.tvpatches.extension.youtubetv;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

import javax.net.ssl.HttpsURLConnection;

/**
 * Requests for the page scripts. youtube.com/tv's Content Security Policy blocks requests to
 * other sites, so youtv.request() in runtime.js asks the app ("@req <id> <url>" through the
 * title channel) and the answer goes back with youtv.deliver(id, status, body).
 * Only HTTPS GET requests to the hosts below are made.
 */
final class NetBridge {
    static final String REQUEST_PREFIX = "@req ";
    static final String TRANSLATE_PREFIX = "@tx ";

    private static final String[] ALLOWED_HOSTS = {
            "sponsor.ajay.app",                 // SponsorBlock & DeArrow branding
            "dearrow-thumb.ajay.app",           // DeArrow thumbnails (returned as data: URI for CSP)
            "returnyoutubedislikeapi.com",      // Return YouTube Dislike
            "translate.googleapis.com",         // Caption auto-translation fallback
    };
    private static final int MAX_BODY = 512 * 1024;
    private static final Pattern ID_PATTERN = Pattern.compile("[0-9]{1,12}");
    private static final Pattern LANG_PATTERN = Pattern.compile("[A-Za-z0-9_:-]{2,25}");

    private static final ExecutorService executor = Executors.newFixedThreadPool(4);
    private static final Handler main = new Handler(Looper.getMainLooper());

    private NetBridge() {
    }

    static void handle(String message) {
        String rest = message.substring(REQUEST_PREFIX.length());
        int space = rest.indexOf(' ');
        if (space <= 0) return;
        final String id = rest.substring(0, space);
        final String url = rest.substring(space + 1);
        if (!ID_PATTERN.matcher(id).matches()) return;
        final URL parsedUrl = parseAllowedUrl(url);
        if (parsedUrl == null) {
            Log.w(TvScripts.TAG, "request blocked: " + url);
            deliver(id, 0, "");
            return;
        }
        final long queuedAt = SystemClock.elapsedRealtime();
        executor.execute(() -> {
            long startedAt = SystemClock.elapsedRealtime();
            int status = 0;
            String body = "";
            try {
                HttpURLConnection c = (HttpURLConnection) parsedUrl.openConnection();
                if (c instanceof HttpsURLConnection) {
                    ((HttpsURLConnection) c).setSSLSocketFactory(GmsCoreSupportPatch.platformSocketFactory());
                }
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(10000);
                c.setReadTimeout(15000);
                c.setRequestProperty("User-Agent", "FaroTV");
                try {
                    status = c.getResponseCode();
                    String contentType = c.getContentType();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    if (in == null) {
                        body = "";
                    } else {
                        byte[] raw = readBytes(in, c.getContentLength());
                        if (raw == null) {
                            status = 0;
                            body = "";
                        } else if (status == 200 && contentType != null && contentType.toLowerCase(Locale.US).startsWith("image/")) {
                            int semi = contentType.indexOf(';');
                            String mime = (semi > 0 ? contentType.substring(0, semi) : contentType).trim();
                            body = "data:" + mime + ";base64," + Base64.encodeToString(raw, Base64.NO_WRAP);
                        } else {
                            body = new String(raw, StandardCharsets.UTF_8);
                        }
                    }
                } finally {
                    c.disconnect();
                }
            } catch (Throwable t) {
                Log.w(TvScripts.TAG, "request failed: " + url + ": " + t);
            }
            if (TvScripts.diagnosticsEnabled()) {
                Log.i(TvScripts.TAG, "perf-network host=" + parsedUrl.getHost()
                        + " queueMs=" + (startedAt - queuedAt)
                        + " fetchMs=" + (SystemClock.elapsedRealtime() - startedAt)
                        + " status=" + status + " chars=" + body.length());
            }
            deliver(id, status, body);
        });
    }

    static void handleTranslate(String message) {
        String rest = message.substring(TRANSLATE_PREFIX.length());
        int s1 = rest.indexOf(' ');
        if (s1 <= 0) return;
        final String id = rest.substring(0, s1);
        int s2 = rest.indexOf(' ', s1 + 1);
        if (s2 <= s1 + 1) return;
        final String lang = rest.substring(s1 + 1, s2);
        final String jsonText = rest.substring(s2 + 1);
        if (!ID_PATTERN.matcher(id).matches() || !LANG_PATTERN.matcher(lang).matches()) {
            deliver(id, 0, "");
            return;
        }
        final String srcLang;
        final String dstLang;
        int colon = lang.indexOf(':');
        if (colon > 0 && colon < lang.length() - 1) {
            srcLang = lang.substring(0, colon);
            dstLang = lang.substring(colon + 1);
        } else {
            srcLang = "auto";
            dstLang = lang;
        }
        final String text;
        try {
            text = new JSONArray("[" + jsonText + "]").getString(0);
        } catch (Throwable t) {
            Log.w(TvScripts.TAG, "translate decode failed: " + t);
            deliver(id, 0, "");
            return;
        }
        executor.execute(() -> {
            int status = 0;
            String body = "";
            try {
                byte[] form = ("q=" + URLEncoder.encode(text, "UTF-8")).getBytes("UTF-8");
                String[] endpoints = {
                        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" + srcLang + "&tl=" + dstLang + "&dt=t",
                        "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=" + srcLang + "&tl=" + dstLang
                };
                for (String ep : endpoints) {
                    int[] outStatus = new int[1];
                    String res = postForm(ep, form, outStatus);
                    status = outStatus[0];
                    body = res;
                    if (status == 200 && body != null && body.length() > 2 && body.trim().startsWith("[")) {
                        break;
                    }
                }
            } catch (Throwable t) {
                Log.w(TvScripts.TAG, "translate failed: " + t);
            }
            deliver(id, status, body != null ? body : "");
        });
    }

    private static String postForm(String url, byte[] form, int[] outStatus) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            if (c instanceof HttpsURLConnection) {
                ((HttpsURLConnection) c).setSSLSocketFactory(GmsCoreSupportPatch.platformSocketFactory());
            }
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0");
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            c.setFixedLengthStreamingMode(form.length);
            try (OutputStream os = c.getOutputStream()) {
                os.write(form);
            }
            int st = c.getResponseCode();
            outStatus[0] = st;
            InputStream in = st >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) return "";
            byte[] raw = readBytes(in, c.getContentLength());
            if (raw == null) {
                outStatus[0] = 0;
                return "";
            }
            return new String(raw, StandardCharsets.UTF_8);
        } catch (Throwable t) {
            outStatus[0] = 0;
            return "";
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static URL parseAllowedUrl(String url) {
        try {
            URL parsed = new URL(url);
            if (!"https".equalsIgnoreCase(parsed.getProtocol())) return null;
            String host = parsed.getHost();
            if (host == null) return null;
            for (String allowed : ALLOWED_HOSTS) {
                if (allowed.equalsIgnoreCase(host)) return parsed;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static byte[] readBytes(InputStream in, int contentLength) throws Exception {
        if (contentLength > MAX_BODY) {
            try { in.close(); } catch (Exception ignored) {}
            return null;
        }
        try (InputStream input = in) {
            int initialCap = (contentLength > 0 && contentLength <= MAX_BODY) ? contentLength : 8192;
            ByteArrayOutputStream out = new ByteArrayOutputStream(initialCap);
            byte[] buf = new byte[8192];
            int n;
            while ((n = input.read(buf)) > 0) {
                if (out.size() + n > MAX_BODY) return null;
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    private static void deliver(String id, int status, String body) {
        final String js = "window.youtv&&youtv.deliver(" + id + "," + status + "," + JSONObject.quote(body) + ");";
        main.post(() -> TvScripts.evaluate(js));
    }
}
