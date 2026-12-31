'use strict';

const { app, BrowserWindow, Menu, ipcMain, session, shell, webContents } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ElectronBlocker, adsAndTrackingLists } = require('@ghostery/adblocker-electron');
const APP_ROOT = path.resolve(__dirname, '..');
const PLAYER_PARTITION = 'persist:plasma-player';

app.setName('Plasma');
if (app.isPackaged) {
  process.env.PLASMA_DATA_DIR = path.join(app.getPath('userData'), 'data');
  process.env.PLASMA_DOWNLOADS_DIR = path.join(app.getPath('downloads'), 'Plasma');
}
const { startServer } = require('../server.js');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-features', 'UseOzonePlatform');
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let playerWindow = null;
let serverHandle = null;

// Domínios notórios de popunder / redirecionamento / anúncios adultos e pornografia
const AD_REDIRECT_RE = /(yourbestplace\.top|pulsevideo|\/click\?.*(?:zone|aff|subid|offer|clickid|campaign)|popads|popcash|propeller|monetag|adsterra|hilltopads|adskeeper|bidgear|ad-maven|exoclick|exosrv|juicyads|trafficjunky|trafficfactory|plugrush|ero-advertising|adxpansion|crakrevenue|awempire|doubleclick|googlesyndication|googletagservices|onclickalgo|onclickperformance|onclckpprtnty|onclickmega|clickfuse|clickadu|histats|taboola|outbrain|mgid|revcontent|criteo|bet365|1xbet|betano|sportingbet|blaze\.com|tigrinho|casino|topx|1win|mostbet|melbet|pixbet|esportesdasorte|vaidebet|superbet|parimatch|vast(?:tag|url|xml)?|preroll|pre-roll|midroll|adpod|adserver|adsystem|adservice|acscdn|wpadmngr|pushwelcome|notifpush|realsrv|tsyndicate|magsrv|pemsrv|betterbanner|adtng|adf\.ly|ouo\.io|shorte\.st|linkvertise|work\.ink|loot-link|pornhub|xvideos|xnxx|xhamster|redtube|youporn|spankbang|eporner|chaturbate|stripchat|bongacams|livejasmin|camsoda|cam4|myfreecams|onlyfans|jerkmate|imlive|brazzers|bangbros|naughtyamerica|adultfriendfinder|rule34|nhentai|hanime|e-hentai|hentai|porn|xxx|nsfw|fapello|camgirl)/i;

const NSFW_FILTER_LIST_URL = 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/nsfw.txt';

// Player próprio: autoplay SEM gesto (colheita + embeds iniciam sozinhos)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Buffer circular do "Modo Colheita" (captura de streams .m3u8 na sessão persist:plasma-player)
const MAX_CAPTURED_STREAMS = 10;
const capturedStreams = [];
const pendingStreamHeaders = new Map();

function recordCapturedStream(details, sourceEvent = 'onResponseStarted') {
  try {
    const rawUrl = String(details?.url || '');
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return;
    if (AD_REDIRECT_RE.test(rawUrl)) return;

    const rType = String(details?.resourceType || 'other').toLowerCase();
    const allowedTypes = new Set(['xhr', 'media', 'other', 'subframe', 'fetch']);
    if (!allowedTypes.has(rType)) return;

    const respHeaders = details?.responseHeaders || {};
    let contentType = '';
    let contentLength = 0;
    let contentRangeTotal = 0;
    for (const [k, v] of Object.entries(respHeaders)) {
      const kl = k.toLowerCase();
      const val = Array.isArray(v) ? String(v[0] || '') : String(v || '');
      if (kl === 'content-type') contentType = val;
      else if (kl === 'content-length') contentLength = Number(val) || 0;
      else if (kl === 'content-range') {
        const m = val.match(/\/(\d+)\s*$/);
        if (m) contentRangeTotal = Number(m[1]) || 0;
      }
    }

    const isM3u8 = /\.m3u8(\?|$|#)/i.test(rawUrl) || rawUrl.toLowerCase().includes('.m3u8') || /mpegurl/i.test(contentType);
    const isVideoFile = rType === 'media' && (/\.(mp4|webm|m4v)(\?|$|#)/i.test(rawUrl) || /^video\/(mp4|webm|x-matroska)/i.test(contentType));
    if (!isM3u8 && !isVideoFile) return;

    // Ignora arquivos MP4/WebM minúsculos (<10 MB no total) — geralmente anúncios pre-roll / vinhetas
    if (isVideoFile && !isM3u8) {
      const totalBytes = contentRangeTotal || (Number(details?.statusCode) === 200 ? contentLength : 0);
      if (totalBytes > 0 && totalBytes < 10 * 1024 * 1024) return;
    }

    const status = Number(details?.statusCode || 200);
    if (sourceEvent === 'onResponseStarted' && (status < 200 || status >= 400)) return;

    const savedHeaders = pendingStreamHeaders.get(rawUrl) || {};
    const entry = {
      url: rawUrl,
      host: parseHostname(rawUrl),
      referer: String(details?.referrer || savedHeaders.referer || ''),
      origin: String(savedHeaders.origin || ''),
      resourceType: rType,
      contentType,
      statusCode: status,
      sourceEvent,
      timestamp: Date.now(),
      kind: isM3u8 ? 'hls' : 'file',
    };

    const existingIdx = capturedStreams.findIndex((x) => x.url === rawUrl);
    if (existingIdx >= 0) {
      capturedStreams.splice(existingIdx, 1);
    }
    capturedStreams.unshift(entry);
    if (capturedStreams.length > MAX_CAPTURED_STREAMS) {
      capturedStreams.length = MAX_CAPTURED_STREAMS;
    }

    console.log(`[Plasma Harvest] Stream capturado (${rType}, ${status}): ${rawUrl}`);

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('player:stream-captured', {
        entry,
        count: capturedStreams.length,
        streams: capturedStreams.slice(),
      });
    }
  } catch {}
}

function attachStreamSniffer(playerSession) {
  // IMPORTANTE: o @ghostery/adblocker-electron ocupa onBeforeRequest e onHeadersReceived.
  // Para NUNCA sobrescrever/desligar o Ghostery, usamos onSendHeaders + onResponseStarted,
  // que o Ghostery não utiliza.
  playerSession.webRequest.onSendHeaders({ urls: ['<all_urls>'] }, (details) => {
    try {
      const url = String(details?.url || '');
      if (!url || !url.toLowerCase().includes('.m3u8')) return;
      const reqHeaders = details?.requestHeaders || {};
      let referer = '';
      let origin = '';
      for (const [k, v] of Object.entries(reqHeaders)) {
        const lk = k.toLowerCase();
        if (lk === 'referer') referer = Array.isArray(v) ? String(v[0] || '') : String(v || '');
        if (lk === 'origin') origin = Array.isArray(v) ? String(v[0] || '') : String(v || '');
      }
      if (pendingStreamHeaders.size > 60) pendingStreamHeaders.clear();
      pendingStreamHeaders.set(url, { referer, origin });
    } catch {}
  });

  playerSession.webRequest.onResponseStarted({ urls: ['<all_urls>'] }, (details) => {
    recordCapturedStream(details, 'onResponseStarted');
  });
}

// Estado do motor de bloqueio (uBlock / EasyList + Escudo Dedicado Anti-Pornô HaGeZi NSFW + Family DNS)
const adblockState = {
  enabled: true,
  ready: false,
  blockedCount: 0,
  blockedRedirects: 0,
  redirectLock: true,
  allowedHost: '',
  allowedHosts: new Set(),
  pendingAllowedUrl: '',
  pendingAllowedUntil: 0,
  engine: 'uBlock + Escudo Anti-Pornô (HaGeZi NSFW + Family DNS)',
  blocker: null,
};

function buildCleanChromeUserAgent(rawUa = '') {
  const cleaned = String(rawUa || '')
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*Plasma\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (/Chrome\/\d+/i.test(cleaned)) return cleaned;
  return 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
}

function getRootDomain(hostname = '') {
  const parts = String(hostname || '').toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

function parseHostname(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function notifyRendererAdblockEvent(payload) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('plasma:adblock-event', payload);
    }
  } catch {}
}

function getAdblockSnapshot() {
  return {
    enabled: adblockState.enabled,
    ready: adblockState.ready,
    blockedCount: adblockState.blockedCount,
    blockedRedirects: adblockState.blockedRedirects,
    redirectLock: adblockState.redirectLock,
    allowedHost: adblockState.allowedHost,
    engine: adblockState.engine,
  };
}

function shouldBlockNavigation(targetUrl, currentUrl = '') {
  if (!targetUrl || targetUrl === 'about:blank') return false;
  if (!/^https?:\/\//i.test(targetUrl)) return true;

  // Sempre bloqueia domínios conhecidos de anúncios / popunders quando adblock ativo
  if (adblockState.enabled && AD_REDIRECT_RE.test(targetUrl)) {
    return true;
  }

  // Navegação explicitamente solicitada pela barra de busca ou troca de servidor do Plasma
  const now = Date.now();
  if (now <= adblockState.pendingAllowedUntil && adblockState.pendingAllowedUrl) {
    const reqHost = parseHostname(targetUrl);
    const pendingHost = parseHostname(adblockState.pendingAllowedUrl);
    if (reqHost && pendingHost && (reqHost === pendingHost || getRootDomain(reqHost) === getRootDomain(pendingHost))) {
      return false;
    }
  }

  // Com trava anti-redirect ligada, impede que o player redirecione o topo para outro domínio
  if (adblockState.redirectLock && (adblockState.allowedHost || adblockState.allowedHosts.size > 0)) {
    const targetHost = parseHostname(targetUrl);
    const allowedRoot = getRootDomain(adblockState.allowedHost);
    const currentRoot = getRootDomain(parseHostname(currentUrl));
    const targetRoot = getRootDomain(targetHost);
    const inAllowedSet = targetRoot && (adblockState.allowedHosts.has(targetHost) || adblockState.allowedHosts.has(targetRoot));
    if (targetRoot && !inAllowedSet && targetRoot !== allowedRoot && targetRoot !== currentRoot) {
      return true;
    }
  }

  return false;
}

// Script seguro para garantir fullscreen em iframes e neutralizar window.open sem tocar nos controles do player
const SAFE_IFRAME_GUARD_JS = `(() => {
  try {
    window.open = () => null;
    document.querySelectorAll('iframe').forEach((ifr) => {
      if (!ifr.hasAttribute('allowfullscreen')) {
        ifr.setAttribute('allowfullscreen', '');
        ifr.allowFullscreen = true;
      }
      const curAllow = String(ifr.getAttribute('allow') || '');
      if (!curAllow.includes('fullscreen')) {
        ifr.setAttribute('allow', (curAllow ? curAllow + '; ' : '') + 'fullscreen; autoplay; encrypted-media');
      }
    });
  } catch {}
})();`;

function attachPlayerProtection(contents) {
  if (!contents || contents.isDestroyed()) return;
  const cleanUa = buildCleanChromeUserAgent(contents.getUserAgent());
  contents.setUserAgent(cleanUa);

  // 1. NENHUM popup ou nova janela pode abrir a partir do player/buscador
  contents.setWindowOpenHandler(({ url }) => {
    adblockState.blockedRedirects += 1;
    notifyRendererAdblockEvent({
      type: 'popup-blocked',
      url: url || '',
      ...getAdblockSnapshot(),
    });
    return { action: 'deny' };
  });

  // 2. Bloqueia redirecionamentos top-level (click-hijack / window.location)
  contents.on('will-navigate', (event, url) => {
    const currentUrl = contents.getURL() || '';
    if (shouldBlockNavigation(url, currentUrl)) {
      event.preventDefault();
      adblockState.blockedRedirects += 1;
      notifyRendererAdblockEvent({
        type: 'redirect-blocked',
        url,
        ...getAdblockSnapshot(),
      });
    }
  });

  // 3. Bloqueia HTTP 301/302 para domínios de propaganda; permite redirects legítimos do player na carga inicial
  contents.on('will-redirect', (event, url) => {
    if (adblockState.enabled && AD_REDIRECT_RE.test(url || '')) {
      event.preventDefault();
      adblockState.blockedRedirects += 1;
      notifyRendererAdblockEvent({
        type: 'redirect-blocked',
        url,
        ...getAdblockSnapshot(),
      });
      return;
    }
    if (Date.now() <= adblockState.pendingAllowedUntil) {
      const nextHost = parseHostname(url);
      if (nextHost) adblockState.allowedHost = nextHost;
    }
  });

  // 4. Garante fullscreen em iframes aninhados sem quebrar cliques no player
  contents.on('dom-ready', () => {
    contents.executeJavaScript(SAFE_IFRAME_GUARD_JS).catch(() => {});
  });
  contents.on('did-finish-load', () => {
    contents.executeJavaScript(SAFE_IFRAME_GUARD_JS).catch(() => {});
  });

  // 5. Recebe ações dos botões unificados (CC, Áudio, Fullscreen) injetados na barra de qualquer player
  contents.on('console-message', (event, _level, legacyMessage) => {
    const msg = typeof legacyMessage === 'string' ? legacyMessage : (event && typeof event.message === 'string' ? event.message : '');
    if (!msg.startsWith('__PLASMA_BAR_ACTION__:')) return;
    const action = msg.slice('__PLASMA_BAR_ACTION__:'.length).trim();
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (action === 'toggle-fullscreen') {
      const next = !mainWindow.isFullScreen();
      mainWindow.setFullScreen(next);
      if (!next) {
        for (const f of getAllFramesSafe(contents)) {
          f.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen().catch(() => {});').catch(() => {});
        }
      }
      mainWindow.webContents.send('plasma:fullscreen-changed', next);
    } else if (action === 'toggle-captions' || action === 'toggle-audio' || action === 'close-popovers') {
      mainWindow.webContents.send('plasma:player-bar-action', action);
    }
  });

  // 6. Sincroniza tela cheia HTML5 do player dentro do <webview> com a janela principal do Electron
  contents.on('enter-html-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) {
      mainWindow.setFullScreen(true);
      mainWindow.webContents.send('plasma:fullscreen-changed', true);
    }
  });
  contents.on('leave-html-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setFullScreen(false);
      mainWindow.webContents.send('plasma:fullscreen-changed', false);
    }
  });
}

async function initPlayerSessionAndAdblocker() {
  const playerSession = session.fromPartition(PLAYER_PARTITION);
  playerSession.setUserAgent(buildCleanChromeUserAgent(playerSession.getUserAgent()));
  attachStreamSniffer(playerSession);

  const allowedPerms = new Set(['fullscreen', 'media', 'mediaKeySystem', 'pointerLock']);
  playerSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPerms.has(permission));
  });
  playerSession.setPermissionCheckHandler((_webContents, permission) => allowedPerms.has(permission));

  const cacheDir = path.join(app.getPath('userData'), 'adblock');
  fs.mkdirSync(cacheDir, { recursive: true });
  const cachePath = path.join(cacheDir, 'ublock-plasma-family-shield-v1.bin');

  try {
    // Escudo completo: EasyList + EasyPrivacy + uBlock Origin + HaGeZi NSFW (bloqueia pornografia e redes de anúncios adultos)
    let blocker;
    try {
      blocker = await ElectronBlocker.fromLists(
        fetch,
        [...adsAndTrackingLists, NSFW_FILTER_LIST_URL],
        { enableCompression: true },
        {
          path: cachePath,
          read: fs.promises.readFile,
          write: fs.promises.writeFile,
        }
      );
    } catch {
      blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
        path: path.join(cacheDir, 'ublock-plasma-ads-tracking.bin'),
        read: fs.promises.readFile,
        write: fs.promises.writeFile,
      });
    }

    adblockState.blocker = blocker;
    adblockState.ready = true;
    blocker.on('request-blocked', () => {
      adblockState.blockedCount += 1;
    });

    if (adblockState.enabled) {
      blocker.enableBlockingInSession(playerSession);
    }
    notifyRendererAdblockEvent({ type: 'ready', ...getAdblockSnapshot() });
  } catch (err) {
    console.warn('[Plasma Adblock] Aviso ao inicializar uBlock/EasyList:', err?.message || err);
  }
}

function openOrFocusPlayerWindow(targetUrl = '', title = 'Plasma Player') {
  const safeUrl = /^https?:\/\//i.test(targetUrl) ? targetUrl : 'https://duckduckgo.com/';
  adblockState.pendingAllowedUrl = safeUrl;
  adblockState.pendingAllowedUntil = Date.now() + 6000;
  adblockState.allowedHost = parseHostname(safeUrl);

  if (playerWindow && !playerWindow.isDestroyed()) {
    if (playerWindow.isMinimized()) playerWindow.restore();
    playerWindow.setTitle(`${title} — Plasma Adblock`);
    playerWindow.loadURL(safeUrl);
    playerWindow.focus();
    return { ok: true, focused: true };
  }

  const iconPath = path.join(APP_ROOT, 'build', 'icon.png');
  playerWindow = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 820,
    minHeight: 500,
    title: `${title} — Plasma Adblock`,
    backgroundColor: '#06060a',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      partition: PLAYER_PARTITION,
      preload: path.join(__dirname, 'player-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  attachPlayerProtection(playerWindow.webContents);
  playerWindow.on('closed', () => {
    playerWindow = null;
  });

  playerWindow.loadURL(safeUrl);
  return { ok: true, opened: true };
}

// ---------- IPC Handlers ----------
ipcMain.handle('plasma:adblock-status', () => getAdblockSnapshot());

ipcMain.handle('plasma:adblock-toggle', (_event, enabled) => {
  const playerSession = session.fromPartition(PLAYER_PARTITION);
  adblockState.enabled = Boolean(enabled);
  if (adblockState.blocker) {
    try {
      if (adblockState.enabled) {
        adblockState.blocker.enableBlockingInSession(playerSession);
      } else {
        adblockState.blocker.disableBlockingInSession(playerSession);
      }
    } catch {}
  }
  return getAdblockSnapshot();
});

ipcMain.handle('plasma:redirect-lock', (_event, { locked, allowedHost } = {}) => {
  adblockState.redirectLock = Boolean(locked);
  if (allowedHost !== undefined) {
    adblockState.allowedHost = String(allowedHost || '').toLowerCase();
  }
  return getAdblockSnapshot();
});

ipcMain.handle('plasma:allow-navigation', (_event, { url, lockToHost, extraHosts } = {}) => {
  const target = String(url || '');
  const host = parseHostname(target);
  adblockState.pendingAllowedUrl = target;
  adblockState.pendingAllowedUntil = Date.now() + 6000;
  adblockState.redirectLock = Boolean(lockToHost);
  adblockState.allowedHosts.clear();
  if (host) {
    adblockState.allowedHost = host;
    adblockState.allowedHosts.add(host);
    const root = getRootDomain(host);
    if (root) adblockState.allowedHosts.add(root);
  }
  if (Array.isArray(extraHosts)) {
    for (const raw of extraHosts) {
      const h = /^https?:\/\//i.test(raw) ? parseHostname(raw) : String(raw || '').toLowerCase().trim();
      if (!h) continue;
      adblockState.allowedHosts.add(h);
      const r = getRootDomain(h);
      if (r) adblockState.allowedHosts.add(r);
    }
  }
  return getAdblockSnapshot();
});

ipcMain.handle('plasma:adblock-reset-count', () => {
  adblockState.blockedCount = 0;
  adblockState.blockedRedirects = 0;
  return getAdblockSnapshot();
});

// IPC do "Modo Colheita"
ipcMain.handle('player:get-captured-streams', () => ({
  count: capturedStreams.length,
  streams: capturedStreams.slice().sort((a, b) => (a.kind === 'hls' ? 0 : 1) - (b.kind === 'hls' ? 0 : 1)),
}));

// Kick de autoplay com gesto real (players que exigem clique para começar)
const AUTOPLAY_KICK_JS = `(function(){
  try {
    const sels = ['.jw-display-icon-container','.vjs-big-play-button','.plyr__control--overlaid','[class*="big-play"]','[class*="play-button"]','[class*="playButton"]','button[aria-label*="lay" i]','.ytp-large-play-button'];
    for (let i = 0; i < sels.length; i++) { const b = document.querySelector(sels[i]); if (b) { b.click(); break; } }
    document.querySelectorAll('video').forEach(function (v) {
      try { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(function(){}); } catch (e) {}
    });
    return true;
  } catch (e) { return String(e && e.message || e); }
})();`;

ipcMain.handle('player:auto-play', (_event, wcId) => {
  try {
    const wc = webContents.fromId(Number(wcId) || 0);
    if (!wc || wc.isDestroyed()) return { ok: false, error: 'webContents inexistente' };
    return wc.executeJavaScript(AUTOPLAY_KICK_JS, true).then((r) => ({ ok: true, result: r })).catch((e) => ({ ok: false, error: String(e) }));
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

ipcMain.handle('player:clear-captured-streams', () => {
  capturedStreams.length = 0;
  pendingStreamHeaders.clear();
  return { ok: true, count: 0, streams: [] };
});

ipcMain.handle('window:open-player', (_event, { url, title } = {}) => openOrFocusPlayerWindow(url, title));

ipcMain.handle('plasma:clear-player-cache', async () => {
  const playerSession = session.fromPartition(PLAYER_PARTITION);
  await playerSession.clearCache();
  await playerSession.clearStorageData({ storages: ['cookies', 'localstorage', 'serviceworkers', 'cachestorage'] });
  return { ok: true };
});

// ---------- Controle ao vivo de Áudio (Dublagem) e Legendas em todos os frames do Webview ----------
function resolveTargetWebContents(webContentsId) {
  if (webContentsId) {
    const wc = webContents.fromId(Number(webContentsId));
    if (wc && !wc.isDestroyed()) return wc;
  }
  const all = webContents.getAllWebContents();
  return all.find((w) => !w.isDestroyed() && w.getType() === 'webview') || null;
}

function getAllFramesSafe(wc) {
  try {
    if (!wc || wc.isDestroyed() || !wc.mainFrame) return [];
    return Array.isArray(wc.mainFrame.framesInSubtree) ? wc.mainFrame.framesInSubtree : [wc.mainFrame];
  } catch {
    return [];
  }
}

ipcMain.handle('plasma:player-get-tracks', async (_event, { webContentsId } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { hasVideo: false, audioTracks: [], textTracks: [] };

  const frames = getAllFramesSafe(wc);
  const audioTracks = [];
  const textTracks = [];
  let hasVideo = false;

  const inspectScript = `(() => {
    try {
      const out = { hasVideo: false, audio: [], text: [] };
      const videos = Array.from(document.querySelectorAll('video'));
      const activeVideo = videos.find((v) => v.readyState > 0 || v.currentSrc || v.src) || videos[0] || null;
      if (activeVideo) out.hasVideo = true;

      // 1. JWPlayer
      if (typeof window.jwplayer === 'function') {
        try {
          const jw = window.jwplayer();
          if (jw && typeof jw.getAudioTracks === 'function') {
            const curA = typeof jw.getCurrentAudioTrack === 'function' ? jw.getCurrentAudioTrack() : -1;
            (jw.getAudioTracks() || []).forEach((t, idx) => {
              out.audio.push({ engine: 'jwplayer', index: idx, label: String(t.name || t.label || t.language || ('Áudio ' + (idx + 1))), language: String(t.language || ''), active: idx === curA });
            });
          }
          if (jw && typeof jw.getCaptionsList === 'function') {
            const curC = typeof jw.getCurrentCaptions === 'function' ? jw.getCurrentCaptions() : 0;
            (jw.getCaptionsList() || []).forEach((t, idx) => {
              if (idx === 0 && /^off$/i.test(String(t.label || ''))) return;
              out.text.push({ engine: 'jwplayer', index: idx, label: String(t.label || t.name || t.language || ('Legenda ' + idx)), language: String(t.language || ''), active: idx === curC });
            });
          }
        } catch {}
      }

      // 2. HLS.js (window.hls / video._hls / Artplayer hls)
      const hls = window.hls || (activeVideo && (activeVideo._hls || activeVideo.hls)) || (window.art && window.art.hls) || null;
      if (hls) {
        if (Array.isArray(hls.audioTracks) && hls.audioTracks.length) {
          hls.audioTracks.forEach((t, idx) => {
            out.audio.push({ engine: 'hls', index: idx, label: String(t.name || t.lang || ('Áudio ' + (idx + 1))), language: String(t.lang || ''), active: idx === hls.audioTrack });
          });
        }
        if (Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length) {
          hls.subtitleTracks.forEach((t, idx) => {
            out.text.push({ engine: 'hls', index: idx, label: String(t.name || t.lang || ('Legenda ' + (idx + 1))), language: String(t.lang || ''), active: idx === hls.subtitleTrack });
          });
        }
      }

      // 3. Vidstack (<media-player>)
      const mp = document.querySelector('media-player');
      if (mp) {
        try {
          const aTracks = Array.from(mp.audioTracks || []);
          aTracks.forEach((t, idx) => {
            out.audio.push({ engine: 'vidstack', index: idx, label: String(t.label || t.language || ('Áudio ' + (idx + 1))), language: String(t.language || ''), active: Boolean(t.selected) });
          });
          const tTracks = Array.from(mp.textTracks || []);
          tTracks.forEach((t, idx) => {
            if (t.kind === 'chapters' || t.kind === 'metadata') return;
            out.text.push({ engine: 'vidstack', index: idx, label: String(t.label || t.language || ('Legenda ' + (idx + 1))), language: String(t.language || ''), active: t.mode === 'showing' });
          });
        } catch {}
      }

      // 4. Native HTML5 <video> audioTracks & textTracks
      if (activeVideo) {
        if (activeVideo.audioTracks && activeVideo.audioTracks.length && !out.audio.length) {
          for (let i = 0; i < activeVideo.audioTracks.length; i++) {
            const t = activeVideo.audioTracks[i];
            out.audio.push({ engine: 'native', index: i, label: String(t.label || t.language || ('Áudio ' + (i + 1))), language: String(t.language || ''), active: Boolean(t.enabled) });
          }
        }
        if (activeVideo.textTracks && activeVideo.textTracks.length) {
          for (let i = 0; i < activeVideo.textTracks.length; i++) {
            const t = activeVideo.textTracks[i];
            if (t.kind === 'chapters' || t.kind === 'metadata') continue;
            if (String(t.id || '').startsWith('plasma-ext-sub')) continue;
            out.text.push({ engine: 'native', index: i, label: String(t.label || t.language || ('Subtitles ' + (i + 1))), language: String(t.language || ''), active: t.mode === 'showing' });
          }
        }
      }
      return out;
    } catch {
      return { hasVideo: false, audio: [], text: [] };
    }
  })()`;

  for (let fi = 0; fi < frames.length; fi++) {
    const f = frames[fi];
    try {
      const res = await f.executeJavaScript(inspectScript);
      if (!res) continue;
      if (res.hasVideo) hasVideo = true;
      for (const a of res.audio || []) {
        audioTracks.push({ ...a, frameIndex: fi, frameUrl: f.url || '' });
      }
      for (const t of res.text || []) {
        textTracks.push({ ...t, frameIndex: fi, frameUrl: f.url || '' });
      }
    } catch {}
  }

  return { hasVideo, audioTracks, textTracks };
});

ipcMain.handle('plasma:player-set-audio', async (_event, { webContentsId, engine, index, language, label } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { switched: false };

  const frames = getAllFramesSafe(wc);
  const argsJson = JSON.stringify({
    engine: String(engine || ''),
    index: typeof index === 'number' ? index : -1,
    language: String(language || '').toLowerCase(),
    label: String(label || '').toLowerCase(),
  });

  const switchScript = `((opts) => {
    try {
      const aliases = {
        'pt-br': ['pt-br', 'pt_br', 'ptbr', 'ptb', 'pob', 'br', 'brazil', 'brasil', 'portugues', 'portuguese', 'dublado', 'pt'],
        'pt': ['pt', 'pt-br', 'pt_br', 'ptbr', 'ptb', 'por', 'br', 'portuguese', 'portugues', 'brazil', 'brasil'],
        'ja': ['ja', 'jpn', 'jp', 'japanese', 'japones', 'japonês', 'orig'],
        'en': ['en', 'en-us', 'en_us', 'enus', 'en-gb', 'en_gb', 'engb', 'eng', 'english', 'ingles', 'inglês', 'american', 'british'],
        'ko': ['ko', 'kor', 'korean', 'coreano'],
        'de': ['de', 'ger', 'deu', 'german', 'alemao', 'alemão'],
        'es-419': ['es-419', 'es-la', 'latino', 'latin', 'latam', 'spl', 'spanish'],
        'es-es': ['es-es', 'castellano', 'spain', 'espanha', 'spa', 'spanish'],
        'fr': ['fr', 'fre', 'fra', 'french', 'frances', 'francês'],
        'it': ['it', 'ita', 'italian', 'italiano'],
        'hi': ['hi', 'hin', 'hindi'],
        'ta': ['ta', 'tam', 'tamil'],
        'te': ['te', 'tel', 'telugu'],
      };
      const terms = [...(aliases[opts.language] || []), opts.language, opts.label].filter(Boolean);
      const matches = (tLabel, tLang) => {
        const hay = (String(tLabel || '') + ' ' + String(tLang || '')).toLowerCase();
        return terms.some((term) => {
          if (!term) return false;
          if (term.length <= 3) {
            const escTerm = term.replace(/[.*+?^$()|[\]\\]/g, '\\\\$&');
            return new RegExp('(?:^|[^a-z0-9])' + escTerm + '(?:$|[^a-z0-9])', 'i').test(hay);
          }
          return hay.includes(term);
        });
      };

      // 1. JWPlayer
      if (typeof window.jwplayer === 'function') {
        try {
          const jw = window.jwplayer();
          const list = jw && typeof jw.getAudioTracks === 'function' ? jw.getAudioTracks() || [] : [];
          if (list.length) {
            let target = opts.engine === 'jwplayer' && opts.index >= 0 ? opts.index : list.findIndex((t) => matches(t.name || t.label, t.language));
            if (target >= 0 && target < list.length) {
              jw.setCurrentAudioTrack(target);
              return { switched: true, matchedLabel: list[target].name || list[target].label || '' };
            }
          }
        } catch {}
      }

      // 2. HLS.js
      const videos = Array.from(document.querySelectorAll('video'));
      const activeVideo = videos.find((v) => v.readyState > 0 || v.currentSrc || v.src) || videos[0] || null;
      const hls = window.hls || (activeVideo && (activeVideo._hls || activeVideo.hls)) || (window.art && window.art.hls) || null;
      if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length) {
        let target = opts.engine === 'hls' && opts.index >= 0 ? opts.index : hls.audioTracks.findIndex((t) => matches(t.name, t.lang));
        if (target >= 0 && target < hls.audioTracks.length) {
          hls.audioTrack = target;
          return { switched: true, matchedLabel: hls.audioTracks[target].name || hls.audioTracks[target].lang || '' };
        }
      }

      // 3. Vidstack (<media-player>)
      const mp = document.querySelector('media-player');
      if (mp && mp.audioTracks && mp.audioTracks.length) {
        const arr = Array.from(mp.audioTracks);
        let target = opts.engine === 'vidstack' && opts.index >= 0 ? opts.index : arr.findIndex((t) => matches(t.label, t.language));
        if (target >= 0 && target < arr.length) {
          arr.forEach((t, i) => { t.selected = i === target; });
          return { switched: true, matchedLabel: arr[target].label || arr[target].language || '' };
        }
      }

      // 4. Native HTML5 audioTracks
      if (activeVideo && activeVideo.audioTracks && activeVideo.audioTracks.length) {
        const arr = Array.from(activeVideo.audioTracks);
        let target = opts.engine === 'native' && opts.index >= 0 ? opts.index : arr.findIndex((t) => matches(t.label, t.language));
        if (target >= 0 && target < arr.length) {
          arr.forEach((t, i) => { t.enabled = i === target; });
          return { switched: true, matchedLabel: arr[target].label || arr[target].language || '' };
        }
      }

      return { switched: false };
    } catch {
      return { switched: false };
    }
  })(${argsJson})`;

  for (const f of frames) {
    try {
      const res = await f.executeJavaScript(switchScript);
      if (res && res.switched) return res;
    } catch {}
  }
  return { switched: false };
});

ipcMain.handle('plasma:player-set-subtitle', async (_event, { webContentsId, mode, engine, index, label, language, vttText, delaySec, cueStyle } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { ok: false };

  const frames = getAllFramesSafe(wc);
  const argsJson = JSON.stringify({
    mode: String(mode || 'off'),
    engine: String(engine || ''),
    index: typeof index === 'number' ? index : -1,
    label: String(label || 'Legenda'),
    language: String(language || 'pt'),
    vttText: String(vttText || ''),
    delaySec: Number(delaySec || 0),
    cueStyle: cueStyle && typeof cueStyle === 'object' ? cueStyle : null,
  });

  const subScript = `((opts) => {
    try {
      const videos = Array.from(document.querySelectorAll('video'));
      const activeVideo = videos.find((v) => v.readyState > 0 || v.currentSrc || v.src) || videos[0] || null;

      // Remove qualquer legenda externa injetada anteriormente pelo Plasma
      document.querySelectorAll('track[data-plasma-sub="1"]').forEach((tr) => tr.remove());
      if (window.__plasmaSubBlobUrl) {
        try { URL.revokeObjectURL(window.__plasmaSubBlobUrl); } catch {}
        window.__plasmaSubBlobUrl = null;
      }

      const disableAllNative = () => {
        if (typeof window.jwplayer === 'function') {
          try { window.jwplayer().setCurrentCaptions(0); } catch {}
        }
        const hls = window.hls || (activeVideo && (activeVideo._hls || activeVideo.hls)) || (window.art && window.art.hls) || null;
        if (hls && typeof hls.subtitleTrack === 'number') {
          try { hls.subtitleTrack = -1; } catch {}
        }
        const mp = document.querySelector('media-player');
        if (mp && mp.textTracks) {
          try { Array.from(mp.textTracks).forEach((t) => { if (t.kind !== 'chapters') t.mode = 'disabled'; }); } catch {}
        }
        if (activeVideo && activeVideo.textTracks) {
          for (let i = 0; i < activeVideo.textTracks.length; i++) {
            const t = activeVideo.textTracks[i];
            if (t.kind !== 'chapters' && t.kind !== 'metadata') t.mode = 'disabled';
          }
        }
      };

      if (opts.mode === 'off') {
        disableAllNative();
        return { ok: true, applied: 'off' };
      }

      if (opts.mode === 'native') {
        disableAllNative();
        if (opts.engine === 'jwplayer' && typeof window.jwplayer === 'function' && opts.index >= 0) {
          window.jwplayer().setCurrentCaptions(opts.index);
          return { ok: true, applied: 'jwplayer' };
        }
        const hls = window.hls || (activeVideo && (activeVideo._hls || activeVideo.hls)) || (window.art && window.art.hls) || null;
        if (opts.engine === 'hls' && hls && opts.index >= 0) {
          hls.subtitleTrack = opts.index;
          return { ok: true, applied: 'hls' };
        }
        const mp = document.querySelector('media-player');
        if (opts.engine === 'vidstack' && mp && mp.textTracks && opts.index >= 0) {
          const arr = Array.from(mp.textTracks);
          if (arr[opts.index]) {
            arr[opts.index].mode = 'showing';
            return { ok: true, applied: 'vidstack' };
          }
        }
        if (activeVideo && activeVideo.textTracks && opts.index >= 0 && activeVideo.textTracks[opts.index]) {
          activeVideo.textTracks[opts.index].mode = 'showing';
          return { ok: true, applied: 'native' };
        }
        return { ok: false };
      }

      if (opts.mode === 'external' && opts.vttText && activeVideo) {
        disableAllNative();

        // Aplica estilo personalizável pelo usuário nas legendas WebVTT
        const cs = opts.cueStyle || {};
        const hexToRgba = (hex, alpha) => {
          const clean = String(hex || '#000000').replace('#', '');
          const r = parseInt(clean.slice(0, 2) || '0', 16) || 0;
          const g = parseInt(clean.slice(2, 4) || '0', 16) || 0;
          const b = parseInt(clean.slice(4, 6) || '0', 16) || 0;
          return 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(0, Math.min(1, Number(alpha ?? 0.72))) + ')';
        };
        const fontSize = Number(cs.fontSize || 1.05);
        const fontFamily = String(cs.fontFamily || 'Inter, -apple-system, sans-serif');
        const textColor = hexToRgba(cs.color || '#ffffff', cs.textOpacity ?? 1);
        const bgColor = hexToRgba(cs.bgColor || '#000000', cs.bgOpacity ?? 0.72);
        let st = document.getElementById('plasma-cue-style');
        if (!st) {
          st = document.createElement('style');
          st.id = 'plasma-cue-style';
          (document.head || document.documentElement).appendChild(st);
        }
        st.textContent = 'video::cue { font-family: ' + fontFamily + '; font-size: ' + fontSize + 'em; color: ' + textColor + '; background-color: ' + bgColor + '; text-shadow: 0 2px 6px rgba(0, 0, 0, 0.9); }';

        // Ajusta deslocamento de tempo (delaySec) se diferente de 0
        let finalVtt = opts.vttText;
        if (opts.delaySec && Math.abs(opts.delaySec) >= 0.05) {
          const shiftTs = (ts) => {
            const p = String(ts).trim().replace(',', '.').split(':').map(Number);
            const rawSec = p.length === 3 ? (p[0] * 3600) + (p[1] * 60) + p[2] : (p.length === 2 ? (p[0] * 60) + p[1] : 0);
            const c = Math.max(0, rawSec + opts.delaySec);
            const hh = String(Math.floor(c / 3600)).padStart(2, '0');
            const mm = String(Math.floor((c % 3600) / 60)).padStart(2, '0');
            const ss = (c % 60).toFixed(3).padStart(6, '0');
            return hh + ':' + mm + ':' + ss;
          };
          finalVtt = finalVtt.replace(/((?:\\d{2}:)?\\d{2}:\\d{2}[.,]\\d{3})\\s*-->\\s*((?:\\d{2}:)?\\d{2}:\\d{2}[.,]\\d{3})/g, (_m, a, b) => shiftTs(a) + ' --> ' + shiftTs(b));
        }

        const blob = new Blob([finalVtt], { type: 'text/vtt;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        window.__plasmaSubBlobUrl = blobUrl;

        const trackEl = document.createElement('track');
        trackEl.kind = 'subtitles';
        trackEl.label = opts.label;
        trackEl.srclang = opts.language.slice(0, 2) || 'pt';
        trackEl.src = blobUrl;
        trackEl.default = true;
        trackEl.setAttribute('data-plasma-sub', '1');
        const applyLine = () => {
          try {
            if (!trackEl.track) return;
            trackEl.track.mode = 'showing';
            const bottomPct = Math.max(0, Math.min(85, Number(cs.bottomPct ?? 4)));
            const lineVal = Math.max(5, Math.min(96, 94 - bottomPct));
            if (trackEl.track.cues && trackEl.track.cues.length) {
              for (const cue of Array.from(trackEl.track.cues)) {
                try { cue.snapToLines = false; cue.line = lineVal; } catch {}
              }
            }
          } catch {}
        };
        trackEl.addEventListener('load', applyLine, { once: true });
        activeVideo.appendChild(trackEl);

        setTimeout(applyLine, 60);

        return { ok: true, applied: 'external' };
      }

      return { ok: false };
    } catch {
      return { ok: false };
    }
  })(${argsJson})`;

  let anyApplied = false;
  for (const f of frames) {
    try {
      const res = await f.executeJavaScript(subScript);
      if (res && res.ok) anyApplied = true;
    } catch {}
  }
  return { ok: anyApplied };
});

ipcMain.handle('plasma:set-fullscreen', (_event, enabled) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const next = Boolean(enabled);
  mainWindow.setFullScreen(next);
  if (!next) {
    // Sai também do HTML fullscreen interno do webview caso esteja ativo
    const wv = resolveTargetWebContents(0);
    if (wv) {
      for (const f of getAllFramesSafe(wv)) {
        f.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen().catch(() => {});').catch(() => {});
      }
    }
  }
  mainWindow.webContents.send('plasma:fullscreen-changed', next);
  return next;
});

ipcMain.handle('plasma:get-fullscreen', () => {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
});

// Auto-play: clica automaticamente no botão Iniciar/Play inicial de embeds (ex: Vidsrc / Vidfast)
ipcMain.handle('plasma:player-autoplay', async (_event, { webContentsId, allowCenterClick } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { started: false, playing: false };

  const frames = getAllFramesSafe(wc);
  const autoPlayScript = `(() => {
    try {
      const videos = Array.from(document.querySelectorAll('video'));
      for (const v of videos) {
        if (!v.paused && v.currentTime > 0.15) {
          return { playing: true, clicked: false };
        }
      }
      for (const v of videos) {
        if (v.readyState >= 2 || v.currentSrc || v.src) {
          v.play().catch(() => {});
          return { playing: false, clicked: true, via: 'video.play' };
        }
      }
      if (typeof window.jwplayer === 'function') {
        try {
          const jw = window.jwplayer();
          if (jw && typeof jw.getState === 'function') {
            if (jw.getState() === 'playing') return { playing: true, clicked: false };
            if (typeof jw.play === 'function') {
              jw.play(true);
              return { playing: false, clicked: true, via: 'jwplayer' };
            }
          }
        } catch {}
      }
      const selectors = [
        '#bigPlay',
        '.jw-bigplay',
        '#pl_but',
        '#pl_but_background',
        '#play_button',
        '#play-button',
        '.play-button',
        '.play-btn',
        '.vjs-big-play-button',
        '.jw-display-icon-container',
        '.plyr__control--overlaid',
        'button[aria-label="Play" i]',
        'button[aria-label*="play" i]',
        'button[title*="play" i]',
        '[data-plyr="play"]',
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width >= 20 && r.height >= 20) {
          el.click();
          return { playing: false, clicked: true, via: sel };
        }
      }
      return { playing: false, clicked: false };
    } catch {
      return { playing: false, clicked: false };
    }
  })()`;

  let clicked = false;
  for (const f of frames) {
    try {
      const res = await f.executeJavaScript(autoPlayScript, true);
      if (res?.playing) {
        // Só foca o webview se o usuário estiver explicitamente com a janela do Plasma em foco
        // (evita roubar foco / puxar de volta para o workspace do Plasma no Hyprland/Wayland).
        if (allowCenterClick && mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) {
          try { wc.focus(); } catch {}
        }
        return { started: true, playing: true };
      }
      if (res?.clicked) clicked = true;
    } catch {}
  }

  if (clicked && allowCenterClick && mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) {
    try { wc.focus(); } catch {}
  }

  return { started: clicked, playing: false };
});

// Foca o <webview> para que pause/volume/teclado respondam no 1º clique (corrige bug do Vidsrc)
ipcMain.handle('plasma:player-focus', (_event, { webContentsId } = {}) => {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isFocused()) {
    return { ok: false, skipped: 'unfocused' };
  }
  const wc = resolveTargetWebContents(webContentsId);
  if (wc && !wc.isDestroyed()) {
    try {
      wc.focus();
      return { ok: true };
    } catch {}
  }
  return { ok: false };
});

// Lê posição exata e duração do vídeo para retomada sincronizada
ipcMain.handle('plasma:player-get-time', async (_event, { webContentsId } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { currentTime: 0, duration: 0, paused: true };
  for (const f of getAllFramesSafe(wc)) {
    try {
      const res = await f.executeJavaScript(`(() => {
        const v = document.querySelector('video');
        if (!v) return null;
        return { currentTime: Number(v.currentTime || 0), duration: Number(v.duration || 0), paused: Boolean(v.paused) };
      })()`);
      if (res && res.duration > 0) return res;
    } catch {}
  }
  return { currentTime: 0, duration: 0, paused: true };
});

// Avança/retrocede ±10s, +85s abertura ou retoma de um segundo exato
ipcMain.handle('plasma:player-seek', async (_event, { webContentsId, deltaSec = 0, absoluteSec = null } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { ok: false };
  const args = JSON.stringify({ deltaSec: Number(deltaSec || 0), absoluteSec });
  for (const f of getAllFramesSafe(wc)) {
    try {
      const res = await f.executeJavaScript(`((opts) => {
        const v = document.querySelector('video');
        if (!v) return null;
        const target = opts.absoluteSec !== null ? Number(opts.absoluteSec) : Number(v.currentTime || 0) + Number(opts.deltaSec || 0);
        const clamped = Math.max(0, v.duration ? Math.min(v.duration - 0.5, target) : target);
        v.currentTime = clamped;
        return { ok: true, currentTime: clamped };
      })(${args})`);
      if (res && res.ok) return res;
    } catch {}
  }
  return { ok: false };
});

// Verifica saúde do player atual para auto-failover (se der erro/indisponível/challenge, troca pro próximo servidor)
ipcMain.handle('plasma:player-check-health', async (_event, { webContentsId } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { healthy: false, reason: 'no-webview' };

  const frames = getAllFramesSafe(wc);
  let hasVideo = false;
  let videoReady = false;
  let hasSplashPlay = false;
  let hasError = false;
  let hasChallenge = false;

  const checkScript = `(() => {
    try {
      const url = String(location.href || '');
      const title = String(document.title || '');
      const bodyText = String((document.body && document.body.innerText) || '').slice(0, 1200);

      const videos = Array.from(document.querySelectorAll('video'));
      const hasVideo = videos.length > 0;
      const videoReady = videos.some((v) => v.readyState >= 1 || v.duration > 0 || Boolean(v.currentSrc || v.src));
      const hasSplash = Boolean(document.querySelector('#bigPlay, .jw-bigplay, #pl_but, .vjs-big-play-button, .plyr__control--overlaid'));

      const isChallenge =
        /challenges\\.cloudflare\\.com/i.test(url) ||
        Boolean(document.querySelector('iframe[src*="challenges.cloudflare.com"], .cf-turnstile, #turnstile-wrapper')) ||
        /(verify you are human|just a moment|checking your browser|not a robot)/i.test(title + ' ' + bodyText);

      const isError =
        !hasVideo &&
        !hasSplash &&
        /(media unavailable|media not found|video not found|file not found|no sources found|no streams found|couldn't find this content|could not find|404 not found|status code 404|this media is unavailable|video is unavailable|content unavailable|could not be loaded|failed to load|error code:)/i.test(title + ' ' + bodyText);

      return { hasVideo, videoReady, hasSplash, isChallenge, isError };
    } catch {
      return null;
    }
  })()`;

  for (const f of frames) {
    try {
      const r = await f.executeJavaScript(checkScript);
      if (!r) continue;
      if (r.hasVideo) hasVideo = true;
      if (r.videoReady) videoReady = true;
      if (r.hasSplash) hasSplashPlay = true;
      if (r.isChallenge) hasChallenge = true;
      if (r.isError) hasError = true;
    } catch {}
  }

  return {
    healthy: videoReady || hasVideo || hasSplashPlay,
    hasVideo,
    videoReady,
    hasSplashPlay,
    hasChallenge,
    hasError,
  };
});

// Injetor universal de controles (CC, Áudio/Dublagem e Tela Cheia) diretamente na barra única de QUALQUER player
ipcMain.handle('plasma:player-inject-bar', async (_event, { webContentsId } = {}) => {
  const wc = resolveTargetWebContents(webContentsId);
  if (!wc) return { injected: false };

  const frames = getAllFramesSafe(wc);
  const injectScript = `(() => {
    try {
      const video = document.querySelector('video');
      if (!video) return { ok: false, reason: 'no-video' };

      const emit = (action) => console.debug('__PLASMA_BAR_ACTION__:' + action);

      // Fecha popovers do Plasma se o usuário clicar na área do vídeo
      if (!window.__plasmaClickCloseBound) {
        window.__plasmaClickCloseBound = true;
        document.addEventListener('pointerdown', (e) => {
          const el = e.target && e.target.closest ? e.target.closest('[data-plasma-bar-btn="1"]') : null;
          if (!el) emit('close-popovers');
        }, true);
      }

      const mountIntoBar = () => {
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;

        const isVisibleCtrl = (el) => {
          if (!el || !el.getBoundingClientRect) return false;
          const r = el.getBoundingClientRect();
          // Aceita controles mesmo quando a barra do player está temporariamente auto-oculta (opacity:0 / fora da viewport)
          if (r.width === 0 && r.height === 0) return Boolean(el.id || el.className);
          return r.width >= 14 && r.width <= 140 && r.height >= 14 && r.height <= 100 && r.bottom >= vh * 0.45;
        };

        const findBtn = (selectors, textRe) => {
          for (const sel of selectors) {
            try {
              const found = Array.from(document.querySelectorAll(sel)).find((el) => !el.dataset.plasmaInjected && isVisibleCtrl(el));
              if (found) return found;
            } catch {}
          }
          if (textRe) {
            const all = Array.from(document.querySelectorAll('button, [role="button"], .art-control, .jw-icon'));
            const byMeta = all.find((el) => {
              if (el.dataset.plasmaInjected || !isVisibleCtrl(el)) return false;
              const meta = [el.id, el.className, el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('data-title'), el.getAttribute('data-plyr')].join(' ');
              return textRe.test(meta);
            });
            if (byMeta) return byMeta;
          }
          return null;
        };

        const ccBtn = findBtn(
          ['#ccBtn', '.jw-icon-cc', '.art-control-subtitle', '.vjs-subs-caps-button', '[data-plyr="captions"]', 'media-caption-button'],
          /(subtitle|caption|ccbtn|\\bcc\\b)/i
        );
        const setBtn = findBtn(
          ['#setBtn', '.jw-icon-settings', '.art-control-setting', '.vjs-menu-button', '[data-plyr="settings"]', 'media-menu-button'],
          /(setting|setbtn|config|gear)/i
        );
        const fsBtn = findBtn(
          ['#fsBtn', '.jw-icon-fullscreen', '.art-control-fullscreen', '.vjs-fullscreen-control', '[data-plyr="fullscreen"]', 'media-fullscreen-button'],
          /(fullscreen|fsbtn|tela cheia)/i
        );

        // 1. Liga o botão Fullscreen nativo da barra do player à Tela Cheia REAL do Electron
        if (fsBtn && fsBtn.dataset.plasmaFsHooked !== '1') {
          fsBtn.dataset.plasmaFsHooked = '1';
          fsBtn.setAttribute('data-plasma-bar-btn', '1');
          fsBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            emit('toggle-fullscreen');
          }, true);
        }

        // 2. Liga o botão CC nativo da barra do player ao menu unificado de Legendas do Plasma
        if (ccBtn && ccBtn.dataset.plasmaCcHooked !== '1') {
          ccBtn.dataset.plasmaCcHooked = '1';
          ccBtn.setAttribute('data-plasma-bar-btn', '1');
          ccBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            emit('toggle-captions');
          }, true);
        }

        // 3. Descobre o container da barra inferior direita para inserir o botão de Áudio (♫) entre CC e Engrenagem
        const anchor = ccBtn || setBtn || fsBtn;
        if (!anchor || !anchor.parentElement) return false;
        const barParent = anchor.parentElement;

        const styleClone = (btn, refEl) => {
          const refRect = refEl.getBoundingClientRect();
          btn.type = 'button';
          btn.className = refEl.className ? String(refEl.className).replace(/\\bactive\\b/g, '').trim() : '';
          btn.style.display = 'inline-flex';
          btn.style.alignItems = 'center';
          btn.style.justifyContent = 'center';
          btn.style.cursor = 'pointer';
          btn.style.background = 'transparent';
          btn.style.border = 'none';
          btn.style.color = '#ffffff';
          btn.style.padding = '0';
          btn.style.minWidth = Math.max(28, Math.round(refRect.width || 36)) + 'px';
          btn.style.height = Math.max(28, Math.round(refRect.height || 36)) + 'px';
          btn.style.flexShrink = '0';
          btn.style.opacity = '0.92';
          btn.addEventListener('mouseenter', () => { btn.style.opacity = '1'; });
          btn.addEventListener('mouseleave', () => { btn.style.opacity = '0.92'; });
        };

        // Se este player NÃO tiver botão CC próprio na barra, insere o botão CC do Plasma antes da engrenagem/fullscreen
        if (!ccBtn && !barParent.querySelector('[data-plasma-injected="cc"]')) {
          const newCc = document.createElement('button');
          newCc.dataset.plasmaInjected = 'cc';
          newCc.setAttribute('data-plasma-bar-btn', '1');
          newCc.setAttribute('aria-label', 'Legendas (CC)');
          newCc.title = 'Legendas (CC)';
          styleClone(newCc, anchor);
          newCc.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="2" y="4" width="20" height="16" rx="3" fill="currentColor"/><text x="12" y="15.5" text-anchor="middle" font-size="9.5" font-weight="900" font-family="Inter,Arial,sans-serif" fill="#090a0f">CC</text></svg>';
          newCc.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            emit('toggle-captions');
          }, true);
          barParent.insertBefore(newCc, setBtn || fsBtn || anchor);
        }

        // Insere o botão de Idioma do Áudio / Dublagem (♫) exatamente entre [CC] e [⚙] (como pedido pelo usuário)
        if (!barParent.querySelector('[data-plasma-injected="audio"]')) {
          const audioBtn = document.createElement('button');
          audioBtn.dataset.plasmaInjected = 'audio';
          audioBtn.setAttribute('data-plasma-bar-btn', '1');
          audioBtn.setAttribute('aria-label', 'Idioma do Áudio / Dublagem');
          audioBtn.title = 'Idioma do Áudio / Dublagem';
          styleClone(audioBtn, ccBtn || setBtn || fsBtn);
          audioBtn.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>';
          audioBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            emit('toggle-audio');
          }, true);

          if (ccBtn && ccBtn.parentElement === barParent) {
            if (ccBtn.nextSibling) barParent.insertBefore(audioBtn, ccBtn.nextSibling);
            else barParent.appendChild(audioBtn);
          } else if (setBtn && setBtn.parentElement === barParent) {
            barParent.insertBefore(audioBtn, setBtn);
          } else if (fsBtn && fsBtn.parentElement === barParent) {
            barParent.insertBefore(audioBtn, fsBtn);
          } else {
            barParent.appendChild(audioBtn);
          }
        }

        // Se o player NÃO tiver botão Fullscreen próprio na barra, adiciona um no final
        if (!fsBtn && !barParent.querySelector('[data-plasma-injected="fs"]')) {
          const newFs = document.createElement('button');
          newFs.dataset.plasmaInjected = 'fs';
          newFs.setAttribute('data-plasma-bar-btn', '1');
          newFs.setAttribute('aria-label', 'Tela Cheia');
          newFs.title = 'Tela Cheia (F)';
          styleClone(newFs, anchor);
          newFs.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M21 8V5a2 2 0 0 0-2-2h-3"></path><path d="M3 16v3a2 2 0 0 0 2 2h3"></path><path d="M16 21h3a2 2 0 0 0 2-2v-3"></path></svg>';
          newFs.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            emit('toggle-fullscreen');
          }, true);
          barParent.appendChild(newFs);
        }

        return true;
      };

      const mountedNow = mountIntoBar();

      // Observa mudanças no DOM do player caso a barra seja recriada dinamicamente (ex: React/Vidstack/Artplayer)
      if (!window.__plasmaBarObserver) {
        let debounce = null;
        window.__plasmaBarObserver = new MutationObserver(() => {
          clearTimeout(debounce);
          debounce = setTimeout(() => {
            try { mountIntoBar(); } catch {}
          }, 250);
        });
        try {
          window.__plasmaBarObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });
        } catch {}
      }

      return { ok: true, mountedNow };
    } catch {
      return { ok: false };
    }
  })()`;

  let injected = false;
  for (const f of frames) {
    try {
      const res = await f.executeJavaScript(injectScript);
      if (res && res.ok) injected = true;
    } catch {}
  }
  return { injected };
});

function buildAppMenu() {
  const template = [
    {
      label: 'Plasma',
      submenu: [
        { label: 'Recarregar', role: 'reload' },
        { label: 'Tela Cheia', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Sair', role: 'quit', accelerator: 'CmdOrCtrl+Q' },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { label: 'Desfazer', role: 'undo' },
        { label: 'Refazer', role: 'redo' },
        { type: 'separator' },
        { label: 'Recortar', role: 'cut' },
        { label: 'Copiar', role: 'copy' },
        { label: 'Colar', role: 'paste' },
        { label: 'Selecionar Tudo', role: 'selectAll' },
      ],
    },
    {
      label: 'Exibir',
      submenu: [
        { label: 'Aumentar Zoom', role: 'zoomIn' },
        { label: 'Diminuir Zoom', role: 'zoomOut' },
        { label: 'Tamanho Padrão', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Ferramentas de Desenvolvedor', role: 'toggleDevTools' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  // DNS-over-HTTPS automático para evitar bloqueio de DNS de operadoras em provedores de vídeo
  try {
    app.configureHostResolver({
      secureDnsMode: 'automatic',
      secureDnsServers: ['https://cloudflare-dns.com/dns-query', 'https://dns.google/dns-query'],
    });
  } catch {}

  serverHandle = await startServer({ port: Number(process.env.PORT || 3030), host: '127.0.0.1' });

  // Inicia sessão protegida com uBlock/EasyList (estratégia Mater Fatima)
  initPlayerSessionAndAdblocker().catch(() => {});

  const iconPath = path.join(APP_ROOT, 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: 'Plasma',
    backgroundColor: '#06060a',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });

  // Anexa preload anti-popup/anti-redirect a todo <webview> criado na janela
  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences) => {
    webPreferences.preload = path.join(__dirname, 'player-preload.cjs');
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
  });

  // Protege TODO <webview> criado dentro da janela principal com anti-popup + anti-redirect
  app.on('web-contents-created', (_ev, contents) => {
    if (contents.getType() === 'webview') {
      attachPlayerProtection(contents);
    }
  });

  // Garante que a janela principal do Plasma nunca navegue para fora do app local
  const isInternalUrl = (u) => Boolean(u && (u.startsWith(serverHandle.url) || u.startsWith('http://127.0.0.1') || u.startsWith('http://localhost')));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url)) return { action: 'allow' };
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isInternalUrl(url)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  await mainWindow.loadURL(serverHandle.url);

  mainWindow.on('enter-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('plasma:fullscreen-changed', true);
    }
  });
  mainWindow.on('leave-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('plasma:fullscreen-changed', false);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  // DNS-over-HTTPS Família (AdGuard Family): bloqueia pornografia e anúncios adultos sem bloquear vidsrc.sh/vidlink!
  try {
    app.configureHostResolver({
      secureDnsMode: 'automatic',
      secureDnsServers: ['https://family.adguard-dns.com/dns-query'],
    });
  } catch {}
  buildAppMenu();
  await createMainWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  if (serverHandle) {
    await serverHandle.close().catch(() => {});
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
