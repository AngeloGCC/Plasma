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
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

public class MainActivity extends BridgeActivity {
    private static final Set<String> BLOCKED_DOMAINS = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private static volatile boolean shieldLoaded = false;

    // Bloqueio instantâneo desde o milissegundo 0 (redes adultas, pornografia, popunders, apostas, golpes SMS e redirecionadores)
    private static final Pattern INSTANT_SHIELD_RE = Pattern.compile(
        "(yourbestplace\\.top|pulsevideo|\\/click\\?.*(?:zone|aff|subid|offer|clickid|campaign)|popads|popcash|propeller|monetag|adsterra|hilltopads|adskeeper|bidgear|ad-maven|exoclick|exosrv|juicyads|trafficjunky|trafficfactory|plugrush|ero-advertising|adxpansion|crakrevenue|awempire|doubleclick|googlesyndication|googletagservices|onclickalgo|onclickperformance|onclck|onclickmega|clickfuse|clickadu|clksite|adsco|histats|taboola|outbrain|mgid|revcontent|criteo|bet365|1xbet|betano|sportingbet|blaze\\.com|tigrinho|cassino|casino|acscdn|wpadmngr|pushwelcome|notifpush|realsrv|tsyndicate|magsrv|pemsrv|betterbanner|adtng|popunder|pornhub|xvideos|xnxx|xhamster|redtube|youporn|spankbang|eporner|chaturbate|stripchat|bongacams|livejasmin|camsoda|cam4|myfreecams|onlyfans|jerkmate|imlive|brazzers|bangbros|naughtyamerica|adultfriendfinder|rule34|nhentai|hanime|e-hentai|hentai|porn|xxx|nsfw|fapello|camgirl)",
        Pattern.CASE_INSENSITIVE
    );

    private static class PlasmaAppBridge {
        @JavascriptInterface
        public boolean isNativeApp() {
            return true;
        }
        @JavascriptInterface
        public String getVersion() {
            return "2.7.1";
        }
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
}
EOF

# Incrementa versionCode para permitir atualizar por cima do APK antigo sem desinstalar
if [ -f "$MOBILE_DIR/android/app/build.gradle" ]; then
  sed -i 's/versionCode [0-9]\+/versionCode 4/' "$MOBILE_DIR/android/app/build.gradle"
  sed -i 's/versionName "[^"]*"/versionName "2.7.1"/' "$MOBILE_DIR/android/app/build.gradle"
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
