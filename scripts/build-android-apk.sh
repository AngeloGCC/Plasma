#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="/home/angelo/Plasma"
MOBILE_DIR="$ROOT_DIR/mobile/plasma-android"
RELEASE_DIR="$ROOT_DIR/release"
SDK_DIR="/home/angelo/.local/share/android-sdk"
JAVA_DIR="$(mise where java@temurin-21)"
LIVE_URL="${1:-${PLASMA_PAGES_URL:-}}"

export JAVA_HOME="$JAVA_DIR"
export ANDROID_HOME="$SDK_DIR"
export ANDROID_SDK_ROOT="$SDK_DIR"
export PATH="$JAVA_HOME/bin:$SDK_DIR/cmdline-tools/latest/bin:$SDK_DIR/platform-tools:$PATH"

mkdir -p "$MOBILE_DIR/www" "$RELEASE_DIR"

echo "============================================================"
if [ -n "$LIVE_URL" ]; then
  echo "Compilando APK Android OTA (atualiza automático): Plasma -> $LIVE_URL"
else
  echo "Compilando APK Android embutido: Plasma (com.plasma.streaming)"
fi
echo "============================================================"

# Copia o frontend estático completo (sem incluir o .apk para não embutir recursivamente)
rm -rf "$MOBILE_DIR/www"/*
cp -a "$ROOT_DIR/public/." "$MOBILE_DIR/www/"
rm -f "$MOBILE_DIR/www/"*.apk

cat > "$MOBILE_DIR/package.json" <<'EOF'
{
  "name": "plasma-android",
  "version": "2.5.0",
  "private": true,
  "dependencies": {
    "@capacitor/core": "^7.2.0",
    "@capacitor/android": "^7.2.0"
  },
  "devDependencies": {
    "@capacitor/cli": "^7.2.0"
  }
}
EOF

SERVER_URL_LINE=""
if [ -n "$LIVE_URL" ]; then
  SERVER_URL_LINE="\"url\": \"$LIVE_URL\","
fi

cat > "$MOBILE_DIR/capacitor.config.json" <<EOF
{
  "appId": "com.plasma.streaming",
  "appName": "Plasma",
  "webDir": "www",
  "server": {
    ${SERVER_URL_LINE}
    "cleartext": false,
    "androidScheme": "https",
    "allowNavigation": [
      "*.github.io",
      "*.supabase.co",
      "api.themoviedb.org",
      "image.tmdb.org",
      "archive.org",
      "*.archive.org",
      "opensubtitles-v3.strem.io",
      "vidsrc.sh",
      "*.vidsrc.sh",
      "vidlink.pro",
      "vidfast.vc",
      "vidrock.net",
      "vidnest.fun",
      "multiembed.mov"
    ]
  },
  "android": {
    "backgroundColor": "#06060a",
    "allowMixedContent": true
  }
}
EOF

cd "$MOBILE_DIR"
if [ ! -d "$MOBILE_DIR/node_modules" ]; then
  npm install --no-audit --no-fund
fi
if [ ! -d "$MOBILE_DIR/android" ]; then
  npx cap add android
fi
npx cap sync android

# Ícone oficial do Plasma
ICON_SRC="$ROOT_DIR/build/icon.png"
if [ ! -f "$ICON_SRC" ]; then
  ICON_SRC="$ROOT_DIR/public/icon-512.png"
fi
if [ -f "$ICON_SRC" ]; then
  for d in mipmap-mdpi mipmap-hdpi mipmap-xhdpi mipmap-xxhdpi mipmap-xxxhdpi; do
    mkdir -p "$MOBILE_DIR/android/app/src/main/res/$d"
    cp -f "$ICON_SRC" "$MOBILE_DIR/android/app/src/main/res/$d/ic_launcher.png"
    cp -f "$ICON_SRC" "$MOBILE_DIR/android/app/src/main/res/$d/ic_launcher_round.png"
    cp -f "$ICON_SRC" "$MOBILE_DIR/android/app/src/main/res/$d/ic_launcher_foreground.png"
  done
fi

# Tema escuro #06060a
if [ -f "$MOBILE_DIR/android/app/src/main/res/values/colors.xml" ]; then
  sed -i 's/#[0-9a-fA-F]\{6\}/#06060a/g' "$MOBILE_DIR/android/app/src/main/res/values/colors.xml" || true
fi

# Gera lista dedicada de bloqueio Anti-Pornô (HaGeZi NSFW) + Adblock (Peter Lowe) embutida no APK
SHIELD_DIR="$MOBILE_DIR/android/app/src/main/assets"
mkdir -p "$SHIELD_DIR"
SHIELD_FILE="$SHIELD_DIR/shield_domains.txt"
echo "Atualizando lista nativa Anti-Pornô + Adblock do APK..."
{
  curl -fsSL --max-time 20 "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/nsfw.txt" 2>/dev/null \
    | sed -n 's/^||\([^/^]*\)\^$/\1/p' || true
  curl -fsSL --max-time 15 "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0" 2>/dev/null \
    | grep -E '^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$' || true
} | tr '[:upper:]' '[:lower:]' | sort -u > "$SHIELD_FILE.tmp" || true
if [ -s "$SHIELD_FILE.tmp" ]; then
  mv -f "$SHIELD_FILE.tmp" "$SHIELD_FILE"
  echo "Escudo nativo Android pronto: $(wc -l < "$SHIELD_FILE") domínios bloqueados (NSFW + Ads)."
else
  rm -f "$SHIELD_FILE.tmp"
  touch "$SHIELD_FILE"
fi

# MainActivity.java com Escudo Nativo Anti-Pornô + Adblock + Anti-Popup + Fullscreen real no vídeo
MAIN_JAVA="$MOBILE_DIR/android/app/src/main/java/com/plasma/streaming/MainActivity.java"
mkdir -p "$(dirname "$MAIN_JAVA")"
cat > "$MAIN_JAVA" <<'EOF'
package com.plasma.streaming;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.InputStreamReader;
import java.util.Collections;
import java.util.Set;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebViewClient;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String APP_VERSION = "2.8.0";
    private static final int MAX_CAPTURED_STREAMS = 10;
    private static final Set<String> BLOCKED_DOMAINS = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private static volatile boolean shieldLoaded = false;

    // Bloqueio instantâneo desde o milissegundo 0 (redes adultas, pornografia, popunders, apostas, golpes SMS e redirecionadores)
    private static final Pattern INSTANT_SHIELD_RE = Pattern.compile(
        "(yourbestplace\\.top|pulsevideo|\\/click\\?.*(?:zone|aff|subid|offer|clickid|campaign)|popads|popcash|propeller|monetag|adsterra|hilltopads|adskeeper|bidgear|ad-maven|exoclick|exosrv|juicyads|trafficjunky|trafficfactory|plugrush|ero-advertising|adxpansion|crakrevenue|awempire|doubleclick|googlesyndication|googletagservices|onclickalgo|onclickperformance|onclck|onclickmega|clickfuse|clickadu|clksite|adsco|histats|taboola|outbrain|mgid|revcontent|criteo|bet365|1xbet|betano|sportingbet|blaze\\.com|tigrinho|cassino|casino|acscdn|wpadmngr|pushwelcome|notifpush|realsrv|tsyndicate|magsrv|pemsrv|betterbanner|adtng|popunder|pornhub|xvideos|xnxx|xhamster|redtube|youporn|spankbang|eporner|chaturbate|stripchat|bongacams|livejasmin|camsoda|cam4|myfreecams|onlyfans|jerkmate|imlive|brazzers|bangbros|naughtyamerica|adultfriendfinder|rule34|nhentai|hanime|e-hentai|hentai|porn|xxx|nsfw|fapello|camgirl)",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern M3U8_URI_ATTR_RE = Pattern.compile("URI=\"([^\"]+)\"");
    private static final String HARVEST_AUTOPLAY_JS =
        "(() => { try {" +
        "  document.querySelectorAll('video').forEach((v) => { v.muted = true; if (v.paused && (v.readyState >= 1 || v.currentSrc || v.src)) v.play().catch(() => {}); });" +
        "  if (typeof window.jwplayer === 'function') { try { const jw = window.jwplayer(); if (jw && jw.setMute) jw.setMute(true); if (jw && jw.play) jw.play(true); } catch {} }" +
        "  const sels = ['#bigPlay','.jw-bigplay','#pl_but','#pl_but_background','#play_button','#play-button','.play-button','.play-btn','.vjs-big-play-button','.jw-display-icon-container','.plyr__control--overlaid','button[aria-label=\"Play\" i]'];" +
        "  for (const s of sels) { const el = document.querySelector(s); if (el) { el.click(); break; } }" +
        "} catch {} })();";

    private final List<JSONObject> capturedStreams = new CopyOnWriteArrayList<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView harvesterWebView = null;
    private volatile String currentHarvestUrl = "";
    private volatile int relayPort = 0;
    private ServerSocket relaySocket = null;
    private final ExecutorService relayPool = Executors.newCachedThreadPool();

    private class PlasmaAppBridge {
        @JavascriptInterface
        public boolean isNativeApp() {
            return true;
        }
        @JavascriptInterface
        public String getVersion() {
            return APP_VERSION;
        }
        @JavascriptInterface
        public boolean hasHarvester() {
            return true;
        }
        @JavascriptInterface
        public String getRelayBaseUrl() {
            int p = relayPort;
            return p > 0 ? ("http://127.0.0.1:" + p) : "";
        }
        @JavascriptInterface
        public void startHarvest(final String url) {
            if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) return;
            clearCapturedStreamsInternal();
            currentHarvestUrl = url;
            mainHandler.post(() -> {
                ensureHarvesterWebView();
                if (harvesterWebView != null) {
                    harvesterWebView.loadUrl("about:blank");
                    harvesterWebView.loadUrl(url);
                }
            });
        }
        @JavascriptInterface
        public void stopHarvest() {
            currentHarvestUrl = "";
            mainHandler.post(() -> {
                if (harvesterWebView != null) {
                    harvesterWebView.stopLoading();
                    harvesterWebView.loadUrl("about:blank");
                }
            });
        }
        @JavascriptInterface
        public String getCapturedStreams() {
            try {
                JSONObject res = new JSONObject();
                JSONArray arr = new JSONArray();
                for (JSONObject o : capturedStreams) arr.put(o);
                res.put("count", arr.length());
                res.put("streams", arr);
                return res.toString();
            } catch (Exception e) {
                return "{\"count\":0,\"streams\":[]}";
            }
        }
        @JavascriptInterface
        public void clearCapturedStreams() {
            clearCapturedStreamsInternal();
        }
    }

    private void clearCapturedStreamsInternal() {
        capturedStreams.clear();
    }

    private void recordCapturedStream(String rawUrl, String referer, String origin) {
        if (rawUrl == null || (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))) return;
        String lower = rawUrl.toLowerCase();
        if (!lower.contains(".m3u8")) return;
        try {
            Uri uri = Uri.parse(rawUrl);
            if (isBlockedUri(uri)) return;
            String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
            String finalRef = (referer != null && !referer.isEmpty()) ? referer : currentHarvestUrl;

            JSONObject entry = new JSONObject();
            entry.put("url", rawUrl);
            entry.put("host", host);
            entry.put("referer", finalRef != null ? finalRef : "");
            entry.put("origin", origin != null ? origin : "");
            entry.put("timestamp", System.currentTimeMillis());

            // Deduplica por URL e mantém buffer circular das últimas 10 capturas
            for (int i = capturedStreams.size() - 1; i >= 0; i--) {
                if (rawUrl.equals(capturedStreams.get(i).optString("url"))) {
                    capturedStreams.remove(i);
                }
            }
            capturedStreams.add(0, entry);
            while (capturedStreams.size() > MAX_CAPTURED_STREAMS) {
                capturedStreams.remove(capturedStreams.size() - 1);
            }

            JSONObject payload = new JSONObject();
            payload.put("entry", entry);
            JSONArray arr = new JSONArray();
            for (JSONObject o : capturedStreams) arr.put(o);
            payload.put("count", arr.length());
            payload.put("streams", arr);

            final String jsPayload = payload.toString();
            mainHandler.post(() -> {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "window.__onPlasmaAndroidStreamCaptured && window.__onPlasmaAndroidStreamCaptured(" + jsPayload + ");",
                        null
                    );
                }
            });
        } catch (Exception ignored) {}
    }

    private void ensureHarvesterWebView() {
        if (harvesterWebView != null) return;
        try {
            WebView hwv = new WebView(this);
            WebSettings ws = hwv.getSettings();
            ws.setJavaScriptEnabled(true);
            ws.setDomStorageEnabled(true);
            ws.setMediaPlaybackRequiresUserGesture(false);
            ws.setSupportMultipleWindows(true);
            ws.setJavaScriptCanOpenWindowsAutomatically(false);
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            ws.setCacheMode(WebSettings.LOAD_DEFAULT);

            hwv.setAlpha(0f);
            hwv.setTranslationX(-10000f);
            hwv.setClickable(false);
            hwv.setFocusable(false);

            hwv.setWebChromeClient(new WebChromeClient() {
                @Override
                public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                    return false;
                }
            });

            hwv.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if (request != null && request.getUrl() != null) {
                        Uri uri = request.getUrl();
                        if (isBlockedUri(uri)) {
                            return new WebResourceResponse(
                                "text/plain",
                                "utf-8",
                                204,
                                "Blocked by Plasma Shield",
                                Collections.emptyMap(),
                                new ByteArrayInputStream(new byte[0])
                            );
                        }
                        String u = uri.toString();
                        if (u.toLowerCase().contains(".m3u8")) {
                            Map<String, String> hdrs = request.getRequestHeaders();
                            String ref = "";
                            String orig = "";
                            if (hdrs != null) {
                                for (Map.Entry<String, String> e : hdrs.entrySet()) {
                                    if ("referer".equalsIgnoreCase(e.getKey())) ref = e.getValue();
                                    else if ("origin".equalsIgnoreCase(e.getKey())) orig = e.getValue();
                                }
                            }
                            recordCapturedStream(u, ref, orig);
                        }
                    }
                    return super.shouldInterceptRequest(view, request);
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (request == null || request.getUrl() == null) return true;
                    Uri uri = request.getUrl();
                    String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                    if (!"https".equals(scheme) && !"http".equals(scheme)) return true;
                    if (isBlockedUri(uri)) return true;
                    String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
                    return !isAllowedPlayerHost(host) && request.hasGesture();
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    if (url == null || "about:blank".equals(url)) return;
                    int[] delays = new int[]{700, 2400, 5500, 9000};
                    for (int d : delays) {
                        mainHandler.postDelayed(() -> {
                            if (harvesterWebView != null && !currentHarvestUrl.isEmpty()) {
                                harvesterWebView.evaluateJavascript(HARVEST_AUTOPLAY_JS, null);
                            }
                        }, d);
                    }
                }
            });

            FrameLayout decor = (FrameLayout) getWindow().getDecorView();
            decor.addView(hwv, new FrameLayout.LayoutParams(1280, 720));
            harvesterWebView = hwv;
        } catch (Exception ignored) {}
    }

    // Mini relay HTTP local (127.0.0.1) para CORS + Referer + rewrite de .m3u8 no hls.js do APK Android
    private void startLocalRelayServer() {
        if (relaySocket != null && !relaySocket.isClosed()) return;
        new Thread(() -> {
            try {
                relaySocket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
                relayPort = relaySocket.getLocalPort();
                while (!relaySocket.isClosed()) {
                    final Socket client = relaySocket.accept();
                    relayPool.execute(() -> handleRelayClient(client));
                }
            } catch (Exception ignored) {}
        }, "plasma-local-relay").start();
    }

    private void handleRelayClient(Socket socket) {
        try {
            socket.setSoTimeout(15000);
            BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            String reqLine = reader.readLine();
            if (reqLine == null || reqLine.isEmpty()) return;
            String[] parts = reqLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0].toUpperCase();
            String fullPath = parts[1];

            String rangeHeader = null;
            String hLine;
            while ((hLine = reader.readLine()) != null && !hLine.isEmpty()) {
                int colon = hLine.indexOf(':');
                if (colon > 0 && "range".equalsIgnoreCase(hLine.substring(0, colon).trim())) {
                    rangeHeader = hLine.substring(colon + 1).trim();
                }
            }

            OutputStream rawOut = new BufferedOutputStream(socket.getOutputStream());
            if ("OPTIONS".equals(method)) {
                sendSimpleResponse(rawOut, 204, "No Content", "text/plain", new byte[0]);
                return;
            }
            if (!fullPath.startsWith("/relay?")) {
                sendSimpleResponse(rawOut, 404, "Not Found", "text/plain", "Not found".getBytes(StandardCharsets.UTF_8));
                return;
            }

            Map<String, String> params = parseQueryParams(fullPath.substring("/relay?".length()));
            String targetUrl = params.get("u");
            String refUrl = params.get("r");
            if (targetUrl == null || (!targetUrl.startsWith("https://") && !targetUrl.startsWith("http://"))) {
                sendSimpleResponse(rawOut, 400, "Bad Request", "text/plain", "Bad URL".getBytes(StandardCharsets.UTF_8));
                return;
            }
            String originHeader = "";
            if (refUrl != null && !refUrl.isEmpty()) {
                try {
                    URL ru = new URL(refUrl);
                    originHeader = ru.getProtocol() + "://" + ru.getHost() + (ru.getPort() > 0 ? ":" + ru.getPort() : "");
                } catch (Exception ignored) {}
            }

            HttpURLConnection conn = openFollowingRedirects(targetUrl, method, refUrl, originHeader, rangeHeader, 5);
            if (conn == null) {
                sendSimpleResponse(rawOut, 502, "Bad Gateway", "text/plain", "Upstream error".getBytes(StandardCharsets.UTF_8));
                return;
            }

            int status = conn.getResponseCode();
            String finalUrl = conn.getURL().toString();
            String cType = conn.getContentType() != null ? conn.getContentType() : "application/octet-stream";
            boolean isM3u8 = cType.toLowerCase().contains("mpegurl") || cType.toLowerCase().contains("m3u8") || finalUrl.toLowerCase().contains(".m3u8");

            InputStream in = (status >= 200 && status < 400) ? conn.getInputStream() : conn.getErrorStream();
            if (isM3u8 && status >= 200 && status < 300 && "GET".equals(method) && in != null) {
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1 && bos.size() < 8 * 1024 * 1024) {
                    bos.write(buf, 0, n);
                }
                in.close();
                conn.disconnect();
                String rewritten = rewriteM3u8(bos.toString("UTF-8"), finalUrl, refUrl);
                sendSimpleResponse(rawOut, status, "OK", "application/vnd.apple.mpegurl; charset=utf-8", rewritten.getBytes(StandardCharsets.UTF_8));
                return;
            }

            StringBuilder headers = new StringBuilder();
            headers.append("HTTP/1.1 ").append(status).append(" OK\r\n");
            headers.append("Content-Type: ").append(cType).append("\r\n");
            headers.append("Access-Control-Allow-Origin: *\r\n");
            headers.append("Cache-Control: no-store\r\n");
            long cLen = conn.getContentLengthLong();
            if (cLen >= 0) headers.append("Content-Length: ").append(cLen).append("\r\n");
            String cRange = conn.getHeaderField("Content-Range");
            if (cRange != null) headers.append("Content-Range: ").append(cRange).append("\r\n");
            String aRanges = conn.getHeaderField("Accept-Ranges");
            if (aRanges != null) headers.append("Accept-Ranges: ").append(aRanges).append("\r\n");
            headers.append("Connection: close\r\n\r\n");
            rawOut.write(headers.toString().getBytes(StandardCharsets.UTF_8));

            if (in != null && !"HEAD".equals(method)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) {
                    rawOut.write(buf, 0, n);
                }
                in.close();
            }
            rawOut.flush();
            conn.disconnect();
        } catch (Exception ignored) {
        } finally {
            try { socket.close(); } catch (Exception ignored) {}
        }
    }

    private HttpURLConnection openFollowingRedirects(String urlStr, String method, String refUrl, String originHeader, String rangeHeader, int left) throws Exception {
        String cur = urlStr;
        for (int i = 0; i <= left; i++) {
            URL u = new URL(cur);
            String host = u.getHost() != null ? u.getHost().toLowerCase() : "";
            if (host.equals("127.0.0.1") || host.equals("localhost") || host.equals("0.0.0.0")) return null;
            HttpURLConnection conn = (HttpURLConnection) u.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(15000);
            conn.setRequestMethod("HEAD".equals(method) ? "HEAD" : "GET");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36");
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (refUrl != null && !refUrl.isEmpty()) conn.setRequestProperty("Referer", refUrl);
            if (originHeader != null && !originHeader.isEmpty()) conn.setRequestProperty("Origin", originHeader);
            if (rangeHeader != null && !rangeHeader.isEmpty()) conn.setRequestProperty("Range", rangeHeader);
            int code = conn.getResponseCode();
            if ((code == 301 || code == 302 || code == 303 || code == 307 || code == 308) && i < left) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) return null;
                cur = new URL(u, loc).toString();
                continue;
            }
            return conn;
        }
        return null;
    }

    private String rewriteM3u8(String body, String baseUrl, String refUrl) {
        String[] lines = body.split("\\r?\\n");
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            String t = line.trim();
            if (t.isEmpty()) {
                out.append(line).append("\n");
            } else if (t.startsWith("#")) {
                Matcher m = M3U8_URI_ATTR_RE.matcher(line);
                StringBuffer sb = new StringBuffer();
                while (m.find()) {
                    m.appendReplacement(sb, Matcher.quoteReplacement("URI=\"" + toLocalRelayUrl(m.group(1), baseUrl, refUrl) + "\""));
                }
                m.appendTail(sb);
                out.append(sb).append("\n");
            } else {
                out.append(toLocalRelayUrl(t, baseUrl, refUrl)).append("\n");
            }
        }
        return out.toString();
    }

    private String toLocalRelayUrl(String rawUri, String baseUrl, String refUrl) {
        try {
            if (rawUri == null || rawUri.isEmpty() || rawUri.startsWith("data:")) return rawUri;
            String abs = new URL(new URL(baseUrl), rawUri).toString();
            String encodedU = URLEncoder.encode(abs, "UTF-8");
            String encodedR = (refUrl != null && !refUrl.isEmpty()) ? ("&r=" + URLEncoder.encode(refUrl, "UTF-8")) : "";
            return "http://127.0.0.1:" + relayPort + "/relay?u=" + encodedU + encodedR;
        } catch (Exception e) {
            return rawUri;
        }
    }

    private Map<String, String> parseQueryParams(String qs) {
        Map<String, String> map = new HashMap<>();
        if (qs == null || qs.isEmpty()) return map;
        for (String pair : qs.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                try {
                    map.put(URLDecoder.decode(pair.substring(0, eq), "UTF-8"), URLDecoder.decode(pair.substring(eq + 1), "UTF-8"));
                } catch (Exception ignored) {}
            }
        }
        return map;
    }

    private void sendSimpleResponse(OutputStream out, int code, String reason, String cType, byte[] body) throws Exception {
        String h = "HTTP/1.1 " + code + " " + reason + "\r\n"
            + "Content-Type: " + cType + "\r\n"
            + "Content-Length: " + body.length + "\r\n"
            + "Access-Control-Allow-Origin: *\r\n"
            + "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
            + "Cache-Control: no-store\r\n"
            + "Connection: close\r\n\r\n";
        out.write(h.getBytes(StandardCharsets.UTF_8));
        if (body.length > 0) out.write(body);
        out.flush();
    }

    private View customFullscreenView = null;
    private WebChromeClient.CustomViewCallback customFullscreenCallback = null;

    // TRAVA DE NÍVEL DE SISTEMA (Android OS): impede fisicamente que qualquer anúncio/player abra o Chrome ou outro app!
    private boolean isBlockedExternalIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action) || "android.intent.action.VIEW".equals(action)) {
            Uri data = intent.getData();
            if (data == null) return true;
            String host = data.getHost() != null ? data.getHost().toLowerCase() : "";
            String path = data.getPath() != null ? data.getPath() : "";
            // Permite apenas abrir links oficiais de download do próprio Plasma
            if (host.equals("github.com") && path.startsWith("/AngeloGCC/Plasma")) {
                return false;
            }
            if (host.equals("angelogcc.github.io") && path.endsWith(".apk")) {
                return false;
            }
            return true; // BLOQUEIA 100% dos redirecionamentos para Chrome / sites de anúncio!
        }
        return false;
    }

    @Override
    public void startActivity(Intent intent) {
        if (isBlockedExternalIntent(intent)) return;
        super.startActivity(intent);
    }

    @Override
    public void startActivity(Intent intent, Bundle options) {
        if (isBlockedExternalIntent(intent)) return;
        super.startActivity(intent, options);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        loadShieldListAsync();
        startLocalRelayServer();
        configureSystemBars();

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView wv = getBridge().getWebView();
            WebSettings ws = wv.getSettings();
            ws.setMediaPlaybackRequiresUserGesture(false);
            ws.setDomStorageEnabled(true);
            ws.setJavaScriptEnabled(true);
            // CRÍTICO no Android WebView: setSupportMultipleWindows(true) faz TODO window.open / target="_blank"
            // cair em onCreateWindow(), onde retornamos false para MATAR 100% dos popups/anúncios de clique!
            ws.setSupportMultipleWindows(true);
            ws.setJavaScriptCanOpenWindowsAutomatically(false);
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            ws.setCacheMode(WebSettings.LOAD_DEFAULT);
            // Mantém o User-Agent 100% puro do Chrome Mobile (evita rejeição em players) e expõe flag nativa via JS Bridge
            wv.addJavascriptInterface(new PlasmaAppBridge(), "PlasmaAndroidApp");

            // Escudo nativo blindado: usa getBridge().setWebViewClient para Capacitor nunca sobrescrever
            getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if (request != null && request.getUrl() != null && isBlockedUri(request.getUrl())) {
                        return new WebResourceResponse(
                            "text/plain",
                            "utf-8",
                            204,
                            "Blocked by Plasma Shield",
                            Collections.emptyMap(),
                            new ByteArrayInputStream(new byte[0])
                        );
                    }
                    return super.shouldInterceptRequest(view, request);
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (request == null || request.getUrl() == null) return true;
                    Uri uri = request.getUrl();
                    String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                    // Bloqueia esquemas de sequestro (intent://, market://, tel:, etc.)
                    if (!"https".equals(scheme) && !"http".equals(scheme)) {
                        return true;
                    }
                    if (isBlockedUri(uri)) {
                        return true;
                    }
                    String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
                    // Navegação do frame principal: só permite ficar no próprio Plasma (ou GitHub Releases para baixar)
                    if (request.isForMainFrame()) {
                        if (host.equals("angelogcc.github.io") || host.equals("localhost") || host.equals("127.0.0.1")) {
                            return false;
                        }
                        if (host.equals("github.com") && uri.getPath() != null && uri.getPath().startsWith("/AngeloGCC/Plasma/releases")) {
                            return super.shouldOverrideUrlLoading(view, request);
                        }
                        // Bloqueia SILENCIOSAMENTE qualquer tentativa de anúncio sequestrar o app, abrir tela cinza ou abrir o Chrome!
                        return true;
                    }
                    // Subframe (iframe do player): bloqueia cliques-sequestro (hasGesture) para fora de domínios de vídeo conhecidos
                    if (request.hasGesture() && !isAllowedPlayerHost(host)) {
                        return true;
                    }
                    return false;
                }

                @SuppressWarnings("deprecation")
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    if (url == null) return true;
                    Uri uri = Uri.parse(url);
                    if (isBlockedUri(uri)) return true;
                    String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
                    if (host.equals("angelogcc.github.io") || host.equals("localhost") || host.equals("127.0.0.1")) {
                        return false;
                    }
                    return true;
                }
            });

            // Bloqueia 100% dos popups (window.open e target="_blank") + habilita tela cheia real em paisagem no vídeo
            wv.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                    return false; // Mata 100% dos popups / popunders de clique no player!
                }

                @Override
                public void onShowCustomView(View view, CustomViewCallback callback) {
                    if (customFullscreenView != null) {
                        callback.onCustomViewHidden();
                        return;
                    }
                    customFullscreenView = view;
                    customFullscreenCallback = callback;
                    FrameLayout decor = (FrameLayout) getWindow().getDecorView();
                    decor.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    ));
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    hideSystemBars(true);
                }

                @Override
                public void onHideCustomView() {
                    if (customFullscreenView == null) return;
                    FrameLayout decor = (FrameLayout) getWindow().getDecorView();
                    decor.removeView(customFullscreenView);
                    customFullscreenView = null;
                    if (customFullscreenCallback != null) {
                        customFullscreenCallback.onCustomViewHidden();
                        customFullscreenCallback = null;
                    }
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    hideSystemBars(false);
                }
            });
        }
    }

    private void loadShieldListAsync() {
        if (shieldLoaded) return;
        shieldLoaded = true;
        new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(getAssets().open("shield_domains.txt")))) {
                String line;
                while ((line = br.readLine()) != null) {
                    String dom = line.trim();
                    if (!dom.isEmpty() && !dom.startsWith("#")) {
                        BLOCKED_DOMAINS.add(dom);
                    }
                }
            } catch (Exception ignored) {}
        }).start();
    }

    private boolean isAllowedPlayerHost(String host) {
        if (host == null || host.isEmpty()) return false;
        return host.endsWith("angelogcc.github.io")
            || host.endsWith("vidsrc.sh")
            || host.endsWith("vidsrc.su")
            || host.endsWith("mapple.fun")
            || host.endsWith("viduki.net")
            || host.endsWith("vidsrc.net")
            || host.endsWith("vidsrc.to")
            || host.endsWith("vidsrc.me")
            || host.endsWith("vidsrc.pro")
            || host.endsWith("vidlink.pro")
            || host.endsWith("vidfast.vc")
            || host.endsWith("vidfast.pro")
            || host.endsWith("vidrock.net")
            || host.endsWith("vidnest.fun")
            || host.endsWith("multiembed.mov")
            || host.endsWith("archive.org")
            || host.endsWith("supabase.co")
            || host.endsWith("themoviedb.org")
            || host.contains("cloudnestra")
            || host.contains("stellarconductor");
    }

    private boolean isBlockedUri(Uri uri) {
        if (uri == null) return false;
        String url = uri.toString();
        if (INSTANT_SHIELD_RE.matcher(url).find()) return true;
        String host = uri.getHost();
        if (host == null || host.isEmpty()) return false;
        host = host.toLowerCase();
        if (BLOCKED_DOMAINS.contains(host)) return true;
        int dot = host.indexOf('.');
        while (dot > 0 && dot < host.length() - 1) {
            host = host.substring(dot + 1);
            if (BLOCKED_DOMAINS.contains(host)) return true;
            dot = host.indexOf('.');
        }
        return false;
    }

    private void hideSystemBars(boolean fullscreen) {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller == null) return;
        if (fullscreen) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void configureSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.parseColor("#06060a"));
        getWindow().setNavigationBarColor(Color.parseColor("#06060a"));
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return windowInsets;
            });
        }
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }
    @Override
    public void onDestroy() {
        try {
            if (harvesterWebView != null) {
                harvesterWebView.loadUrl("about:blank");
                harvesterWebView.destroy();
                harvesterWebView = null;
            }
            if (relaySocket != null) relaySocket.close();
            relayPool.shutdownNow();
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
EOF

# Permite HTTP apenas em 127.0.0.1/localhost para o mini-relay local do Modo Colheita
XML_DIR="$MOBILE_DIR/android/app/src/main/res/xml"
mkdir -p "$XML_DIR"
cat > "$XML_DIR/network_security_config.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
</network-security-config>
EOF

MANIFEST_FILE="$MOBILE_DIR/android/app/src/main/AndroidManifest.xml"
if [ -f "$MANIFEST_FILE" ] && ! grep -q "networkSecurityConfig" "$MANIFEST_FILE"; then
  sed -i 's|<application|<application android:networkSecurityConfig="@xml/network_security_config"|' "$MANIFEST_FILE"
fi

# Incrementa versionCode para permitir atualizar por cima do APK antigo sem desinstalar
if [ -f "$MOBILE_DIR/android/app/build.gradle" ]; then
  sed -i 's/versionCode [0-9]\+/versionCode 5/' "$MOBILE_DIR/android/app/build.gradle"
  sed -i 's/versionName "[^"]*"/versionName "2.8.0"/' "$MOBILE_DIR/android/app/build.gradle"
fi

printf "sdk.dir=%s\n" "$SDK_DIR" > "$MOBILE_DIR/android/local.properties"

cd "$MOBILE_DIR/android"
chmod +x ./gradlew
./gradlew assembleDebug --no-daemon

OUT_APK="$RELEASE_DIR/Plasma-Android.apk"
cp -f "$MOBILE_DIR/android/app/build/outputs/apk/debug/app-debug.apk" "$OUT_APK"
cp -f "$OUT_APK" "$ROOT_DIR/public/Plasma-Android.apk"
echo "============================================================"
echo "APK gerado com sucesso em: $OUT_APK (e publicado em public/Plasma-Android.apk)"
ls -lh "$OUT_APK"
echo "============================================================"
