package app.tvpatches.extension.youtubetv;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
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
            "raw.githubusercontent.com",        // AiSList community AI-channel filter lists
    };
    private static final int MAX_BODY = 512 * 1024;
    private static final Pattern DIGITS = Pattern.compile("[0-9]+");
    private static final Pattern LANGUAGE = Pattern.compile("[A-Za-z0-9_:-]{2,25}");
    private static final String AISLIST_PREFIX = "https://raw.githubusercontent.com/Override92/AiSList/";
    private static final int MAX_AISLIST_BODY = 4 * 1024 * 1024;
    private static final long AISLIST_CACHE_TTL_MS = 24L * 60L * 60L * 1000L;

    // Daemon workers that leave after 30 idle seconds instead of sitting in memory for the rest of the session.
    // Two pools: the tiles of a page ask DeArrow for a title and a picture each (dozens of requests at once, and
    // the AiSList download), and a request of the video that has just been opened (SponsorBlock segments, the
    // dislike count, a caption translation) used to stand in the same queue behind all of them. The background
    // pool keeps the four workers that all of it had; the other pool answers the rest at once.
    private static final ExecutorService executor = newExecutor(2, "NetBridge");
    private static final ExecutorService backgroundExecutor = newExecutor(4, "NetBridge-bg");
    private static final Handler main = new Handler(Looper.getMainLooper());

    private NetBridge() {
    }

    private static ExecutorService newExecutor(int threads, final String name) {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(threads, threads, 30L, TimeUnit.SECONDS,
                new LinkedBlockingQueue<Runnable>(), r -> {
                    Thread t = new Thread(r, name);
                    t.setDaemon(true);
                    return t;
                });
        pool.allowCoreThreadTimeOut(true);
        return pool;
    }

    /** What is not needed for the video on screen: DeArrow titles and pictures, the AiSList download. */
    static boolean isBackground(String url, String host) {
        return "dearrow-thumb.ajay.app".equals(host)
                || url.startsWith("https://sponsor.ajay.app/api/branding")
                || url.startsWith(AISLIST_PREFIX);
    }

    static void handle(String message) {
        String rest = message.substring(REQUEST_PREFIX.length());
        int space = rest.indexOf(' ');
        if (space <= 0) return;
        final String id = rest.substring(0, space);
        final String url = rest.substring(space + 1);
        if (!DIGITS.matcher(id).matches()) return;
        final String host = allowedHost(url);
        if (host == null) {
            Log.w(TvScripts.TAG, "request blocked: " + url);
            deliver(id, 0, "");
            return;
        }
        final long queuedAt = SystemClock.elapsedRealtime();
        (isBackground(url, host) ? backgroundExecutor : executor).execute(() -> {
            long startedAt = SystemClock.elapsedRealtime();
            int status = 0;
            String body = "";
            boolean isAisList = url.startsWith(AISLIST_PREFIX);
            boolean cacheIt = false;
            try {
                if (isAisList) {
                    String cached = readAisListCache(url);
                    if (cached != null) {
                        deliver(id, 200, cached);
                        return;
                    }
                }
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                if (c instanceof HttpsURLConnection) {
                    ((HttpsURLConnection) c).setSSLSocketFactory(GmsCoreSupportPatch.platformSocketFactory());
                }
                c.setConnectTimeout(10000);
                c.setReadTimeout(20000);
                c.setRequestProperty("User-Agent", "FaroTV");
                boolean done = false;
                try {
                    status = c.getResponseCode();
                    String contentType = c.getContentType();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    if (in == null) {
                        body = "";
                    } else if (isAisList && status == 200) {
                        body = readCompactAisList(in);
                        cacheIt = true;      // written after the answer is on its way
                    } else {
                        byte[] raw = readBytes(in, c.getContentLength(), MAX_BODY);
                        if (raw == null) {
                            // Over MAX_BODY: a cut-off JSON text or image is worse than none.
                            if (status < 400) status = 0;
                            body = "";
                        } else if (status == 200 && contentType != null && contentType.toLowerCase(java.util.Locale.US).startsWith("image/")) {
                            int semi = contentType.indexOf(';');
                            String mime = (semi > 0 ? contentType.substring(0, semi) : contentType).trim();
                            body = "data:" + mime + ";base64," + Base64.encodeToString(raw, Base64.NO_WRAP);
                        } else {
                            body = new String(raw, "UTF-8");
                        }
                    }
                    done = true;
                } finally {
                    // A read that went to the end leaves the connection to the pool (the next request to
                    // the same host skips the TLS handshake); disconnect() would close it. Only a failed
                    // exchange is cut off here.
                    if (!done) c.disconnect();
                }
            } catch (Throwable t) {
                Log.w(TvScripts.TAG, "request failed: " + url + ": " + t);
            }
            if (TvScripts.diagnosticsEnabled()) {
                Log.i(TvScripts.TAG, "perf-network host=" + host
                        + " queueMs=" + (startedAt - queuedAt)
                        + " fetchMs=" + (SystemClock.elapsedRealtime() - startedAt)
                        + " status=" + status + " chars=" + body.length());
            }
            deliver(id, status, body);
            // Flash writes on a TV are slow, the page does not wait for them.
            if (cacheIt) writeAisListCache(url, body);
        });
    }

    static void handleTranslate(String message) {
        String rest = message.substring(TRANSLATE_PREFIX.length());
        int s1 = rest.indexOf(' ');
        if (s1 <= 0) return;
        final String id = rest.substring(0, s1);
        // The id is pasted into a script by deliver(): only digits may get that far.
        if (!DIGITS.matcher(id).matches()) return;
        int s2 = rest.indexOf(' ', s1 + 1);
        if (s2 <= s1 + 1) {
            deliver(id, 0, "");
            return;
        }
        final String lang = rest.substring(s1 + 1, s2);
        final String jsonText = rest.substring(s2 + 1);
        if (!LANGUAGE.matcher(lang).matches()) {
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
            byte[] raw = readBytes(in, c.getContentLength(), MAX_BODY);
            if (raw == null) {
                outStatus[0] = 0;
                return "";
            }
            return new String(raw, "UTF-8");
        } catch (Throwable t) {
            outStatus[0] = 0;
            return "";
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** The host of an https URL the scripts may ask for, otherwise null. */
    static String allowedHost(String url) {
        try {
            URL parsed = new URL(url);
            if (!"https".equals(parsed.getProtocol())) return null;
            String host = parsed.getHost();
            if ("raw.githubusercontent.com".equals(host)) {
                return url.startsWith(AISLIST_PREFIX) ? host : null;
            }
            for (String allowed : ALLOWED_HOSTS) {
                if (allowed.equals(host)) return host;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static volatile File cacheDir;

    private static File aisListCacheFile(String url) {
        File dir = cacheDir;
        if (dir == null) {
            try {
                Object app = Class.forName("android.app.ActivityThread")
                        .getMethod("currentApplication")
                        .invoke(null);
                if (!(app instanceof android.content.Context)) return null;
                dir = ((android.content.Context) app).getCacheDir();
                cacheDir = dir;
            } catch (Throwable t) {
                return null;
            }
        }
        return dir == null ? null : new File(dir, "aislist_" + Integer.toHexString(url.hashCode()) + ".txt");
    }

    private static String readAisListCache(String url) {
        try {
            File f = aisListCacheFile(url);
            if (f == null || !f.isFile()) return null;
            if (System.currentTimeMillis() - f.lastModified() > AISLIST_CACHE_TTL_MS) return null;
            try (FileInputStream fis = new FileInputStream(f)) {
                return new String(readBytes(fis, (int) Math.min(f.length(), MAX_AISLIST_BODY), MAX_AISLIST_BODY), "UTF-8");
            }
        } catch (Throwable t) {
            return null;
        }
    }

    private static void writeAisListCache(String url, String content) {
        try {
            if (content == null || content.isEmpty()) return;
            File f = aisListCacheFile(url);
            if (f == null) return;
            // Through a temporary file: a kill in the middle of the write must not leave a cut-off list
            // that would then be served for a day.
            File tmp = new File(f.getPath() + "." + Thread.currentThread().getId() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(content.getBytes("UTF-8"));
            } catch (Throwable t) {
                tmp.delete();
                return;
            }
            if (!tmp.renameTo(f)) {
                f.delete();
                if (!tmp.renameTo(f)) tmp.delete();
            }
        } catch (Throwable ignored) {}
    }

    private static String readCompactAisList(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder(65536);
        try (BufferedReader br = new BufferedReader(new InputStreamReader(in, "UTF-8"), 16384)) {
            String line;
            while ((line = br.readLine()) != null) {
                String trimmed = line.trim();
                if (trimmed.isEmpty() || trimmed.charAt(0) == '!') continue;
                if (sb.length() > 0) sb.append('\n');
                sb.append(trimmed);
                if (sb.length() > MAX_AISLIST_BODY) break;
            }
        }
        return sb.toString();
    }

    /** The body, or null when it is longer than maxBytes. */
    private static byte[] readBytes(InputStream in, int expectedLength, int maxBytes) throws Exception {
        try (InputStream input = in) {
            // Sized from Content-Length when known: thumbnails run to hundreds of KB, and growing
            // the buffer from 32 bytes copied them over and over.
            ByteArrayOutputStream out = new ByteArrayOutputStream(
                    expectedLength > 0 ? Math.min(expectedLength, maxBytes + 8192) : 8192);
            byte[] buf = new byte[8192];
            int n;
            while ((n = input.read(buf)) != -1) {
                out.write(buf, 0, n);
                if (out.size() > maxBytes) return null;
            }
            return out.toByteArray();
        }
    }

    private static void deliver(String id, int status, String body) {
        final String js = deliverScript(id, status, body);
        main.post(() -> TvScripts.evaluate(js));
    }

    /**
     * "window.youtv&&youtv.deliver(id,status,"body");" built in one pass. The body is up to 4 MB
     * (AiSList); quote(), two replace() calls and a concatenation made five copies of it. Slash is
     * not escaped, and U+2028/U+2029 are, because older script engines treat them as line ends
     * inside a string literal.
     */
    static String deliverScript(String id, int status, String body) {
        int n = body.length();
        StringBuilder sb = new StringBuilder(n + 64);
        sb.append("window.youtv&&youtv.deliver(").append(id).append(',').append(status).append(",\"");
        int from = 0;
        for (int i = 0; i < n; i++) {
            char ch = body.charAt(i);
            if (ch >= 0x20 && ch != '"' && ch != '\\' && ch != 0x2028 && ch != 0x2029) continue;
            sb.append(body, from, i);
            from = i + 1;
            switch (ch) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                default:
                    sb.append("\\u");
                    for (int shift = 12; shift >= 0; shift -= 4) sb.append("0123456789abcdef".charAt((ch >> shift) & 15));
            }
        }
        return sb.append(body, from, n).append("\");").toString();
    }
}
