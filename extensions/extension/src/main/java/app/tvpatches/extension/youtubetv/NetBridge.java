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
    private static final String[] TRANSLATE_ENDPOINTS = {
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=",
            "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=",
    };
    private static final Pattern LANG_PATTERN = Pattern.compile("[A-Za-z0-9_:-]{2,25}");
    private static final int MAX_BODY = 512 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 10000;
    private static final int READ_TIMEOUT_MS = 15000;

    private static final ExecutorService executor = Executors.newFixedThreadPool(4);
    private static final Handler main = new Handler(Looper.getMainLooper());

    private NetBridge() {
    }

    private static boolean isDigitsOnly(String s) {
        if (s == null || s.isEmpty()) return false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < '0' || c > '9') return false;
        }
        return true;
    }

    static void handle(String message) {
        String rest = message.substring(REQUEST_PREFIX.length());
        int space = rest.indexOf(' ');
        if (space <= 0) return;
        final String id = rest.substring(0, space);
        final String rawUrl = rest.substring(space + 1);
        if (!isDigitsOnly(id)) return;

        final URL parsedUrl = parseAllowedHttpsUrl(rawUrl);
        if (parsedUrl == null) {
            Log.w(TvScripts.TAG, "request blocked: " + rawUrl);
            deliver(id, 0, "");
            return;
        }

        final long queuedAt = SystemClock.elapsedRealtime();
        executor.execute(() -> {
            long startedAt = SystemClock.elapsedRealtime();
            int status = 0;
            String body = "";
            HttpURLConnection c = null;
            try {
                c = openConnection(parsedUrl, "GET", "FaroTV", null);
                status = c.getResponseCode();
                String contentType = c.getContentType();
                int contentLength = c.getContentLength();
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                if (in == null) {
                    body = "";
                } else {
                    byte[] raw = readBytes(in, contentLength);
                    if (status == 200
                            && contentType != null
                            && contentType.regionMatches(true, 0, "image/", 0, 6)) {
                        int semi = contentType.indexOf(';');
                        String mime = (semi > 0 ? contentType.substring(0, semi) : contentType).trim();
                        StringBuilder sb = new StringBuilder(64 + mime.length() + ((raw.length + 2) / 3) * 4);
                        sb.append("data:").append(mime).append(";base64,");
                        sb.append(Base64.encodeToString(raw, Base64.NO_WRAP));
                        body = sb.toString();
                    } else {
                        body = new String(raw, StandardCharsets.UTF_8);
                    }
                }
            } catch (Throwable t) {
                Log.w(TvScripts.TAG, "request failed: " + rawUrl + ": " + t);
            } finally {
                if (c != null) c.disconnect();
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
        if (!isDigitsOnly(id) || !LANG_PATTERN.matcher(lang).matches()) {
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
                byte[] form = ("q=" + URLEncoder.encode(text, StandardCharsets.UTF_8.name()))
                        .getBytes(StandardCharsets.UTF_8);
                int[] outStatus = new int[1];
                for (int i = 0; i < TRANSLATE_ENDPOINTS.length; i++) {
                    String ep = i == 0
                            ? TRANSLATE_ENDPOINTS[0] + srcLang + "&tl=" + dstLang + "&dt=t"
                            : TRANSLATE_ENDPOINTS[1] + srcLang + "&tl=" + dstLang;
                    String res = postForm(ep, form, outStatus);
                    status = outStatus[0];
                    body = res;
                    if (status == 200 && startsWithJsonArray(body)) {
                        break;
                    }
                }
            } catch (Throwable t) {
                Log.w(TvScripts.TAG, "translate failed: " + t);
            }
            deliver(id, status, body != null ? body : "");
        });
    }

    private static boolean startsWithJsonArray(String s) {
        if (s == null) return false;
        int len = s.length();
        int i = 0;
        while (i < len && Character.isWhitespace(s.charAt(i))) {
            i++;
        }
        return i < len && s.charAt(i) == '[';
    }

    private static HttpURLConnection openConnection(
            URL url, String method, String userAgent, byte[] formBody) throws Exception {
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        if (c instanceof HttpsURLConnection) {
            ((HttpsURLConnection) c).setSSLSocketFactory(GmsCoreSupportPatch.platformSocketFactory());
        }
        c.setRequestMethod(method);
        c.setConnectTimeout(CONNECT_TIMEOUT_MS);
        c.setReadTimeout(READ_TIMEOUT_MS);
        c.setRequestProperty("User-Agent", userAgent);
        if (formBody != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            c.setFixedLengthStreamingMode(formBody.length);
            try (OutputStream os = c.getOutputStream()) {
                os.write(formBody);
            }
        }
        return c;
    }

    private static String postForm(String url, byte[] form, int[] outStatus) {
        HttpURLConnection c = null;
        try {
            c = openConnection(new URL(url), "POST", "Mozilla/5.0", form);
            int st = c.getResponseCode();
            outStatus[0] = st;
            InputStream in = st >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) return "";
            return new String(readBytes(in, c.getContentLength()), StandardCharsets.UTF_8);
        } catch (Throwable t) {
            outStatus[0] = 0;
            return "";
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static URL parseAllowedHttpsUrl(String url) {
        try {
            URL parsed = new URL(url);
            if (!"https".equals(parsed.getProtocol())) return null;
            String host = parsed.getHost();
            if (host == null) return null;
            for (String allowed : ALLOWED_HOSTS) {
                if (allowed.equals(host)) return parsed;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static byte[] readBytes(InputStream in, int contentLength) throws Exception {
        int initialCapacity = contentLength > 0 ? Math.min(contentLength, MAX_BODY) : 8192;
        try (InputStream input = in;
             ByteArrayOutputStream out = new ByteArrayOutputStream(initialCapacity)) {
            byte[] buf = new byte[8192];
            int total = 0;
            while (total < MAX_BODY) {
                int toRead = Math.min(buf.length, MAX_BODY - total);
                int n = input.read(buf, 0, toRead);
                if (n <= 0) break;
                out.write(buf, 0, n);
                total += n;
            }
            return out.toByteArray();
        }
    }

    private static void deliver(String id, int status, String body) {
        String safeBody = body != null ? body : "";
        String quoted = JSONObject.quote(safeBody);
        StringBuilder js = new StringBuilder(48 + id.length() + quoted.length());
        js.append("window.youtv&&youtv.deliver(")
          .append(id)
          .append(',')
          .append(status)
          .append(',')
          .append(quoted)
          .append(");");
        final String script = js.toString();
        main.post(() -> TvScripts.evaluate(script));
    }
}
