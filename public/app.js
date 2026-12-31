'use strict';

(() => {
  const isElectron = Boolean(window.plasmaBridge?.isElectron);
  const isPlasmaAndroidApp = Boolean(window.PlasmaAndroidApp) || /PlasmaAndroidApp\//i.test(navigator.userAgent || '');
  const LATEST_ANDROID_VERSION = '2.8.2';
  const androidStreamListeners = new Set();
  window.__onPlasmaAndroidStreamCaptured = (payload) => {
    androidStreamListeners.forEach((fn) => {
      try { fn(payload); } catch {}
    });
  };
  function hasAndroidHarvester() {
    try {
      return Boolean(window.PlasmaAndroidApp && typeof window.PlasmaAndroidApp.hasHarvester === 'function' && window.PlasmaAndroidApp.hasHarvester());
    } catch {
      return false;
    }
  }
  function hasNativeHarvester() {
    return (isElectron && Boolean(window.plasmaBridge?.onStreamCaptured)) || hasAndroidHarvester();
  }
  function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
  }
  if (isPlasmaAndroidApp) {
    document.documentElement.classList.add('is-android-app');
  }

  const AUDIO_LANGUAGES = [
    { code: 'auto', label: 'Original (Auto)', short: 'Original' },
    { code: 'pt-BR', label: 'Portuguese (Brazil)', short: 'PT-BR' },
    { code: 'ja', label: 'Japanese', short: 'Japanese' },
    { code: 'en', label: 'English', short: 'English' },
    { code: 'ko', label: 'Korean', short: 'Korean' },
    { code: 'de', label: 'German', short: 'German' },
    { code: 'es-419', label: 'Spanish (Latin America)', short: 'ES-Latam' },
    { code: 'es-ES', label: 'Spanish (Spain)', short: 'ES-Spain' },
    { code: 'fr', label: 'French', short: 'French' },
    { code: 'it', label: 'Italian', short: 'Italian' },
    { code: 'hi', label: 'Hindi', short: 'Hindi' },
    { code: 'ta', label: 'Tamil', short: 'Tamil' },
    { code: 'te', label: 'Telugu', short: 'Telugu' },
  ];

  // Servidores limpos verificados (failover automático para DNS bloqueado em 4G/5G/Wi-Fi)
  const EMBED_SERVERS = [
    // Servidores dedicados a ANIME (usam anilistId direto — separam áudio original SUB de DUB)
    {
      id: 'megaplay_sub',
      label: 'MegaPlay Anime (Original SUB)',
      origin: 'https://megaplay.buzz/',
      animeOnly: true,
      animeUrl: (anilistId, ep = 1) => `https://megaplay.buzz/stream/ani/${anilistId}/${ep}/sub`,
    },
    {
      id: 'vidnest_ani_sub',
      label: 'Vidnest Anime (Original SUB)',
      origin: 'https://vidnest.org/',
      animeOnly: true,
      animeUrl: (anilistId, ep = 1) => `https://vidnest.org/anime/${anilistId}/${ep}/sub`,
    },
    {
      id: 'megaplay_dub',
      label: 'MegaPlay Anime (DUB)',
      origin: 'https://megaplay.buzz/',
      animeOnly: true,
      animeUrl: (anilistId, ep = 1) => `https://megaplay.buzz/stream/ani/${anilistId}/${ep}/dub`,
    },
    {
      id: 'vidnest_ani_dub',
      label: 'Vidnest Anime (DUB)',
      origin: 'https://vidnest.org/',
      animeOnly: true,
      animeUrl: (anilistId, ep = 1) => `https://vidnest.org/anime/${anilistId}/${ep}/dub`,
    },
    {
      id: 'kuhi_sub',
      label: 'Direto (Japonês) · Kuhi',
      origin: 'http://127.0.0.1:8000/',
      animeOnly: true,
      direct: true,
      kuhiType: 'sub',
      animeUrl: (anilistId, ep = 1) => `kuhi://${anilistId}/${ep}/sub`,
    },
    {
      id: 'kuhi_dub',
      label: 'Direto (Dublado) · Kuhi',
      origin: 'http://127.0.0.1:8000/',
      animeOnly: true,
      direct: true,
      kuhiType: 'dub',
      animeUrl: (anilistId, ep = 1) => `kuhi://${anilistId}/${ep}/dub`,
    },
    {
      id: 'reanime_sub',
      label: 'ReAnime (Original SUB)',
      origin: 'https://flixcloud.cc/',
      animeOnly: true,
      reanimeType: 'sub',
      animeUrl: (anilistId, ep = 1) => `reanime://${anilistId}/${ep}/sub`,
    },
    {
      id: 'reanime_dub',
      label: 'ReAnime (DUB)',
      origin: 'https://flixcloud.cc/',
      animeOnly: true,
      reanimeType: 'dub',
      animeUrl: (anilistId, ep = 1) => `reanime://${anilistId}/${ep}/dub`,
    },
    {
      id: 'vidsrc',
      label: 'Vidsrc',
      origin: 'https://vidsrc.sh/',
      movie: (id, sub) => `https://vidsrc.sh/embed/movie/${id}${sub ? `?ds_lang=${encodeURIComponent(sub)}` : ''}`,
      tv: (id, s, e, sub) => `https://vidsrc.sh/embed/tv/${id}/${s}/${e}${sub ? `?ds_lang=${encodeURIComponent(sub)}` : ''}`,
    },
    {
      id: 'vidsrcsu',
      label: 'Vidsrc SU',
      origin: 'https://vidsrc.su/',
      movie: (id) => `https://vidsrc.su/embed/movie/${id}`,
      tv: (id, s, e) => `https://vidsrc.su/embed/tv/${id}/${s}/${e}`,
    },
    {
      id: 'vidfast',
      label: 'Vidfast',
      origin: 'https://vidfast.vc/',
      movie: (id, sub) => `https://vidfast.vc/movie/${id}?autoPlay=true${sub ? `&sub=${encodeURIComponent(sub)}` : ''}`,
      tv: (id, s, e, sub) => `https://vidfast.vc/tv/${id}/${s}/${e}?autoPlay=true${sub ? `&sub=${encodeURIComponent(sub)}` : ''}`,
    },
    {
      id: 'mapple',
      label: 'Mapple',
      origin: 'https://mapple.fun/',
      movie: (id) => `https://mapple.fun/watch/movie/${id}`,
      tv: (id, s, e) => `https://mapple.fun/watch/tv/${id}-${s}-${e}`,
    },
    {
      id: 'vidrock',
      label: 'Vidrock',
      origin: 'https://vidrock.net/',
      movie: (id) => `https://vidrock.net/movie/${id}`,
      tv: (id, s, e) => `https://vidrock.net/tv/${id}/${s}/${e}`,
    },
    
    {
      id: 'vidnest',
      label: 'Vidnest',
      origin: 'https://vidnest.org/',
      movie: (id) => `https://vidnest.org/movie/${id}`,
      tv: (id, s, e) => `https://vidnest.org/tv/${id}/${s}/${e}`,
    },
    {
      id: 'vidlink',
      label: 'Vidlink',
      origin: 'https://vidlink.pro/',
      movie: (id, sub, subFile, subLabel) => {
        const p = new URLSearchParams({ autoplay: 'true' });
        if (subFile) { p.set('sub_file', subFile); p.set('sub_label', subLabel || 'Português'); }
        return `https://vidlink.pro/movie/${id}?${p.toString()}`;
      },
      tv: (id, s, e, sub, subFile, subLabel) => {
        const p = new URLSearchParams({ autoplay: 'true' });
        if (subFile) { p.set('sub_file', subFile); p.set('sub_label', subLabel || 'Português'); }
        return `https://vidlink.pro/tv/${id}/${s}/${e}?${p.toString()}`;
      },
    },
    {
      id: 'multiembed',
      label: 'MultiEmbed',
      origin: 'https://multiembed.mov/',
      movie: (id) => `https://multiembed.mov/?video_id=${id}&tmdb=1`,
      tv: (id, s, e) => `https://multiembed.mov/?video_id=${id}&tmdb=1&s=${s}&e=${e}`,
    },
  ];

  // Cache de acessibilidade DNS por sessão (pula automaticamente servidores bloqueados no 4G/5G/Wi-Fi)
  const serverReachCache = new Map();
  async function isServerReachable(srv) {
    if (!srv?.origin) return true;
    if (serverReachCache.has(srv.id)) return serverReachCache.get(srv.id);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2200);
    try {
      await fetch(srv.origin, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      serverReachCache.set(srv.id, true);
      return true;
    } catch {
      clearTimeout(timer);
      serverReachCache.set(srv.id, false);
      return false;
    }
  }

  async function pickBestReachableServer(preferredId = 'vidsrc', item = state.player.item) {
    const pool = getServersForItem(item).filter((s) => !s.direct);
    const order = [
      ...pool.filter((s) => s.id === preferredId),
      ...pool.filter((s) => s.id !== preferredId),
    ];
    for (const srv of order) {
      if (await isServerReachable(srv)) return srv.id;
    }
    return order[0]?.id || preferredId;
  }

  const HOME_ROWS = [
    { kind: 'movies_recent', label: 'Filmes Recentes', jump: { section: 'movies', sub: 'now_playing' } },
    { kind: 'series_recent', label: 'Séries — Novos Episódios', jump: { section: 'series', sub: 'on_the_air' } },
    { kind: 'animations_recent', label: 'Animações — Recentes', jump: { section: 'animations', sub: 'airing' } },
    { kind: 'anilist_airing', label: 'Animes — Episódios Recentes', jump: { section: 'anime', sub: 'airing' } },
    { kind: 'movies_crowd', label: 'Aclamados pelo Povo · Filmes', jump: { section: 'movies', sub: 'crowd_favorites' } },
    { kind: 'movies_critics', label: 'Os Críticos Amam · Filmes', jump: { section: 'movies', sub: 'critics_love' } },
    { kind: 'anilist_crowd', label: 'Aclamados pelo Povo · Animes', jump: { section: 'anime', sub: 'crowd_favorites' } },
    { kind: 'anilist_critics', label: 'Os Críticos Amam · Animes', jump: { section: 'anime', sub: 'critics_love' } },
    { kind: 'trending', label: 'Em Alta Global', jump: { section: 'movies', sub: 'trending' } },
  ];

  const DISCOVER_CONFIG = {
    movies: {
      title: 'Filmes',
      subcats: [
        { id: 'all', label: 'Todos' },
        { id: 'trending', label: 'Em Alta' },
        { id: 'now_playing', label: 'Lançamentos' },
        { id: 'upcoming', label: 'Em Breve' },
        { id: 'crowd_favorites', label: 'Aclamados pelo Povo' },
        { id: 'critics_love', label: 'Os Críticos Amam' },
        { id: 'live_action', label: 'Live-Action' },
        { id: 'br', label: 'Brasil' },
        { id: 'us', label: 'EUA' },
        { id: 'europe', label: 'Europa' },
        { id: 'asia', label: 'Ásia' },
        { id: 'latam', label: 'América Latina' },
        { id: 'classic', label: 'Clássicos (Pré-2000)' },
        { id: 'action', label: 'Ação' },
        { id: 'adventure', label: 'Aventura' },
        { id: 'animation', label: 'Animação' },
        { id: 'comedy', label: 'Comédia' },
        { id: 'crime', label: 'Crime' },
        { id: 'documentary', label: 'Documentário' },
        { id: 'drama', label: 'Drama' },
        { id: 'family', label: 'Família' },
        { id: 'fantasy', label: 'Fantasia' },
        { id: 'scifi', label: 'Ficção Científica' },
        { id: 'horror', label: 'Terror' },
        { id: 'thriller', label: 'Suspense' },
        { id: 'mystery', label: 'Mistério' },
        { id: 'romance', label: 'Romance' },
        { id: 'war', label: 'Guerra' },
        { id: 'history', label: 'História' },
        { id: 'music', label: 'Música' },
        { id: 'western', label: 'Faroeste' },
      ],
    },
    series: {
      title: 'Séries',
      subcats: [
        { id: 'all', label: 'Todas' },
        { id: 'trending', label: 'Em Alta' },
        { id: 'on_the_air', label: 'No Ar Agora' },
        { id: 'upcoming', label: 'Em Breve' },
        { id: 'crowd_favorites', label: 'Aclamados pelo Povo' },
        { id: 'critics_love', label: 'Os Críticos Amam' },
        { id: 'kdrama', label: 'K-Dramas' },
        { id: 'jdrama', label: 'J-Dramas' },
        { id: 'uk', label: 'Britânicas' },
        { id: 'br', label: 'Brasileiras' },
        { id: 'action_adventure', label: 'Ação & Aventura' },
        { id: 'scifi_fantasy', label: 'Sci-Fi & Fantasia' },
        { id: 'drama', label: 'Drama' },
        { id: 'comedy', label: 'Comédia' },
        { id: 'crime', label: 'Crime' },
        { id: 'mystery', label: 'Mistério' },
        { id: 'documentary', label: 'Documentário' },
        { id: 'family', label: 'Família' },
        { id: 'war_politics', label: 'Guerra & Política' },
        { id: 'western', label: 'Faroeste' },
        { id: 'reality', label: 'Reality' },
      ],
    },
    animations: {
      title: 'Animações',
      subcats: [
        { id: 'all', label: 'Todas' },
        { id: 'airing', label: 'Recentes / No Ar' },
        { id: 'anim_movies', label: 'Longas Animados' },
        { id: 'crowd_favorites', label: 'Aclamados pelo Povo' },
        { id: 'critics_love', label: 'Os Críticos Amam' },
        { id: 'adult', label: 'Animação Adulta' },
        { id: 'kids', label: 'Infantil' },
        { id: 'classic', label: 'Clássicos (Pré-2000)' },
        { id: 'us', label: 'Estados Unidos' },
        { id: 'fr', label: 'França' },
        { id: 'br', label: 'Brasil' },
        { id: 'action_adventure', label: 'Ação & Aventura' },
        { id: 'comedy', label: 'Comédia' },
        { id: 'scifi_fantasy', label: 'Sci-Fi & Fantasia' },
        { id: 'drama', label: 'Drama' },
        { id: 'mystery', label: 'Mistério' },
        { id: 'family', label: 'Família' },
      ],
    },
    anime: {
      title: 'Animes',
      subcats: [
        { id: 'all', label: 'Todos' },
        { id: 'airing', label: 'Temporada Atual' },
        { id: 'upcoming', label: 'Em Breve' },
        { id: 'crowd_favorites', label: 'Aclamados pelo Povo' },
        { id: 'critics_love', label: 'Os Críticos Amam' },
        { id: 'jp', label: 'Japão (Animes)' },
        { id: 'cn', label: 'China (Donghua)' },
        { id: 'kr', label: 'Coreia (Aeni)' },
        { id: 'tw', label: 'Taiwan' },
        { id: 'anime_movies', label: 'Filmes de Anime' },
        { id: 'shonen', label: 'Shonen' },
        { id: 'seinen', label: 'Seinen' },
        { id: 'shojo', label: 'Shojo' },
        { id: 'isekai', label: 'Isekai' },
        { id: 'mecha', label: 'Mecha' },
        { id: 'slice_of_life', label: 'Slice of Life' },
        { id: 'psychological', label: 'Psicológico' },
        { id: 'sports', label: 'Esportes' },
        { id: 'action', label: 'Ação' },
        { id: 'adventure', label: 'Aventura' },
        { id: 'comedy', label: 'Comédia' },
        { id: 'drama', label: 'Drama' },
        { id: 'fantasy', label: 'Fantasia' },
        { id: 'mystery', label: 'Mistério' },
        { id: 'romance', label: 'Romance' },
        { id: 'scifi', label: 'Sci-Fi' },
        { id: 'horror', label: 'Terror' },
      ],
    },
  };

  const state = {
    info: null,
    profiles: [],
    currentProfile: null,
    unlockedMasterPin: '',
    section: 'all',
    searchQuery: '',
    rowCache: new Map(),
    watchlist: [],
    favorites: [],
    waitlist: [],
    userRatings: [],
    watchlistTab: 'favorites',
    history: [],
    flags: { hidden: [], watched: [] },
    recommendations: { reason: '', results: [] },
    prefs: {
      autoNextEp: true,
      subStyle: {
        fontSize: 1.05,
        fontFamily: 'Inter, -apple-system, sans-serif',
        color: '#ffffff',
        textOpacity: 1,
        bgColor: '#000000',
        bgOpacity: 0.72,
        bottomPct: 4,
      },
    },
    renderedItems: [],
    heroItem: null,
    discover: {
      category: 'movies',
      sub: 'all',
      sort: 'popularity.desc',
      lang: '',
      year: '',
      cert: '',
      page: 0,
      totalPages: 1,
      totalResults: 0,
      loading: false,
      items: [],
      seenKeys: new Set(),
      reqId: 0,
    },
    acervo: {
      tab: 'archive', // 'archive' | 'custom' | 'offline'
      query: '',
      collection: '',
      page: 1,
      totalResults: 0,
      items: [],
      customItems: [],
      repos: [],
      downloads: [],
      dlTimer: null,
    },
    search: {
      query: '',
      scope: 'all',
      media: 'all',
      year: '',
      minRating: '0',
      personId: null,
      page: 0,
      totalPages: 1,
      totalResults: 0,
      loading: false,
      items: [],
      archiveItems: [],
      seenKeys: new Set(),
      reqId: 0,
    },
    adblock: {
      enabled: true,
      ready: false,
      blockedCount: 0,
      blockedRedirects: 0,
      redirectLock: true,
      engine: 'uBlock / EasyList + Anti-Redirect',
    },
    player: {
      open: false,
      fullScreen: false,
      kind: 'embed', // 'embed' | 'native'
      item: null,
      serverId: 'vidsrc',
      season: 1,
      episode: 1,
      seasons: [],
      episodes: [],
      currentUrl: '',
      webviewEl: null,
      nativeVideoEl: null,
      triedServers: new Set(),
      healthTimers: [],
      nativeAudioTracks: [],
      nativeTextTracks: [],
      externalSubtitles: [],
      loadingExtSubs: false,
      activeAudioKey: localStorage.getItem('plasma_pref_audio') || 'preset:auto',
      activeAudioLabel: localStorage.getItem('plasma_pref_audio_label') || 'Original',
      activeSubKey: 'off',
      activeSubLabel: 'Off',
      activeSubVtt: '',
      activeSubLang: localStorage.getItem('plasma_pref_sub_lang') || 'pt',
      subDelay: 0,
      trackDetectTimer: null,
      autoPlayTimers: [],
      autoPlayDoneForUrl: '',
      // Estado do "Modo Colheita" (ativado automaticamente no Electron e no APK Android v2.8.0+)
      harvestMode: hasNativeHarvester(),
      harvestActive: false,
      harvestCount: 0,
      harvestTimer: null,
      harvestTickTimer: null,
      harvestAutoPlayTimers: [],
      harvestWebviewEl: null,
      harvestUnsub: null,
      harvestLastStream: '',
      harvestLastEntry: null,
      harvestWinnerId: '',
      harvestTried: new Set(),
      audioSearch: null,
      langMatrix: {},
      langScan: null,
      autoAudioTriedForKey: '',
      hlsInstance: null,
      archiveMatchKey: '',
      archiveMatchPromise: null,
      archiveMatchData: null,
      archiveMeta: null,
      archiveCandidates: [],
      archiveFallbackTried: false,
    },
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  function formatNumber(n) {
    try {
      return Number(n || 0).toLocaleString('pt-BR');
    } catch {
      return String(n || 0);
    }
  }

  function renderStars(rating10) {
    const val = Math.max(0, Math.min(10, Number(rating10 || 0)));
    const stars5 = Math.round(val) / 2;
    const full = Math.floor(stars5);
    const half = stars5 - full >= 0.5 ? 1 : 0;
    const empty = Math.max(0, 5 - full - half);
    return '★'.repeat(full) + (half ? '⯨' : '') + '☆'.repeat(empty);
  }

  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    $('toastContainer').appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function getApiBase() {
    return String(window.PLASMA_API_BASE || localStorage.getItem('plasma_api_base') || '').replace(/\/+$/, '');
  }

  function getAuthToken() {
    return localStorage.getItem('plasma_auth_token') || '';
  }

  function setAuthToken(tok) {
    if (tok) localStorage.setItem('plasma_auth_token', tok);
    else localStorage.removeItem('plasma_auth_token');
  }

  async function api(url, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const tok = getAuthToken();
    if (tok) headers.Authorization = `Bearer ${tok}`;
    if (state.currentProfile) {
      headers['x-profile-id'] = String(state.currentProfile.id);
    }

    if (window.plasmaCloud?.enabled && !/^https?:\/\//i.test(url)) {
      try {
        const cloudRes = await window.plasmaCloud.handleApi(url, { ...opts, headers });
        if (cloudRes !== null && cloudRes !== undefined) return cloudRes;
      } catch (err) {
        // Cloud falhou (sessão Supabase ainda restaurando no boot frio, rede do celular,
        // TMDB key não cacheada...): NÃO limpa o token local (auths são independentes) e
        // NÃO mostra o gate — cai para o servidor local (PC), que tem a chave TMDB e auth própria.
        console.warn(`[Plasma Cloud] ${url} falhou no cloud (${err.message || err}); tentando servidor local`);
      }
    }

    const reqOpts = { ...opts, headers };
    if (reqOpts.body && typeof reqOpts.body === 'object') {
      headers['Content-Type'] = 'application/json';
      reqOpts.body = JSON.stringify(reqOpts.body);
    }
    const fullUrl = /^https?:\/\//i.test(url) ? url : `${getApiBase()}${url}`;
    const res = await fetch(fullUrl, reqOpts);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && data.requireAuth && !url.includes('/api/auth/login')) {
      if (!window.plasmaCloud?.enabled) {
        setAuthToken('');
        showAuthGate();
      }
      throw new Error(data.error || 'Sessão expirada.');
    }
    if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);
    return data;
  }

  function showAuthGate(errMsg = '') {
    $('authGate').classList.remove('hidden');
    $('authError').textContent = errMsg || '';
    $('authPassword').value = '';
    setTimeout(() => $('authUsername').focus(), 80);
  }

  function hideAuthGate() {
    $('authGate').classList.add('hidden');
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  function applyAccent(accent) {
    const valid = ['plasma', 'void', 'cyan', 'sakura', 'crimson', 'amber'];
    const chosen = valid.includes(accent) ? accent : 'plasma';
    document.documentElement.setAttribute('data-accent', chosen);
    localStorage.setItem('plasma_accent', chosen);
    document.querySelectorAll('[data-accent-val]').forEach((b) => {
      b.classList.toggle('active', b.dataset.accentVal === chosen);
    });
  }

  // ---------- Watchlist ----------
  function isInWatchlist(item) {
    if (!item || !item.tmdbId) return false;
    return state.watchlist.some((w) => Number(w.tmdbId) === Number(item.tmdbId) && w.type === item.type);
  }

  async function toggleWatchlist(item) {
    if (!item || !item.tmdbId) return;
    try {
      const res = await api('/api/online/watchlist/toggle', { method: 'POST', body: item });
      state.watchlist = await api('/api/online/watchlist');
      updatePlayerWatchlistBtn();
      if (state.heroItem && state.heroItem.tmdbId === item.tmdbId) renderHero(state.heroItem);
      if (state.section === 'watchlist') renderCurrentView();
      toast(res.inList ? 'Adicionado à Minha Lista!' : 'Removido da Minha Lista.', 'success');
    } catch (err) {
      toast(err.message);
    }
  }

  function updatePlayerWatchlistBtn() {
    const btn = $('btnPlayerWatchlist');
    if (!state.player.item || !state.player.item.tmdbId) {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    btn.textContent = isInWatchlist(state.player.item) ? '✓ Na Minha Lista' : '+ Minha Lista';
  }

  // ---------- Adblock Status UI (apenas em Configurações) ----------
  function renderAdblockUI() {
    const ab = state.adblock;
    const toggleBtn = $('btnSettingsToggleAdblock');
    if (toggleBtn) {
      toggleBtn.textContent = ab.enabled ? 'Pausar uBlock' : 'Ativar uBlock';
    }
    const infoBox = $('settingsAdblockInfo');
    if (infoBox) {
      infoBox.innerHTML = isElectron
        ? `<strong>${esc(ab.engine)}</strong><br>
           Status: <strong>${ab.enabled ? (ab.ready ? 'Ativo (EasyList + EasyPrivacy)' : 'Inicializando listas...') : 'Pausado'}</strong><br>
           Bloqueios nesta sessão: <strong>${ab.blockedCount || 0} anúncios</strong> e <strong>${ab.blockedRedirects || 0} popups/redirecionamentos</strong>.`
        : 'Execute o Plasma pelo app Electron para ativar o bloqueador nativo uBlock/EasyList e a trava anti-redirecionamento.';
    }
  }

  async function refreshAdblockStatus() {
    if (!isElectron) {
      renderAdblockUI();
      return;
    }
    try {
      const status = await window.plasmaBridge.getAdblockStatus();
      state.adblock = { ...state.adblock, ...status };
      renderAdblockUI();
    } catch {}
  }

  // ---------- Fullscreen Sync ----------
  function applyFullScreenUI(isFull) {
    state.player.fullScreen = Boolean(isFull && state.player.open);
    document.body.classList.toggle('player-fullscreen', state.player.fullScreen);
    $('playerPanel').classList.toggle('fullscreen-mode', state.player.fullScreen);
  }

  async function setPlayerFullScreen(enabled) {
    const target = Boolean(enabled);
    if (isElectron) {
      const actual = await window.plasmaBridge.setFullScreen(target);
      applyFullScreenUI(actual);
    } else {
      try {
        if (target) await $('playerPanel').requestFullscreen?.();
        else if (document.fullscreenElement) await document.exitFullscreen?.();
      } catch {}
      applyFullScreenUI(target);
    }
  }

  // ---------- Embedded Chromium Webview + Auto-Failover + Focus Fix ----------
  function getActiveWebviewId() {
    if (!isElectron || !state.player.webviewEl) return 0;
    try {
      return typeof state.player.webviewEl.getWebContentsId === 'function'
        ? state.player.webviewEl.getWebContentsId()
        : 0;
    } catch {
      return 0;
    }
  }

  // Diagnóstico do <video>: erros de decodificação (ex.: HEVC) e travamento em 0 — antes silenciosos
  function attachVideoDiagnostics(video, onFatal, label = 'vídeo') {
    video.addEventListener('error', () => {
      const e = video.error;
      const msg = e ? `código ${e.code}${e.message ? ` — ${e.message}` : ''}` : 'desconhecido';
      console.warn(`[Plasma Player] ${label} error:`, msg, String(video.currentSrc || '').slice(0, 120));
      if (state.player.open) onFatal(msg);
    });
    let stallLast = -1;
    let stallCount = 0;
    const stallTimer = setInterval(() => {
      try {
        if (!state.player.open || state.player.kind !== 'native' || state.player.nativeVideoEl !== video) { clearInterval(stallTimer); return; }
        if (video.paused || video.seeking || video.ended || video.readyState < 2 || !video.duration || !document.hasFocus()) {
          stallLast = video.currentTime;
          stallCount = 0;
          return;
        }
        if (Math.abs(video.currentTime - stallLast) < 0.05) {
          stallCount += 1;
          // Tenta recuperar o buffer no mesmo servidor antes de trocar (evita perder vídeos que já começaram a tocar!)
          if (stallCount === 2 && video._hls) {
            try { video._hls.startLoad(); } catch {}
          }
          if (stallCount === 4) toast(`${label.charAt(0).toUpperCase() + label.slice(1)} travado — tentando outro servidor…`, 'error');
          if (stallCount >= 5) { clearInterval(stallTimer); onFatal('vídeo travado'); }
        } else {
          stallCount = 0;
        }
        stallLast = video.currentTime;
      } catch {}
    }, 4000);
    state.player.stallTimer = stallTimer;
  }

  // ===== Cache do stream colhido por título+episódio (reabrir = instantâneo) =====
  function harvestCacheKey() {
    const it = state.player.item || {};
    return `${it.tmdbId || 'x'}:${it.type || 'movie'}:${state.player.season || 1}:${state.player.episode || 1}`;
  }
  function harvestCacheGet(key) {
    try {
      const all = JSON.parse(localStorage.getItem('plasma_harvest_cache') || '{}');
      const e = all[key];
      if (e && e.url && Date.now() - (e.ts || 0) < 40 * 60000) return e;
      if (e) { delete all[key]; localStorage.setItem('plasma_harvest_cache', JSON.stringify(all)); }
    } catch {}
    return null;
  }
  function harvestCacheSet(key, entry) {
    try {
      const all = JSON.parse(localStorage.getItem('plasma_harvest_cache') || '{}');
      all[key] = { url: entry.url, referer: entry.referer || '', srvId: state.player.serverId, ts: Date.now() };
      const keys = Object.keys(all);
      if (keys.length > 80) {
        keys.sort((x, y) => (all[x].ts || 0) - (all[y].ts || 0));
        for (const k of keys.slice(0, keys.length - 80)) delete all[k];
      }
      localStorage.setItem('plasma_harvest_cache', JSON.stringify(all));
    } catch {}
  }
  function harvestCacheClear(key) {
    try {
      const all = JSON.parse(localStorage.getItem('plasma_harvest_cache') || '{}');
      if (all[key]) { delete all[key]; localStorage.setItem('plasma_harvest_cache', JSON.stringify(all)); }
    } catch {}
  }

  // ===== Controle Kuhi inteligente: vencedor rápido + fila sequencial + hover sob demanda =====
  const kuhiWinnerProvider = new Map(); // anilistId -> { provider, elapsedMs, ts }
  const KUHI_WINNER_TTL_MS = 60 * 60 * 1000;
  function rememberKuhiProvider(anilistId, provider, elapsedMs) {
    const id = Number(anilistId);
    const prov = String(provider || '').trim().toLowerCase();
    // Só lembra se o provedor respondeu rápido (<=20s) e não for reanime (flixcloud encriptado/403)
    if (!id || !prov || prov === 'reanime' || Number(elapsedMs) > 20000) return;
    kuhiWinnerProvider.set(id, { provider: prov, elapsedMs: Number(elapsedMs) || 0, ts: Date.now() });
    if (kuhiWinnerProvider.size > 60) {
      const oldest = kuhiWinnerProvider.keys().next().value;
      if (oldest !== undefined) kuhiWinnerProvider.delete(oldest);
    }
  }
  function getKuhiPreferredProvider(anilistId) {
    const hit = kuhiWinnerProvider.get(Number(anilistId));
    if (hit && Date.now() - hit.ts < KUHI_WINNER_TTL_MS) return hit.provider;
    return '';
  }
  function buildKuhiExtractUrl(anilistId, ep, type, forceProvider = '') {
    const pref = String(forceProvider || getKuhiPreferredProvider(anilistId) || '').trim();
    return `${getApiBase()}/api/kuhi/anime/extract/${Number(anilistId)}?e=${Number(ep)}&type=${encodeURIComponent(type)}${pref ? `&provider=${encodeURIComponent(pref)}` : ''}`;
  }
  function cancelKuhiPrefetch({ clearHover = false } = {}) {
    state.player.kuhiPrefetchGen = (state.player.kuhiPrefetchGen || 0) + 1;
    if (state.player.kuhiPrefetchAbort) {
      try { state.player.kuhiPrefetchAbort.abort(); } catch {}
      state.player.kuhiPrefetchAbort = null;
    }
    if (clearHover && state.player.kuhiHoverTimer) {
      clearTimeout(state.player.kuhiHoverTimer);
      state.player.kuhiHoverTimer = null;
    }
  }
  async function prefetchKuhiEpisodeNow(epNum) {
    const it = state.player.item;
    const def = EMBED_SERVERS.find((s5) => s5.id === state.player.serverId);
    if (!it || !def?.direct || !Number(it.anilistId) || !epNum) return;
    const baseSeas = state.player.season || 1;
    const key = `${it.tmdbId}:tv:${baseSeas}:${epNum}`;
    if (harvestCacheGet(key) || epNum === state.player.episode) return;
    // Pausa a fila de fundo para dar prioridade total ao episódio em hover/foco
    cancelKuhiPrefetch();
    const myGen = state.player.kuhiPrefetchGen;
    const ctrl = new AbortController();
    state.player.kuhiPrefetchAbort = ctrl;
    const tt = def.kuhiType || 'sub';
    try {
      const t0 = Date.now();
      const timeoutId = setTimeout(() => { try { ctrl.abort(); } catch {} }, 45000);
      const r = await fetch(buildKuhiExtractUrl(it.anilistId, epNum, tt), { signal: ctrl.signal });
      clearTimeout(timeoutId);
      if (!r.ok || state.player.kuhiPrefetchGen !== myGen) return;
      const d = await r.json();
      const st0 = pickPlayableKuhiStream(d.streams);
      if (st0) {
        rememberKuhiProvider(it.anilistId, d.provider, Date.now() - t0);
        harvestCacheSet(key, { url: st0.url, referer: st0.referer || 'https://megaplay.buzz/' });
      }
    } catch {} finally {
      if (state.player.kuhiPrefetchAbort === ctrl) state.player.kuhiPrefetchAbort = null;
      // Retoma a fila sequencial se o usuário não clicou/trocou de episódio
      if (state.player.open && state.player.kind === 'native' && state.player.kuhiPrefetchGen === myGen) {
        scheduleNextEpisodePrefetch();
      }
    }
  }

  // ===== Pré-carregar o próximo episódio em background (enquanto o atual toca) =====
  function scheduleNextEpisodePrefetch() {
    try {
      (state.player.prefetchTimers || []).forEach((t) => clearTimeout(t));
      state.player.prefetchTimers = [];
      cancelKuhiPrefetch();
      const it = state.player.item;
      if (!it || it.type !== 'tv' || !state.player.serverId) return;
      const baseSeas = state.player.season || 1;
      const def = EMBED_SERVERS.find((s5) => s5.id === state.player.serverId);
      if (!def) return;
      let eps = (state.player.episodes || []).map((e2) => Number(e2.episode)).filter((n) => n > 0);
      if (!eps.length) eps = [baseEp() + 1, baseEp() + 2, baseEp() + 3];
      function baseEp() { return state.player.episode || 1; }

      if (def.direct) {
        // KUHI: temporada inteira em FILA SEQUENCIAL (1 por vez), só começa depois do vídeo atual estar tocando
        const tt = def.kuhiType || 'sub';
        const curEp = baseEp();
        const ordered = [...eps.filter((ep) => ep > curEp), ...eps.filter((ep) => ep < curEp)];
        const queue = ordered.filter((ep) => !harvestCacheGet(`${it.tmdbId}:tv:${baseSeas}:${ep}`));
        if (!queue.length) return;
        const myGen = state.player.kuhiPrefetchGen;
        const stillValid = () =>
          state.player.open &&
          state.player.kind === 'native' &&
          state.player.item?.tmdbId === it.tmdbId &&
          state.player.season === baseSeas &&
          state.player.kuhiPrefetchGen === myGen;

        const runSeq = async (idx) => {
          if (idx >= queue.length || !stillValid()) return;
          const ep = queue[idx];
          const key = `${it.tmdbId}:tv:${baseSeas}:${ep}`;
          if (!harvestCacheGet(key)) {
            const ctrl = new AbortController();
            state.player.kuhiPrefetchAbort = ctrl;
            try {
              const t0 = Date.now();
              const timeoutId = setTimeout(() => { try { ctrl.abort(); } catch {} }, 45000);
              const r = await fetch(buildKuhiExtractUrl(it.anilistId, ep, tt), { signal: ctrl.signal });
              clearTimeout(timeoutId);
              if (r.ok && stillValid()) {
                const d = await r.json();
                const st0 = pickPlayableKuhiStream(d.streams);
                if (st0) {
                  rememberKuhiProvider(it.anilistId, d.provider, Date.now() - t0);
                  harvestCacheSet(key, { url: st0.url, referer: st0.referer || 'https://megaplay.buzz/' });
                }
              }
            } catch {} finally {
              if (state.player.kuhiPrefetchAbort === ctrl) state.player.kuhiPrefetchAbort = null;
            }
          }
          if (!stillValid()) return;
          const tNext = setTimeout(() => runSeq(idx + 1), 1500);
          (state.player.prefetchTimers = state.player.prefetchTimers || []).push(tNext);
        };

        const startWhenPlaying = () => {
          if (!stillValid()) return;
          const t0 = setTimeout(() => runSeq(0), 2500);
          (state.player.prefetchTimers = state.player.prefetchTimers || []).push(t0);
        };
        const vid = state.player.nativeVideoEl;
        if (vid && !(vid.readyState >= 3 && !vid.paused)) {
          const onPlay = () => { startWhenPlaying(); };
          vid.addEventListener('playing', onPlay, { once: true });
          const tFallback = setTimeout(() => {
            vid.removeEventListener('playing', onPlay);
            if (stillValid() && vid.currentTime >= 0) startWhenPlaying();
          }, 12000);
          (state.player.prefetchTimers = state.player.prefetchTimers || []).push(tFallback);
        } else {
          startWhenPlaying();
        }
        return;
      }

      // EMBEDS: janela dos próximos 3 com webview (custo alto por episódio)
      const win = (eps.length ? eps : [baseEp() + 1, baseEp() + 2, baseEp() + 3]).filter((ep) => ep !== baseEp()).slice(0, 3);
      win.forEach((nextEp, ix) => {
        const key = `${it.tmdbId}:tv:${baseSeas}:${nextEp}`;
        if (harvestCacheGet(key)) return;
        const t = setTimeout(async () => {
          try {
            if (!state.player.open || state.player.kind !== 'native') return;
            if (state.player.item?.tmdbId !== it.tmdbId || state.player.season !== baseSeas) return;
            if (langScanActive() || state.player.harvestActive || state.player.prefetchActive) return;
            if (harvestCacheGet(key)) return;
            if (await isServerUnhealthy(def)) return;
            const slot = $('playerHarvesterSlot');
            if (!slot || slot.querySelector('webview')) return;
            state.player.prefetchActive = true;
            const wv = document.createElement('webview');
            wv.setAttribute('partition', 'persist:plasma-player');
            wv.setAttribute('allowpopups', 'false');
            wv.style.width = '960px';
            wv.style.height = '540px';
            const cleanup = () => {
              try { if (state.player.prefetchUnsub) { state.player.prefetchUnsub(); state.player.prefetchUnsub = null; } } catch {}
              try { wv.remove(); } catch {}
              state.player.prefetchActive = false;
            };
            const onCap = (payload) => {
              const e2 = payload?.entry;
              if (e2?.url) {
                harvestCacheSet(key, { url: e2.url, referer: e2.referer || '' });
                cleanup();
              }
            };
            state.player.prefetchUnsub = window.plasmaBridge?.onStreamCaptured ? window.plasmaBridge.onStreamCaptured(onCap) : null;
            slot.appendChild(wv);
            wv.setAttribute('src', buildEmbedUrl(def.id, it, baseSeas, nextEp));
            setTimeout(() => { if (state.player.prefetchActive) cleanup(); }, 14000);
          } catch {}
        }, 20000 + ix * 20000);
        (state.player.prefetchTimers = state.player.prefetchTimers || []).push(t);
      });
    } catch {}
  }

  // ===== Progresso por episódio (salvar + retomar) =====
  function findHistoryEntry() {
    const it = state.player.item || {};
    const list = Array.isArray(state.history) ? state.history : [];
    return list.find((h2) => Number(h2.tmdb_id ?? h2.tmdbId) === Number(it.tmdbId)
      && String(h2.media_type || h2.type || '') === String(it.type || 'movie')
      && Number(h2.season || 1) === Number(state.player.season || 1)
      && Number(h2.episode || 1) === Number(state.player.episode || 1)) || null;
  }

  function flushWatchProgress() {
    try {
      const v = state.player.nativeVideoEl;
      const it = state.player.item;
      if (!v || !it?.tmdbId || !v.duration || !Number.isFinite(v.duration)) return;
      if (v.currentTime < 5 || v.currentTime > v.duration - 20) return;
      const posBody = {
        tmdbId: it.tmdbId,
        type: it.type || 'movie',
        season: state.player.season || 1,
        episode: state.player.episode || 1,
        positionSec: Math.floor(v.currentTime),
        durationSec: Math.floor(v.duration),
      };
      api('/api/online/progress', { method: 'POST', body: posBody }).catch(() => {});
      api('/api/online/history', {
        method: 'POST',
        body: { ...it, season: state.player.season, episode: state.player.episode, serverId: state.player.serverId },
      }).catch(() => {});
    } catch {}
  }

  function attachProgressSaver(video) {
    try {
      let lastSave = 0;
      let resumeSec = 0;
      let resumeFetched = false;
      const fetchResume = async () => {
        if (resumeFetched) return;
        resumeFetched = true;
        try {
          const it = state.player.item || {};
          if (!it.tmdbId) return;
          const rows = await api('/api/online/progress').catch(() => []);
          const row = (Array.isArray(rows) ? rows : []).find((r2) => Number(r2.tmdbId) === Number(it.tmdbId)
            && String(r2.type || 'movie') === String(it.type || 'movie')
            && Number(r2.season || 1) === Number(state.player.season || 1)
            && Number(r2.episode || 1) === Number(state.player.episode || 1));
          resumeSec = Number(row?.positionSec || 0);
        } catch { resumeSec = 0; }
        tryResume();
      };
      const tryResume = () => {
        if (state.player.resumeAppliedFor === state.player.currentUrl) return;
        if (resumeSec > 30 && video.duration && resumeSec < video.duration - 30) {
          video.currentTime = resumeSec;
          const mm = String(Math.floor(resumeSec / 60)).padStart(2, '0');
          const ss = String(Math.floor(resumeSec % 60)).padStart(2, '0');
          toast(`Retomando de ${mm}:${ss}`, 'success');
        }
        state.player.resumeAppliedFor = state.player.currentUrl;
      };
      video.addEventListener('loadedmetadata', () => { fetchResume().then(tryResume); }, { once: true });
      video.addEventListener('play', () => { fetchResume().then(tryResume); }, { once: true });
      video.addEventListener('timeupdate', () => {
        const now = Date.now();
        if (now - lastSave > 15000 && !video.paused && video.duration) {
          lastSave = now;
          flushWatchProgress();
        }
      });
      video.addEventListener('pause', () => { if (video.currentTime > 5) flushWatchProgress(); });
    } catch {}
  }

  function clearPlayerTimers() {
    state.player.autoPlayTimers.forEach((t) => clearTimeout(t));
    state.player.autoPlayTimers = [];
    state.player.healthTimers.forEach((t) => clearTimeout(t));
    state.player.healthTimers = [];
    clearTimeout(state.player.trackDetectTimer);
    if (state.player.stallTimer) { clearInterval(state.player.stallTimer); state.player.stallTimer = null; }
    (state.player.prefetchTimers || []).forEach((t) => clearTimeout(t));
    state.player.prefetchTimers = [];
    if (state.player.prefetchActive) {
      try { if (state.player.prefetchUnsub) { state.player.prefetchUnsub(); state.player.prefetchUnsub = null; } } catch {}
      try { $('playerHarvesterSlot')?.querySelector('webview')?.remove(); } catch {}
      state.player.prefetchActive = false;
    }
  }

  // ---------- Modo Colheita: player próprio (<video> + hls.js) sem iframe visível ----------
  function renderHarvestChipUI() {
    const btn = $('btnHarvestMode');
    const badge = $('harvestCountBadge');
    if (!btn) return;
    const canHarvest = hasNativeHarvester();
    btn.classList.toggle('hidden', !canHarvest);
    btn.classList.toggle('active', Boolean(state.player.harvestMode));
    if (badge) badge.textContent = String(state.player.harvestCount || 0);
  }

  function destroyHlsInstance() {
    destroyScrubPreview();
    if (state.player.hlsInstance) {
      try { state.player.hlsInstance.destroy(); } catch {}
      state.player.hlsInstance = null;
    }
  }

  let playerOsdTimer = null;
  function showPlayerOsd(text) {
    const el = $('playerOsdBadge');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(playerOsdTimer);
    playerOsdTimer = setTimeout(() => el.classList.add('hidden'), 780);
  }

  // Preview de miniatura (frame) na barra de progresso — pré-aquece metadados sem baixar vídeo e busca imediata (leading-edge)
  const scrubPreview = {
    sourceUrl: '',
    isHls: false,
    videoEl: null,
    hls: null,
    offscreen: null,
    prewarmTimer: null,
    seekWatchdog: null,
    bucketSec: 8,
    manifestReady: false,
    hlsStarted: false,
    isSeeking: false,
    activeBucket: -1,
    activeSec: -1,
    drawnBucket: -1,
    seekingBucket: -1,
    seekingTargetSec: -1,
    queuedSec: null,
    queuedBucket: -1,
    cache: new Map(),
    ready: false,
  };

  function getScrubBucketSec(dur) {
    if (!dur || !Number.isFinite(dur) || dur <= 0) return 8;
    return Math.max(4, Math.min(12, Math.round(dur / 240)));
  }

  function setScrubPreviewLoading(loading) {
    const canvas = $('cpbPreviewCanvas');
    if (canvas) canvas.classList.toggle('loading', Boolean(loading));
  }

  function clearScrubPreviewCanvas(showLoading = false) {
    const canvas = $('cpbPreviewCanvas');
    if (!canvas) return;
    try {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    } catch {}
    scrubPreview.drawnBucket = -1;
    setScrubPreviewLoading(showLoading);
  }

  function drawVideoToPreviewCanvas(canvas, pv) {
    if (!canvas || !pv || !pv.videoWidth || !pv.videoHeight) return false;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.fillStyle = '#0d0e16';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const scale = Math.min(canvas.width / pv.videoWidth, canvas.height / pv.videoHeight);
      const dw = pv.videoWidth * scale;
      const dh = pv.videoHeight * scale;
      const dx = (canvas.width - dw) / 2;
      const dy = (canvas.height - dh) / 2;
      ctx.drawImage(pv, dx, dy, dw, dh);
      return true;
    } catch {
      return false;
    }
  }

  function drawCachedBucketToCanvas(bucket, isExact = true) {
    const dataUrl = scrubPreview.cache.get(bucket);
    const canvas = $('cpbPreviewCanvas');
    if (!dataUrl || !canvas) return false;
    if (scrubPreview.drawnBucket === bucket) {
      if (isExact) setScrubPreviewLoading(false);
      return true;
    }
    const expectedActive = scrubPreview.activeBucket;
    const img = new Image();
    img.onload = () => {
      if (Math.abs(scrubPreview.activeBucket - expectedActive) > 1) return;
      try {
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        scrubPreview.drawnBucket = bucket;
        setScrubPreviewLoading(!isExact || scrubPreview.activeBucket !== bucket);
      } catch {}
    };
    img.src = dataUrl;
    return true;
  }

  function destroyScrubPreview() {
    clearTimeout(scrubPreview.prewarmTimer);
    scrubPreview.prewarmTimer = null;
    clearTimeout(scrubPreview.seekWatchdog);
    scrubPreview.seekWatchdog = null;
    scrubPreview.sourceUrl = '';
    scrubPreview.isHls = false;
    scrubPreview.ready = false;
    scrubPreview.manifestReady = false;
    scrubPreview.hlsStarted = false;
    scrubPreview.isSeeking = false;
    scrubPreview.bucketSec = 8;
    scrubPreview.activeBucket = -1;
    scrubPreview.activeSec = -1;
    scrubPreview.drawnBucket = -1;
    scrubPreview.seekingBucket = -1;
    scrubPreview.seekingTargetSec = -1;
    scrubPreview.queuedSec = null;
    scrubPreview.queuedBucket = -1;
    scrubPreview.cache.clear();
    if (scrubPreview.hls) {
      try { scrubPreview.hls.destroy(); } catch {}
      scrubPreview.hls = null;
    }
    if (scrubPreview.videoEl) {
      try {
        scrubPreview.videoEl.pause();
        scrubPreview.videoEl.removeAttribute('src');
        scrubPreview.videoEl.load();
        scrubPreview.videoEl.remove();
      } catch {}
      scrubPreview.videoEl = null;
    }
    clearScrubPreviewCanvas(false);
  }

  function flushQueuedScrubSeek(pv) {
    if (!pv || pv !== scrubPreview.videoEl) return;
    if (scrubPreview.queuedSec === null || scrubPreview.isSeeking) return;
    const nextSec = scrubPreview.queuedSec;
    const nextBucket = scrubPreview.queuedBucket;
    scrubPreview.queuedSec = null;
    scrubPreview.queuedBucket = -1;
    if (scrubPreview.cache.has(nextBucket)) {
      if (scrubPreview.activeBucket === nextBucket) drawCachedBucketToCanvas(nextBucket, true);
      return;
    }
    performScrubPreviewSeek(pv, nextSec, nextBucket);
  }

  function captureScrubPreviewFrame(pv) {
    if (!pv || pv !== scrubPreview.videoEl) return;
    if (pv.readyState < 2 || !pv.videoWidth || !pv.videoHeight) return;
    const actualSec = Number(pv.currentTime);
    if (!Number.isFinite(actualSec)) return;

    const bucketSec = scrubPreview.bucketSec || 8;
    const targetSec = scrubPreview.seekingTargetSec;
    const tolerance = Math.max(bucketSec + 6, 15);
    // Ignora seeked inicial (t=0) ou de outra busca que não chegou perto do alvo
    if (targetSec >= 0 && Math.abs(actualSec - targetSec) > tolerance) {
      return;
    }

    clearTimeout(scrubPreview.seekWatchdog);
    scrubPreview.seekWatchdog = null;
    scrubPreview.isSeeking = false;

    const bucket = targetSec >= 0 && Math.abs(actualSec - targetSec) <= bucketSec
      ? scrubPreview.seekingBucket
      : Math.floor(actualSec / bucketSec);

    if (!scrubPreview.offscreen) {
      const oc = document.createElement('canvas');
      oc.width = 160;
      oc.height = 90;
      scrubPreview.offscreen = oc;
    }

    const drawn = drawVideoToPreviewCanvas(scrubPreview.offscreen, pv);
    if (drawn && bucket >= 0) {
      try {
        if (scrubPreview.cache.size >= 80) {
          const firstKey = scrubPreview.cache.keys().next().value;
          scrubPreview.cache.delete(firstKey);
        }
        scrubPreview.cache.set(bucket, scrubPreview.offscreen.toDataURL('image/jpeg', 0.65));
      } catch {}

      const exactMatch = bucket === scrubPreview.activeBucket;
      const nearMatch = Math.abs(bucket - scrubPreview.activeBucket) <= 1
        || (scrubPreview.activeSec >= 0 && Math.abs(actualSec - scrubPreview.activeSec) <= bucketSec * 1.5);
      if (exactMatch || nearMatch) {
        const canvas = $('cpbPreviewCanvas');
        if (canvas) {
          try {
            canvas.getContext('2d')?.drawImage(scrubPreview.offscreen, 0, 0, canvas.width, canvas.height);
            scrubPreview.drawnBucket = bucket;
            setScrubPreviewLoading(!exactMatch && scrubPreview.queuedSec !== null);
          } catch {}
        }
      }
    }

    flushQueuedScrubSeek(pv);
  }

  function performScrubPreviewSeek(pv, sec, bucket) {
    if (!pv || pv !== scrubPreview.videoEl) return;
    const dur = pv.duration && Number.isFinite(pv.duration) ? pv.duration : 0;
    const clampedSec = dur > 0 ? Math.max(0, Math.min(dur - 0.5, sec)) : Math.max(0, sec);

    if (scrubPreview.hls && !scrubPreview.hlsStarted) {
      if (!scrubPreview.manifestReady) {
        scrubPreview.queuedSec = clampedSec;
        scrubPreview.queuedBucket = bucket;
        return;
      }
      scrubPreview.hlsStarted = true;
      scrubPreview.isSeeking = true;
      scrubPreview.seekingBucket = bucket;
      scrubPreview.seekingTargetSec = clampedSec;
      clearTimeout(scrubPreview.seekWatchdog);
      scrubPreview.seekWatchdog = setTimeout(() => {
        if (pv !== scrubPreview.videoEl) return;
        scrubPreview.isSeeking = false;
        flushQueuedScrubSeek(pv);
      }, 2200);
      try { scrubPreview.hls.startLoad(clampedSec); } catch {}
      return;
    }

    if (pv.readyState < 1) {
      scrubPreview.queuedSec = clampedSec;
      scrubPreview.queuedBucket = bucket;
      return;
    }

    scrubPreview.seekingBucket = bucket;
    scrubPreview.seekingTargetSec = clampedSec;

    if (pv.readyState >= 2 && Math.abs(pv.currentTime - clampedSec) < 0.35) {
      captureScrubPreviewFrame(pv);
      return;
    }

    scrubPreview.isSeeking = true;
    clearTimeout(scrubPreview.seekWatchdog);
    scrubPreview.seekWatchdog = setTimeout(() => {
      if (pv !== scrubPreview.videoEl) return;
      scrubPreview.isSeeking = false;
      flushQueuedScrubSeek(pv);
    }, 1800);
    try { pv.currentTime = clampedSec; } catch {
      scrubPreview.isSeeking = false;
    }
  }

  function ensureScrubPreviewLoaded(sourceUrl, isHls) {
    if (!sourceUrl) return null;
    if (scrubPreview.videoEl && scrubPreview.sourceUrl === sourceUrl) return scrubPreview.videoEl;
    const prevActiveSec = scrubPreview.activeSec;
    const prevActiveBucket = scrubPreview.activeBucket;
    const prevBucketSec = scrubPreview.bucketSec;
    destroyScrubPreview();
    scrubPreview.sourceUrl = sourceUrl;
    scrubPreview.isHls = Boolean(isHls);
    scrubPreview.bucketSec = prevBucketSec || 8;
    scrubPreview.activeSec = prevActiveSec;
    scrubPreview.activeBucket = prevActiveBucket;

    const pv = document.createElement('video');
    pv.muted = true;
    pv.playsInline = true;
    pv.preload = 'metadata';
    if (isSameOriginOrLocalUrl(sourceUrl)) pv.crossOrigin = 'anonymous';
    pv.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:160px;height:90px;opacity:0;pointer-events:none;';
    document.body.appendChild(pv);
    scrubPreview.videoEl = pv;

    pv.addEventListener('loadedmetadata', () => {
      if (pv !== scrubPreview.videoEl) return;
      scrubPreview.ready = true;
      if (scrubPreview.seekingTargetSec >= 0) {
        const dur = pv.duration && Number.isFinite(pv.duration) ? pv.duration : 0;
        const clamped = dur > 0 ? Math.max(0, Math.min(dur - 0.5, scrubPreview.seekingTargetSec)) : scrubPreview.seekingTargetSec;
        if (Math.abs(pv.currentTime - clamped) >= 0.5) {
          try { pv.currentTime = clamped; } catch {}
        }
      } else {
        flushQueuedScrubSeek(pv);
      }
    });
    pv.addEventListener('seeked', () => {
      if (pv !== scrubPreview.videoEl) return;
      if (pv.readyState >= 2) {
        captureScrubPreviewFrame(pv);
      } else {
        pv.addEventListener('loadeddata', () => captureScrubPreviewFrame(pv), { once: true });
      }
    });
    pv.addEventListener('loadeddata', () => {
      if (pv !== scrubPreview.videoEl) return;
      if (scrubPreview.seekingTargetSec >= 0) captureScrubPreviewFrame(pv);
    });

    if (isHls && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        enableWorker: false,
        autoStartLoad: false,
        maxBufferLength: 2,
        maxMaxBufferLength: 4,
        backBufferLength: 0,
        startLevel: 0,
        capLevelToPlayerSize: true,
      });
      scrubPreview.hls = hls;
      hls.loadSource(sourceUrl);
      hls.attachMedia(pv);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (scrubPreview.hls !== hls) return;
        scrubPreview.manifestReady = true;
        try {
          const vIdx = (hls.levels || []).findIndex((l) => (l.width || 0) > 0);
          hls.currentLevel = vIdx >= 0 ? vIdx : 0;
        } catch {}
        flushQueuedScrubSeek(pv);
      });
      hls.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (!data?.fatal || scrubPreview.hls !== hls) return;
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          try { hls.recoverMediaError(); } catch { destroyScrubPreview(); }
        } else {
          destroyScrubPreview();
        }
      });
    } else {
      pv.src = sourceUrl;
    }
    return pv;
  }

  function scheduleScrubPreviewPrewarm(sourceUrl, isHls, dur = 0) {
    clearTimeout(scrubPreview.prewarmTimer);
    scrubPreview.prewarmTimer = null;
    if (!sourceUrl) return;
    scrubPreview.prewarmTimer = setTimeout(() => {
      scrubPreview.prewarmTimer = null;
      if (!state.player.open) return;
      if (scrubPreview.videoEl && scrubPreview.sourceUrl === sourceUrl) return;
      if (dur > 0) scrubPreview.bucketSec = getScrubBucketSec(dur);
      ensureScrubPreviewLoaded(sourceUrl, isHls);
    }, 1000);
  }

  function requestScrubPreviewFrame(sec, sourceUrl, isHls, mainVideo = null) {
    const canvas = $('cpbPreviewCanvas');
    if (!canvas || !sourceUrl || !Number.isFinite(sec)) return;
    if (scrubPreview.sourceUrl && scrubPreview.sourceUrl !== sourceUrl) {
      destroyScrubPreview();
    }
    const dur = mainVideo?.duration && Number.isFinite(mainVideo.duration) ? mainVideo.duration : 0;
    const bucketSec = getScrubBucketSec(dur);
    scrubPreview.bucketSec = bucketSec;

    const clampedSec = Math.max(0, sec);
    const bucket = Math.floor(clampedSec / bucketSec);
    const targetSec = dur > 0 ? Math.min(dur - 0.5, bucket * bucketSec + bucketSec * 0.5) : clampedSec;
    scrubPreview.activeBucket = bucket;
    scrubPreview.activeSec = clampedSec;

    // 1. Frame instantâneo (0ms) se o ponto estiver no cache
    if (scrubPreview.cache.has(bucket)) {
      drawCachedBucketToCanvas(bucket, true);
      return;
    }

    // 2. Frame instantâneo (0ms) direto do <video> principal se o cursor estiver perto da posição atual
    if (mainVideo && mainVideo.readyState >= 2 && mainVideo.videoWidth > 0 && Math.abs(clampedSec - (mainVideo.currentTime || 0)) <= Math.max(3, bucketSec * 0.6)) {
      if (drawVideoToPreviewCanvas(canvas, mainVideo)) {
        scrubPreview.drawnBucket = bucket;
        setScrubPreviewLoading(false);
        try { scrubPreview.cache.set(bucket, canvas.toDataURL('image/jpeg', 0.65)); } catch {}
        return;
      }
    }

    // 3. Enquanto carrega: mostra vizinho imediato (±1 bucket) se existir no cache, ou limpa se pulou para longe
    if (scrubPreview.cache.has(bucket - 1)) {
      drawCachedBucketToCanvas(bucket - 1, false);
    } else if (scrubPreview.cache.has(bucket + 1)) {
      drawCachedBucketToCanvas(bucket + 1, false);
    } else if (Math.abs(scrubPreview.drawnBucket - bucket) > 1) {
      clearScrubPreviewCanvas(true);
    } else {
      setScrubPreviewLoading(true);
    }

    // 4. Leading-edge: se não há busca em andamento, inicia IMEDIATAMENTE; senão enfileira apenas o último ponto
    const pv = ensureScrubPreviewLoaded(sourceUrl, isHls);
    if (!pv) return;
    if (scrubPreview.isSeeking) {
      scrubPreview.queuedSec = targetSec;
      scrubPreview.queuedBucket = bucket;
    } else {
      performScrubPreviewSeek(pv, targetSec, bucket);
    }
  }

  function stopHarvestSession({ clearSlot = true } = {}) {
    state.player.harvestActive = false;
    cancelKuhiPrefetch({ clearHover: true });
    if (state.player.harvestTimer) {
      clearTimeout(state.player.harvestTimer);
      state.player.harvestTimer = null;
    }
    if (state.player.harvestTickTimer) {
      clearInterval(state.player.harvestTickTimer);
      state.player.harvestTickTimer = null;
    }
    (state.player.harvestAutoPlayTimers || []).forEach((t) => clearTimeout(t));
    state.player.harvestAutoPlayTimers = [];
    if (typeof state.player.harvestUnsub === 'function') {
      try { state.player.harvestUnsub(); } catch {}
      state.player.harvestUnsub = null;
    }
    if (clearSlot && hasAndroidHarvester()) {
      try { window.PlasmaAndroidApp.stopHarvest(); } catch {}
    }
    if (clearSlot) {
      // Remove TODOS os webviews da corrida paralela (antes só removia o último e os outros tocavam áudio fantasma!)
      try {
        const slot = $('playerHarvesterSlot');
        if (slot) {
          slot.querySelectorAll('webview').forEach((w) => {
            try { w.setAttribute('src', 'about:blank'); w.remove(); } catch {}
          });
        }
      } catch {}
      if (state.player.harvestWebviewEl) {
        try {
          state.player.harvestWebviewEl.setAttribute('src', 'about:blank');
          state.player.harvestWebviewEl.remove();
        } catch {}
        state.player.harvestWebviewEl = null;
      }
    }
  }

  function buildRelayUrl(streamUrl, referer = '') {
    const params = new URLSearchParams({ u: streamUrl });
    if (referer) params.set('r', referer);
    // No APK Android usamos o mini-relay local em 127.0.0.1 dentro do MainActivity.java
    if (hasAndroidHarvester()) {
      try {
        const base = String(window.PlasmaAndroidApp.getRelayBaseUrl() || '').replace(/\/$/, '');
        if (base) return `${base}/relay?${params.toString()}`;
      } catch {}
    }
    // No Electron usamos GET /api/relay?u=<url>&r=<referer> no server.js
    return `/api/relay?${params.toString()}`;
  }

  const HARVEST_TIMEOUT_MS = 18000;
  const HARVEST_PRIORITY = ['vidfast', 'vidlink', 'vidsrc', 'vidsrcsu', 'vidrock', 'vidnest', 'mapple', 'multiembed'];

  function isSameOriginOrLocalUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s || s.startsWith('/') || s.startsWith('blob:') || s.startsWith('data:')) return true;
    try {
      const u = new URL(s, location.href);
      return u.origin === location.origin || u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    } catch {
      return false;
    }
  }

  const AUDIO_LANG_ALIASES = {
    'pt-br': ['pt-br', 'pt_br', 'ptbr', 'ptb', 'pob', 'br', 'brazil', 'brasil', 'portugues', 'portuguese', 'dub', 'dublado', 'pt'],
    pt: ['pt', 'pt-br', 'pt_br', 'ptbr', 'ptb', 'por', 'br', 'portugues', 'portuguese', 'brazil', 'brasil'],
    ja: ['ja', 'jpn', 'jp', 'japanese', 'japones', 'japonês', 'orig'],
    en: ['en', 'en-us', 'en_us', 'enus', 'en-gb', 'en_gb', 'engb', 'eng', 'english', 'ingles', 'inglês', 'american', 'british'],
    ko: ['ko', 'kor', 'korean', 'coreano'],
    de: ['de', 'ger', 'deu', 'german', 'alemao'],
    'es-419': ['es-419', 'es-la', 'latino', 'latam', 'spanish', 'es'],
    'es-es': ['es-es', 'castellano', 'spain', 'spanish', 'es'],
    fr: ['fr', 'fre', 'fra', 'french', 'frances'],
    it: ['it', 'ita', 'italian', 'italiano'],
    hi: ['hi', 'hin', 'hindi'],
    ta: ['ta', 'tam', 'tamil'],
    te: ['te', 'tel', 'telugu'],
  };

  function getAudioPrefKeys(item) {
    if (!item || !item.tmdbId) return [];
    const type = item.type === 'tv' ? 'tv' : 'movie';
    const idBase = String(item.tmdbId).split(':')[0].split('-')[0];
    const keys = [`plasma:audioPref:${item.tmdbId}:${type}`];
    if (type === 'tv' && idBase) keys.push(`plasma:audioPref:tv:${idBase}`);
    return keys;
  }

  function saveTitleAudioPref(item, langCode) {
    const code = String(langCode || '').trim();
    if (!item || !item.tmdbId || !code || code === 'auto') return;
    getAudioPrefKeys(item).forEach((k) => {
      try { localStorage.setItem(k, code); } catch {}
    });
    console.log(`[Plasma AudioPref] Salvo ${code} para`, getAudioPrefKeys(item));
  }

  // Padrão Netflix/Miruro: o idioma escolhido é da SÉRIE — a troca de episódio
  // escolhe o servidor-alvo ANTES de tocar, em vez de tocar errado e consertar depois.
  function applyAudioPrefToServerSelection() {
    try {
      const it = state.player.item;
      if (!it) return;
      const isAnime = Number(it.anilistId) > 0 || Boolean(it.isAnime) || it.source === 'anilist';
      const code = getTitleAudioPref(it);
      let hosts = null;
      if (code === 'ja') hosts = ['kuhi_sub', 'reanime_sub', 'vidnest_ani_sub', 'megaplay_sub'];
      else if (code === 'en') hosts = ['kuhi_dub', 'reanime_dub', 'vidnest_ani_dub', 'megaplay_dub'];
      else if (isAnime && (!code || code === 'auto')) hosts = ['kuhi_sub', 'reanime_sub', 'vidnest_ani_sub', 'megaplay_sub']; // áudio ORIGINAL
      else return; // pt-BR etc.: a caça existente cobre
      const avail = getServersForItem(it).map((s) => s.id || s);
      const target = hosts.find((id) => avail.includes(id));
      if (target && target !== state.player.serverId) {
        state.player.serverId = target;
        state.player.triedServers = new Set([target]);
        paintPlayerServers(cachedExtraRepos);
        console.log(`[Plasma AudioPref] episódio novo → servidor do idioma ${code}: ${target}`);
      }
    } catch {}
  }

  function getTitleAudioPref(item) {
    for (const k of getAudioPrefKeys(item)) {
      try {
        const v = localStorage.getItem(k);
        if (v && v !== 'auto') return v;
      } catch {}
    }
    return '';
  }

  function findMatchingTrackInList(tracks, langCode) {
    if (!Array.isArray(tracks) || !tracks.length) return -1;
    const lc = String(langCode || '').toLowerCase();
    if (!lc || lc === 'auto') return 0;
    const terms = [...(AUDIO_LANG_ALIASES[lc] || []), lc, lc.slice(0, 2)].filter(Boolean);
    return tracks.findIndex((t) => {
      const hay = `${t.name || ''} ${t.lang || ''} ${t.label || ''}`.toLowerCase();
      return terms.some((term) => {
        if (!term) return false;
        if (term.length <= 3) {
          const escTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return new RegExp(`(?:^|[^a-z0-9])${escTerm}(?:$|[^a-z0-9])`, 'i').test(hay);
        }
        return hay.includes(term);
      });
    });
  }

  // Guarda a seleção de áudio do usuário p/ reaplicar após trocas de nível do hls.js
  // (LEVEL_SWITCHED/currentLevel pode resetar a faixa de áudio para o default do grupo — "volta pro inglês")
  function rememberPreferredAudioTrack(hls, idx) {
    try {
      const t = (hls.audioTracks || [])[idx];
      if (!t) return;
      state.player.activeAudioTrackSel = { id: t.id || '', name: t.name || '', lang: t.lang || '' };
    } catch {}
  }

  function reapplyPreferredAudioTrack(hls) {
    try {
      const sel = state.player.activeAudioTrackSel;
      const tracks = hls?.audioTracks || [];
      if (!sel || tracks.length <= 1) return;
      if (tracks[hls.audioTrack] && (tracks[hls.audioTrack].id === sel.id)) return; // já correta
      let idx = tracks.findIndex((t) => t.id && sel.id && t.id === sel.id);
      if (idx < 0) idx = tracks.findIndex((t) => (t.name || '') === sel.name && (t.lang || '') === sel.lang);
      if (idx < 0) idx = tracks.findIndex((t) => (t.name || '') === sel.name);
      if (idx >= 0 && idx !== hls.audioTrack) {
        hls.audioTrack = idx;
        console.log(`[Plasma Audio] Faixa de áudio reaplicada após troca de nível: ${tracks[idx]?.name || idx}`);
      }
    } catch (e) {
      console.warn('[Plasma Audio] reapply falhou:', e?.message);
    }
  }

  // ---------- Matrix de idiomas/qualidade por servidor (scan via manifesto, sem tocar) ----------
  function parseManifestMeta(text) {
    const audio = [], subs = [], qset = new Set();
    const attr = (line, key) => {
      const m = line.match(new RegExp(`${key}=("[^"]*"|[^,]*)`, 'i'));
      return m ? m[1].replace(/"/g, '').trim() : '';
    };
    for (const line of String(text || '').split('\n')) {
      const L = line.trim();
      if (L.startsWith('#EXT-X-MEDIA')) {
        const type = attr(L, 'TYPE');
        const lang = attr(L, 'LANGUAGE').toLowerCase();
        const name = attr(L, 'NAME') || lang;
        if (!lang && !name) continue;
        if (type === 'AUDIO') audio.push({ lang, name });
        else if (type === 'SUBTITLES') subs.push({ lang, name });
      } else if (L.startsWith('#EXT-X-STREAM-INF')) {
        const res = attr(L, 'RESOLUTION');
        const h = Number(String(res).split('x')[1]);
        if (h > 0) qset.add(h);
      }
    }
    return { audio, subs, qualities: [...qset].sort((a, b) => b - a) };
  }

  function matrixLangsFor(langCode) {
    // servidores cujo matrix diz ter o idioma (aliases aplicados)
    const out = [];
    const mx = state.player.langMatrix || {};
    for (const [srvId, info] of Object.entries(mx)) {
      const hit = (info.audio || []).some((a) => {
        const hay = `${a.name || ''} ${a.lang || ''}`.toLowerCase();
        return (AUDIO_LANG_ALIASES[langCode] || [langCode]).some((term) => term && hay.includes(term));
      });
      if (hit) out.push(srvId);
    }
    return out;
  }

  function langScanActive() { return Boolean(state.player.langScan?.active); }
  function cancelLangScan() {
    if (state.player.langScan) state.player.langScan.cancel = true;
    state.player.langScan = null;
  }

  async function scanServerLanguages(serverId) {
    const item = state.player.item;
    if (!item?.tmdbId || !hasNativeHarvester()) return null;
    const scanDef = EMBED_SERVERS.find((s3) => s3.id === serverId);
    if (scanDef && await isServerUnhealthy(scanDef)) return null; // morto: pula em ~0s (cache)
    const embedUrl = buildEmbedUrl(serverId, item, state.player.season, state.player.episode);
    const slot = $('playerHarvesterSlot');
    if (!slot) return null;
    return new Promise((resolve) => {
      let done = false;
      let unsub = null;
      const finish = (val) => {
        if (done) return;
        done = true;
        try { if (unsub) unsub(); } catch {}
        try { slot.innerHTML = ''; } catch {}
        clearTimeout(t1);
        resolve(val);
      };
      const t1 = setTimeout(() => finish(null), 9000);
      unsub = window.plasmaBridge.onStreamCaptured(async (payload) => {
        if (done) return;
        const entry = payload?.entry;
        if (!entry?.url || !/\.m3u8/i.test(entry.url)) return;
        try {
          const relay = buildRelayUrl(entry.url, embedUrl);
          const txt = await fetch(relay).then((r) => r.text());
          const meta = parseManifestMeta(txt);
          if (!meta.audio.length && !meta.subs.length && !meta.qualities.length) return; // playlist de mídia — ignorar
          finish({
            serverId,
            audio: meta.audio,
            subs: meta.subs,
            qualities: meta.qualities,
            entry: { ...entry, referer: embedUrl },
            embedUrl,
            at: Date.now(),
          });
        } catch { /* tenta próxima captura */ }
      });
      const wv = document.createElement('webview');
      wv.setAttribute('partition', 'persist:plasma-player');
      wv.setAttribute('allowpopups', 'false');
      wv.style.width = '960px';
      wv.style.height = '540px';
      wv.addEventListener('dom-ready', () => { try { wv.setAudioMuted(true); } catch {} });
      wv.addEventListener('did-fail-load', (e) => { if (e.isMainFrame && e.errorCode !== -3) finish(null); });
      wv.addEventListener('did-stop-loading', () => {
        [700, 2400, 5500].forEach((ms) => setTimeout(() => {
          try {
            const wcId = typeof wv.getWebContentsId === 'function' ? wv.getWebContentsId() : 0;
            if (wcId && !done) window.plasmaBridge.triggerAutoPlay(wcId, false).catch(() => {});
          } catch {}
        }, ms));
      });
      slot.appendChild(wv);
      wv.setAttribute('src', embedUrl);
    });
  }

  async function startLanguageSweep() {
    if (!state.player.open || !state.player.item?.tmdbId || !hasNativeHarvester()) return;
    if (langScanActive() || state.player.audioSearch?.active || state.player.harvestActive) return;
    state.player.langMatrix = state.player.langMatrix || {};
    const order = [];
    for (const id of HARVEST_PRIORITY) if (EMBED_SERVERS.some((s) => s.id === id)) order.push(id);
    for (const s2 of EMBED_SERVERS) if (!order.includes(s2.id)) order.push(s2.id);
    const todo = order.filter((id) => !state.player.langMatrix[id] && !(EMBED_SERVERS.find((s3) => s3.id === id) || {}).direct);
    if (!todo.length) return;
    state.player.langScan = { active: true };
    console.log(`[Plasma Matrix] Escaneando idiomas/qualidade em ${todo.length} servidor(es)…`);
    for (const id of todo) {
      if (!state.player.langScan?.active || !state.player.open) break;
      if (state.player.langMatrix[id]) continue;
      const res = await scanServerLanguages(id);
      if (res && state.player.open) {
        state.player.langMatrix[id] = res;
        renderAudioPopover();
        console.log(`[Plasma Matrix] ${id}: áudio=[${res.audio.map((a) => a.lang || a.name).join(',')}] subs=${res.subs.length} até ${res.qualities[0] || '?'}p`);
      }
    }
    if (state.player.langScan) state.player.langScan.active = false;
    if (state.player.open) {
      renderAudioPopover();
      const jaSrvs = matrixLangsFor('ja');
      if (jaSrvs.length) toast(`Mapa pronto — japonês verificado em ${jaSrvs.length} servidor(es)`, 'success');
    }
  }

  const ANIME_LANG_SERVERS = {
    ja: ['kuhi_sub', 'vidnest_ani_sub', 'megaplay_sub'],
    en: ['kuhi_dub', 'vidnest_ani_dub', 'megaplay_dub'],
  };

  // O servidor dedicado do idioma já está ativo e o stream é muxado (faixa única)? => idioma já satisfeito
  function dedicatedAnimeLangServerMatches(code) {
    const hosts = ANIME_LANG_SERVERS[code];
    if (!hosts || !hosts.includes(state.player.serverId)) return false;
    const hls = state.player.hlsInstance;
    return !hls || (hls.audioTracks || []).length <= 1;
  }

  function findMatchingHlsAudioTrack(hls, langCode) {
    return hls ? findMatchingTrackInList(hls.audioTracks, langCode) : -1;
  }

  function findMatchingHlsSubtitleTrack(hls, langCode) {
    return hls ? findMatchingTrackInList(hls.subtitleTracks, langCode) : -1;
  }

  function clearAudioSearchTimers(as = state.player.audioSearch) {
    if (!as) return;
    if (as.deadlineTimer) {
      clearTimeout(as.deadlineTimer);
      as.deadlineTimer = null;
    }
    if (as.watchdogTimer) {
      clearTimeout(as.watchdogTimer);
      as.watchdogTimer = null;
    }
    if (Array.isArray(as.embedProbeTimers)) {
      as.embedProbeTimers.forEach((id) => clearTimeout(id));
      as.embedProbeTimers = [];
    }
  }

  function setAudioSearchTimers({ deadlineMs = 0, watchdogMs = 0, serverId = '' } = {}) {
    const as = state.player.audioSearch;
    if (!as || !as.active) return;
    if (deadlineMs > 0) {
      if (as.deadlineTimer) clearTimeout(as.deadlineTimer);
      as.deadlineTimer = setTimeout(() => {
        if (!state.player.audioSearch?.active || (serverId && state.player.serverId !== serverId)) return;
        as.deadlineTimer = null;
        console.log(`[Plasma AudioSearch] Deadline (${deadlineMs}ms) atingido em ${serverId || state.player.serverId}`);
        advanceAudioLanguageSearch('timeout neste servidor');
      }, deadlineMs);
    }
    if (watchdogMs > 0) {
      if (as.watchdogTimer) clearTimeout(as.watchdogTimer);
      as.watchdogTimer = setTimeout(() => {
        if (!state.player.audioSearch?.active || (serverId && state.player.serverId !== serverId)) return;
        as.watchdogTimer = null;
        console.log(`[Plasma AudioSearch] Watchdog (${watchdogMs}ms) acionado em ${serverId || state.player.serverId}`);
        advanceAudioLanguageSearch('timeout');
      }, watchdogMs);
    }
  }

  function checkAudioSearchFor(hls, reason = 'manifest') {
    const as = state.player.audioSearch;
    if (!as || !as.active || !hls || state.player.hlsInstance !== hls) return false;

    const aIdxRaw = findMatchingHlsAudioTrack(hls, as.langCode);
    const srvId = state.player.serverId;
    const isSubAnimeHost = (srvId === 'megaplay_sub' || srvId === 'vidnest_ani_sub' || srvId === 'kuhi_sub') && as.langCode === 'ja';
    const isDubAnimeHost = (srvId === 'megaplay_dub' || srvId === 'vidnest_ani_dub' || srvId === 'kuhi_dub') && as.langCode === 'en';
    const untaggedSingle = (hls.audioTracks || []).length <= 1;
    const aIdx = aIdxRaw >= 0 ? aIdxRaw : ((isSubAnimeHost || isDubAnimeHost) && untaggedSingle ? 0 : -1);
    const sIdx = as.wantSubtitle ? findMatchingHlsSubtitleTrack(hls, as.langCode) : -1;
    // Matrix: registra o que ESTE servidor tem (grátis — info já carregada)
    try {
      state.player.langMatrix = state.player.langMatrix || {};
      const prev = state.player.langMatrix[srvId];
      if (!prev || Date.now() - (prev.at || 0) > 30 * 60 * 1000) {
        const lvls = (hls.levels || []).map((l) => Number(String(l.height || 0))).filter(Boolean);
        state.player.langMatrix[srvId] = {
          audio: (hls.audioTracks || []).map((t) => ({ lang: String(t.lang || '').toLowerCase(), name: t.name || '' })),
          subs: (hls.subtitleTracks || []).map((t) => ({ lang: String(t.lang || '').toLowerCase(), name: t.name || '' })),
          qualities: [...new Set(lvls)].sort((a, b) => b - a),
          entry: state.player.harvestLastEntry ? { ...state.player.harvestLastEntry } : null,
          embedUrl: state.player.currentUrl ? buildEmbedUrl(srvId, state.player.item, state.player.season, state.player.episode) : '',
          at: Date.now(),
        };
        renderAudioPopover();
      }
    } catch {}
    console.log(
      `[Plasma AudioSearch] checkAudioSearchFor (${reason}) srv=${srvId} audioTracks=${JSON.stringify((hls.audioTracks || []).map((t) => ({ name: t.name || '', lang: t.lang || '' })))} subTracks=${(hls.subtitleTracks || []).length} aIdx=${aIdx} sIdx=${sIdx}`
    );

    if (aIdx >= 0 && (!as.wantSubtitle || sIdx >= 0)) {
      const matched = (hls.audioTracks || [])[aIdx];
      const srvName = EMBED_SERVERS.find((s) => s.id === srvId)?.label || srvId;
      clearAudioSearchTimers(as);
      if ((hls.audioTracks || []).length > aIdx) hls.audioTrack = aIdx;
      rememberPreferredAudioTrack(hls, aIdx);
      state.player.activeAudioKey = `native:hls:${aIdx}`;
      state.player.activeAudioLabel = matched?.name || (isSubAnimeHost ? 'Japonês (Original SUB)' : isDubAnimeHost ? 'English (DUB)' : as.langLabel);
      if (as.wantSubtitle && sIdx >= 0) {
        hls.subtitleTrack = sIdx;
        state.player.activeSubKey = `native:hls:${sIdx}`;
        state.player.activeSubLabel = hls.subtitleTracks[sIdx]?.name || as.langLabel;
      }
      saveTitleAudioPref(state.player.item, as.langCode);
      state.player.audioSearch = null;
      renderAudioPopover();
      renderCaptionsPopover();
      state.player.nativeVideoEl?.play().catch(() => {});
      toast(`Áudio em ${as.langLabel} encontrado em ${srvName}!`, 'success');
      return true;
    }

    if (!as.deadlineTimer) {
      setAudioSearchTimers({ deadlineMs: 8000, serverId: state.player.serverId });
    }
    return false;
  }

  function cancelAudioLanguageSearch() {
    cancelLangScan();
    if (state.player.audioSearch) {
      clearAudioSearchTimers(state.player.audioSearch);
      console.log('[Plasma AudioSearch] Busca cancelada e timers limpos.');
    }
    state.player.audioSearch = null;
  }

  function startAudioLanguageSearch(lang, { wantSubtitle = false, silentIfMissing = false } = {}) {
    if (!state.player.open || !state.player.item?.tmdbId || !lang || lang.code === 'auto') return false;
    cancelAudioLanguageSearch();
    const curId = state.player.serverId;
    const curEntry = state.player.harvestLastEntry ? { ...state.player.harvestLastEntry } : null;
    const curEmbed = buildEmbedUrl(curId, state.player.item, state.player.season, state.player.episode);
    state.player.audioSearch = {
      active: true,
      langCode: lang.code,
      langLabel: lang.label,
      wantSubtitle: Boolean(wantSubtitle),
      silentIfMissing: Boolean(silentIfMissing),
      firstServerId: curId,
      firstStreamEntry: state.player.kind === 'native' && curEntry ? curEntry : null,
      firstEmbedUrl: curEmbed,
      tried: new Set([curId]),
      deadlineTimer: null,
      watchdogTimer: null,
      embedProbeTimers: [],
    };
    // Caça imediata: cada salto já registra o que o servidor tem (matriz cresce sozinha)
    return advanceAudioLanguageSearch('sem esse idioma');
  }

  function advanceAudioLanguageSearch(reason = '') {
    const as = state.player.audioSearch;
    if (!as || !as.active || !state.player.open || !state.player.item?.tmdbId) return false;

    clearAudioSearchTimers(as);

    const available = getServersForItem(state.player.item);
    const matrixFirst = matrixLangsFor(as.langCode).filter((id) => !as.tried.has(id) && id !== state.player.serverId && available.some((s) => s.id === id));
    const ordered = matrixFirst.slice();
    if (Number(state.player.item?.anilistId) > 0) {
      const aniFirst = as.langCode === 'ja' ? ['kuhi_sub', 'vidnest_ani_sub', 'megaplay_sub'] : as.langCode === 'en' ? ['kuhi_dub', 'vidnest_ani_dub', 'megaplay_dub'] : [];
      for (const id of aniFirst) {
        if (available.some((s) => s.id === id)) ordered.push(id);
      }
    }
    for (const id of HARVEST_PRIORITY) {
      if (!ordered.includes(id) && available.some((s) => s.id === id)) ordered.push(id);
    }
    for (const s of available) {
      if (!ordered.includes(s.id)) ordered.push(s.id);
    }
    const nextId = ordered.find((id) => !as.tried.has(id));

    if (!nextId) {
      // Nenhum servidor possui o idioma desejado -> volta para o primeiro funcional e avisa!
      const backId = as.firstServerId;
      const backLabel = EMBED_SERVERS.find((s) => s.id === backId)?.label || backId;
      const backEntry = as.firstStreamEntry;
      const backEmbed = as.firstEmbedUrl;
      const langLabel = as.langLabel;
      const silent = Boolean(as.silentIfMissing);
      console.log(`[Plasma AudioSearch] Nenhum servidor possui ${langLabel}. Restaurando ${backLabel} (${backEntry?.url ? 'm3u8' : 'embed'}).`);
      state.player.audioSearch = null;
      state.player.serverId = backId;
      paintPlayerServers(cachedExtraRepos);
      if (backEntry && backEntry.url && hasNativeHarvester()) {
        playHarvestedM3u8(backEntry, backEmbed, { isAudioRestore: true });
      } else {
        navigatePlayerToEmbed(backEmbed);
      }
      if (!silent) {
        const hint = state.player.harvestMode
          ? ` Se o servidor tiver troca interna de áudio, desative "Próprio".`
          : '';
        toast(`Áudio em ${langLabel} não identificado nos servidores. Voltando para ${backLabel}.${hint}`);
      }
      return false;
    }

    as.tried.add(nextId);
    const nextLabel = EMBED_SERVERS.find((s) => s.id === nextId)?.label || nextId;
    const total = ordered.length;
    const step = as.tried.size;
    state.player.serverId = nextId;
    paintPlayerServers(cachedExtraRepos);
    toast(`Buscando áudio em ${as.langLabel} em ${nextLabel} (${step}/${total})...`);
    const nextUrl = buildEmbedUrl(nextId, state.player.item, state.player.season, state.player.episode);

    // Watchdog único por servidor (12s): evita busca travada antes do MANIFEST_PARSED ou em embed lento
    setAudioSearchTimers({ watchdogMs: 12000, serverId: nextId });

    if (state.player.harvestMode && hasNativeHarvester()) {
      state.player.harvestTried = new Set(as.tried);
      startHarvestPlayback(nextUrl, {
        resetTried: false,
        statusNote: `Procurando áudio em ${as.langLabel} (${reason || 'não encontrado no anterior'})...`,
      });
    } else {
      navigatePlayerToEmbed(nextUrl);
      const probeDelays = [1200, 2800, 4500];
      as.embedProbeTimers = probeDelays.map((delayMs, idx) =>
        setTimeout(async () => {
          if (!state.player.audioSearch?.active || state.player.serverId !== nextId) return;
          const wcId = getActiveWebviewId();
          console.log(`[Plasma AudioSearch] Embed probe ${idx + 1}/${probeDelays.length} (${delayMs}ms) em ${nextLabel}`);
          if (isElectron && wcId) {
            const res = await window.plasmaBridge.setPlayerAudioTrack(wcId, { language: as.langCode, label: as.langLabel }).catch(() => null);
            if (!state.player.audioSearch?.active || state.player.serverId !== nextId) return;
            if (res?.switched) {
              const foundLabel = as.langLabel;
              const langCode = as.langCode;
              clearAudioSearchTimers(as);
              state.player.audioSearch = null;
              state.player.activeAudioLabel = res.matchedLabel || foundLabel;
              saveTitleAudioPref(state.player.item, langCode);
              renderAudioPopover();
              toast(`Áudio em ${foundLabel} encontrado em ${nextLabel}!`, 'success');
              return;
            }
          }
          if (idx === probeDelays.length - 1 && state.player.audioSearch?.active && state.player.serverId === nextId) {
            advanceAudioLanguageSearch('sem esse idioma');
          }
        }, delayMs)
      );
    }
    return true;
  }

  function getServersForItem(item) {
    const hasAniList = Boolean(item && Number(item.anilistId) > 0);
    if (hasAniList) {
      return EMBED_SERVERS;
    }
    return EMBED_SERVERS.filter((s) => !s.animeOnly);
  }

  function srvStats() {
    try { return JSON.parse(localStorage.getItem('plasma_srv_stats') || '{}'); } catch { return {}; }
  }
  function srvStatBump(id, ok) {
    if (!id) return;
    try {
      const st = srvStats();
      const e = st[id] || { ok: 0, fail: 0 };
      if (ok) e.ok += 1; else e.fail += 1;
      e.last = Date.now();
      st[id] = e;
      localStorage.setItem('plasma_srv_stats', JSON.stringify(st));
    } catch {}
  }
  function srvScore(id) {
    const e = srvStats()[id];
    if (!e) return 0;
    const total = e.ok + e.fail;
    const recency = e.last ? Math.max(0, 1 - (Date.now() - e.last) / (7 * 86400000)) : 0;
    return (e.ok / total) * 0.7 + recency * 0.3;
  }

  function pickHttpEmbedFallbackId(item = state.player.item) {
    const avail = getServersForItem(item).filter((s) => !s.direct);
    const hasAniList = Number(item?.anilistId) > 0;
    const pref = hasAniList ? ['vidnest_ani_sub', 'megaplay_sub', 'vidsrc', 'vidfast'] : ['vidsrc', 'vidfast', 'vidlink'];
    for (const id of pref) {
      if (avail.some((s) => s.id === id)) return id;
    }
    return avail[0]?.id || 'vidsrc';
  }

  function orderedHarvestServers() {
    const available = getServersForItem(state.player.item);
    const ordered = [];
    const hasAniList = Boolean(state.player.item && Number(state.player.item.anilistId) > 0);
    if (hasAniList) {
      const prefLang = getTitleAudioPref(state.player.item);
      const aniOrder = prefLang === 'en'
        ? ['kuhi_dub', 'vidnest_ani_dub', 'megaplay_dub']
        : ['kuhi_sub', 'vidnest_ani_sub', 'megaplay_sub'];
      for (const id of aniOrder) {
        if (available.some((s) => s.id === id)) ordered.push(id);
      }
    }
    if (state.player.harvestWinnerId && available.some((s) => s.id === state.player.harvestWinnerId) && !ordered.includes(state.player.harvestWinnerId)) {
      ordered.push(state.player.harvestWinnerId);
    }
    for (const id of HARVEST_PRIORITY) {
      if (!ordered.includes(id) && available.some((s) => s.id === id)) ordered.push(id);
    }
    const rest = available.map((s) => s.id).filter((id) => !ordered.includes(id));
    rest.sort((x, y) => srvScore(y) - srvScore(x));
    ordered.push(...rest);
    return ordered;
  }

  function pickNextHarvestServerId() {
    return orderedHarvestServers().find((id) => !state.player.harvestTried.has(id)) || '';
  }

  function tryNextHarvestServer(reason = '') {
    if (state.player.audioSearch?.active) {
      return advanceAudioLanguageSearch(reason);
    }
    if (!state.player.open || !state.player.harvestMode || !state.player.item?.tmdbId) return false;
    state.player.harvestTried.add(state.player.serverId);

    // Clássicos (<= 1985): se o 1º lote de embeds falhou e já temos correspondência verificada no Internet Archive,
    // reproduz imediatamente o MP4 direto sem esperar mais ~36s de timeouts em servidores sem o título.
    const it = state.player.item;
    const yr = Number(String(it?.year || '').slice(0, 4));
    if (
      it?.type === 'movie' &&
      yr > 0 &&
      yr <= 1985 &&
      !state.player.archiveFallbackTried &&
      state.player.archiveMatchData?.best?.videos?.length
    ) {
      playTmdbItemFromArchive(state.player.archiveMatchData.best, state.player.archiveMatchData.candidates || [], {
        auto: true,
      });
      return true;
    }

    const nextId = pickNextHarvestServerId();
    if (!nextId) {
      stopHarvestSession({ clearSlot: true });
      destroyHlsInstance();
      tryArchiveOrShowFallback();
      return false;
    }
    srvStatBump(state.player.serverId, false);
    const prevLabel = EMBED_SERVERS.find((s) => s.id === state.player.serverId)?.label || state.player.serverId;
    const nextLabel = EMBED_SERVERS.find((s) => s.id === nextId)?.label || nextId;
    console.warn(`[Plasma Harvest] ${prevLabel} ${reason || 'sem .m3u8'} — tentando ${nextLabel}...`);
    state.player.serverId = nextId;
    paintPlayerServers(cachedExtraRepos);
    const nextUrl = buildEmbedUrl(nextId, state.player.item, state.player.season, state.player.episode);
    startHarvestPlayback(nextUrl, { resetTried: false, statusNote: `${prevLabel} ${reason || 'sem stream direto'} — tentando ${nextLabel}...` });
    return true;
  }

  function playHarvestedM3u8(entry, embedUrl, { isAudioRestore = false } = {}) {
    const rawStreamUrl = String(entry?.url || '').trim();
    if (!rawStreamUrl) return false;
    const referer = String(entry?.referer || embedUrl || '').trim();
    const relayUrl = buildRelayUrl(rawStreamUrl, referer);

    console.log('[Plasma Harvest] Tocando .m3u8 capturado:', rawStreamUrl, 'via', relayUrl);

    stopHarvestSession({ clearSlot: true });
    clearPlayerTimers();
    destroyHlsInstance();

    state.player.kind = 'native';
    state.player.webviewEl = null;
    state.player.currentUrl = rawStreamUrl;
    state.player.harvestLastStream = rawStreamUrl;
    state.player.harvestLastEntry = { ...entry, referer };
    $('playerLoadingBar').classList.add('hidden');
    $('btnPlayerAudio')?.classList.remove('hidden');
    $('btnPlayerCaptions')?.classList.remove('hidden');

    const viewport = $('playerViewport');
    viewport.innerHTML = '';

    const video = document.createElement('video');
    video.id = 'plasmaHarvestVideo';
    video.controls = false;
    video.autoplay = true;
    video.playsInline = true;
    video.poster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    video.dataset.streamUrl = rawStreamUrl;
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.background = '#000';
    video.style.cursor = 'pointer';
    viewport.appendChild(video);
    state.player.nativeVideoEl = video;
    const isHlsSource =
      entry?.kind === 'hls' ||
      /\.m3u8(\?|$)/i.test(rawStreamUrl) ||
      /mpegurl/i.test(String(entry?.contentType || ''));
    attachVideoDiagnostics(video, (msg) => handleFatalError(`vídeo não reproduzível (${msg})`), 'vídeo');
    bindCustomPlayerBar(video, relayUrl, Boolean(isHlsSource && window.Hls && window.Hls.isSupported()));

    const restoreEmbedUrl = String(embedUrl || '').trim();
    const handleFatalError = (detail) => {
      harvestCacheClear(harvestCacheKey());
      console.warn('[Plasma Harvest] Erro fatal no hls.js:', detail);
      destroyHlsInstance();
      if (isAudioRestore) {
        const srvLabel = EMBED_SERVERS.find((s) => s.id === state.player.serverId)?.label || state.player.serverId;
        console.warn(`[Plasma AudioSearch] Restore falhou (${detail}); reconectando via embed em ${srvLabel}`);
        toast(`Reconectando ao ${srvLabel}…`);
        navigatePlayerToEmbed(restoreEmbedUrl);
        return;
      }
      if (!tryNextHarvestServer('erro ao reproduzir stream')) {
        toast('Player próprio indisponível para este servidor');
      }
    };

    let durationChecked = false;
    const checkExpectedRuntimeMismatch = () => {
      if (durationChecked || isAudioRestore) return false;
      const it = state.player.item;
      if (!it?.tmdbId || state.player.serverId === 'archive') return false;
      if (!Number.isFinite(video.duration) || video.duration <= 0) return false;
      const dKey = `${it.type === 'tv' ? 'tv' : 'movie'}:${it.tmdbId}`;
      const expectedMin = Number(it.runtime || mediaDetailsCache.get(dKey)?.data?.runtime || 0);
      // Bloqueia imediatamente anúncios/vinhetas curtas (< 2 min) em qualquer filme ou série
      if (video.duration < 120 && (!expectedMin || expectedMin >= 5)) {
        durationChecked = true;
        const gotSec = Math.round(video.duration);
        console.warn(`[Plasma Harvest] Clipe curto / propaganda detectada em ${state.player.serverId}: ${gotSec}s (${rawStreamUrl.slice(0, 120)})`);
        harvestCacheClear(harvestCacheKey());
        toast(`Propaganda / clipe curto detectado (${gotSec}s) — descartando e tentando próximo servidor…`, 'warn');
        tryNextHarvestServer('propaganda / clipe curto detectado');
        return true;
      }
      if (expectedMin < 15) return false;
      durationChecked = true;
      const expectedSec = expectedMin * 60;
      const ratio = video.duration / expectedSec;
      const tooLong = ratio > 2.1 && video.duration > expectedSec + 1200;
      const tooShort = ratio < 0.45 && video.duration < expectedSec - 600;
      if (!tooLong && !tooShort) return false;
      const gotMin = Math.round(video.duration / 60);
      console.warn(`[Plasma Harvest] Duração incompatível em ${state.player.serverId}: ${gotMin}min vs ~${expectedMin}min esperado (possível título errado).`);
      harvestCacheClear(harvestCacheKey());
      toast(`Duração incompatível (${gotMin} min vs ~${expectedMin} min) — possível título errado neste servidor, tentando próximo…`, 'warn');
      tryNextHarvestServer('duração incompatível (possível título errado)');
      return true;
    };
    video.addEventListener('loadedmetadata', () => { checkExpectedRuntimeMismatch(); });
    video.addEventListener('durationchange', () => { checkExpectedRuntimeMismatch(); });

    // Watchdog de inicialização: se o stream travar em readyState < 2 (ex.: relay/CDN bloqueado no celular),
    // limpa o cache e avança automaticamente para o próximo servidor em vez de ficar congelado.
    const startWatchdog = setTimeout(() => {
      if (state.player.open && state.player.nativeVideoEl === video && video.readyState < 2 && !video.ended) {
        console.warn('[Plasma Harvest] Watchdog: vídeo sem frames após 12s — trocando de servidor.');
        handleFatalError('sem resposta de vídeo após 12s');
      }
    }, 12000);
    const clearStartWatchdog = () => clearTimeout(startWatchdog);
    video.addEventListener('loadeddata', clearStartWatchdog, { once: true });
    video.addEventListener('playing', clearStartWatchdog, { once: true });
    video.addEventListener('error', clearStartWatchdog, { once: true });

    if (isHlsSource && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        enableWorker: false,
        lowLatencyMode: false,
        backBufferLength: 60,
        startLevel: 0,
        maxBufferLength: 45,
        maxMaxBufferLength: 120,
        enableWebVTT: true,
        renderTextTracksNatively: true,
      });
      state.player.hlsInstance = hls;
      video._hls = hls;
      hls.loadSource(relayUrl);
      hls.attachMedia(video);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        srvStatBump(state.player.serverId, true);
        harvestCacheSet(harvestCacheKey(), { url: rawStreamUrl, referer });
        scheduleNextEpisodePrefetch();
        state.player.harvestWinnerId = state.player.serverId;
        console.log('[Plasma Harvest] Manifesto HLS carregado com sucesso:', rawStreamUrl);
        syncHlsTracksToState(hls);
        renderCustomQualityMenu(hls, video);

        // FIX 1: verificador reutilizável (imediato + AUDIO_TRACKS_UPDATED + deadline 8s)
        if (state.player.audioSearch?.active && !isAudioRestore) {
          checkAudioSearchFor(hls, 'MANIFEST_PARSED');
          return;
        }

        // FIX 5a: aplica preferência de idioma salva por série/título (no máximo 1 tentativa automática por título)
        if (!isAudioRestore && !state.player.audioSearch?.active && state.player.item?.tmdbId) {
          const titleKey = `${state.player.item.tmdbId}:${state.player.item.type}:${state.player.season}:${state.player.episode}`;
          const savedCode = getTitleAudioPref(state.player.item);
          if (savedCode && savedCode !== 'auto' && state.player.autoAudioTriedForKey !== titleKey) {
            state.player.autoAudioTriedForKey = titleKey;
            const savedLang = AUDIO_LANGUAGES.find((l) => l.code === savedCode) || { code: savedCode, label: savedCode };
            const matchIdx = findMatchingHlsAudioTrack(hls, savedCode);
            if (matchIdx >= 0) {
              hls.audioTrack = matchIdx;
              rememberPreferredAudioTrack(hls, matchIdx);
              state.player.activeAudioKey = `native:hls:${matchIdx}`;
              state.player.activeAudioLabel = hls.audioTracks[matchIdx]?.name || savedLang.label;
              renderAudioPopover();
              console.log(`[Plasma AudioPref] Aplicado direto (${savedCode}) no manifest de ${state.player.item.title}`);
            } else if (dedicatedAnimeLangServerMatches(savedCode)) {
              state.player.activeAudioKey = `preset:${savedCode}`;
              state.player.activeAudioLabel = savedLang.short || savedLang.label;
              renderAudioPopover();
              console.log(`[Plasma AudioPref] ${savedCode}: já no servidor dedicado (áudio muxado) — sem busca.`);
            } else {
              console.log(`[Plasma AudioPref] Preferência (${savedCode}) ausente neste servidor — iniciando busca automática.`);
              toast(`Aplicando seu idioma salvo (${savedLang.label})…`);
              startAudioLanguageSearch(savedLang, { silentIfMissing: true });
              return;
            }
          }
        }

        // RÓTULO VERDADEIRO: o menu diz o que realmente toca (preset ≠ realidade corrige)
        try {
          const auTracks = hls.audioTracks || [];
          const wanted = String(state.player.activeAudioKey || '').startsWith('preset:')
            ? state.player.activeAudioKey.split(':')[1] : '';
          if (wanted && wanted !== 'auto') {
            const realIdx = findMatchingHlsAudioTrack(hls, wanted);
            const wantedShort = AUDIO_LANGUAGES.find((l) => l.code === wanted)?.short || wanted;
            if (auTracks.length > 1 && realIdx >= 0) {
              hls.audioTrack = realIdx;
              state.player.activeAudioKey = `native:hls:${realIdx}`;
              state.player.activeAudioLabel = auTracks[realIdx]?.name || wantedShort;
            } else if (auTracks.length > 1) {
              state.player.activeAudioLabel = `Original (sem ${wantedShort} neste stream)`;
            } else {
              const srv = state.player.serverId;
              const isSub = ['kuhi_sub', 'reanime_sub', 'vidnest_ani_sub', 'megaplay_sub'].includes(srv);
              const isDub = ['kuhi_dub', 'reanime_dub', 'vidnest_ani_dub', 'megaplay_dub'].includes(srv);
              if (isSub && wanted === 'ja') {
                state.player.activeAudioLabel = 'Japonês (Original SUB)';
              } else if (isDub && wanted === 'en') {
                state.player.activeAudioLabel = 'English (DUB)';
              } else if (isDub) {
                state.player.activeAudioLabel = 'English (DUB do servidor)';
              } else if (isSub) {
                state.player.activeAudioLabel = 'Japonês (Original SUB)';
              } else {
                state.player.activeAudioLabel = `Original (sem ${wantedShort} garantido aqui)`;
              }
            }
            renderAudioPopover();
          }
        } catch {}

        attachProgressSaver(video);
        video.play().catch(() => {});
        if (state.player.activeSubVtt) {
          const curEpKey = `${state.player.item?.tmdbId}:${state.player.season || 1}:${state.player.episode || 1}`;
          if (state.player.activeSubEpisodeKey === curEpKey) {
            applyVttToNativeVideo(state.player.activeSubVtt, state.player.activeSubLabel, state.player.activeSubLang);
          } else {
            // episódio mudou: a legenda carregada é de OUTRO episódio — limpa e recarrega no idioma preferido
            state.player.pendingSubLang = String(state.player.activeSubLang || '').toLowerCase() || 'pt';
            state.player.activeSubVtt = '';
            state.player.activeSubKey = 'off';
            state.player.activeSubLabel = 'Off';
          }
        }
        if (!isAudioRestore) {
          toast('Reproduzindo no player próprio (sem anúncios do servidor)', 'success');
          setTimeout(() => { if (state.player.open && !state.player.audioSearch?.active) startLanguageSweep(); }, 2500);
        }
      });
      hls.on(window.Hls.Events.LEVEL_SWITCHED, () => {
        if (state.player.hlsInstance === hls) {
          reapplyPreferredAudioTrack(hls);
          renderCustomQualityMenu(hls, video);
        }
      });
      hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, () => {
        syncHlsTracksToState(hls);
        if (state.player.hlsInstance === hls) reapplyPreferredAudioTrack(hls);
        if (state.player.audioSearch?.active && state.player.hlsInstance === hls) {
          checkAudioSearchFor(hls, 'AUDIO_TRACKS_UPDATED');
        }
      });
      hls.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
        syncHlsTracksToState(hls);
        if (state.player.audioSearch?.active && state.player.audioSearch.wantSubtitle && state.player.hlsInstance === hls) {
          checkAudioSearchFor(hls, 'SUBTITLE_TRACKS_UPDATED');
        }
      });
      let hlsNetRetries = 0;
      let hlsMediaRetries = 0;
      let hasStartedPlaying = false;
      video.addEventListener('playing', () => {
        hasStartedPlaying = true;
        hlsNetRetries = 0;
        hlsMediaRetries = 0;
      });
      hls.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (state.player.hlsInstance !== hls) return;
        if (!data?.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          if (hlsNetRetries < 3) {
            hlsNetRetries += 1;
            console.warn(`[Plasma HLS] NETWORK_ERROR (${data.details}) — tentativa de reconexão ${hlsNetRetries}/3 no mesmo servidor`);
            if (hasStartedPlaying && hlsNetRetries === 1) {
              toast('Oscilação na rede — reconectando ao mesmo servidor…', 'info');
            }
            setTimeout(() => {
              if (state.player.hlsInstance === hls && state.player.open) {
                try { hls.startLoad(); } catch {}
              }
            }, 600 * hlsNetRetries);
            return;
          }
          handleFatalError(data.details || 'network');
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          if (hlsMediaRetries < 2) {
            hlsMediaRetries += 1;
            console.warn(`[Plasma HLS] MEDIA_ERROR (${data.details}) — recoverMediaError ${hlsMediaRetries}/2`);
            try { hls.recoverMediaError(); return; } catch {}
          }
          handleFatalError(data.details || 'media');
        } else {
          handleFatalError(data.details || 'fatal');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      // iOS/Safari: HLS nativo
      video.src = relayUrl;
      video.play().catch(() => {});
    } else {
      // Stream direto (mp4/webdav etc. — ex.: fontes Stremio): playback nativo
      video.src = relayUrl;
      video.addEventListener('loadedmetadata', () => {
        if (!isAudioRestore) console.log('[Plasma Harvest] Stream direto carregado:', rawStreamUrl);
      }, { once: true });
      video.play().catch(() => {});
      if (!isAudioRestore) toast('Reproduzindo stream direto', 'success');
    }

    return true;
  }

  // Seleciona apenas streams realmente reproduzíveis no <video>/hls.js (nunca páginas HTML "embed")
  function isBrokenKuhiStreamUrl(url) {
    return /flixcloud\.cc\/_v[78]\//i.test(String(url || ''));
  }

  function pickPlayableKuhiStream(streams) {
    const list = Array.isArray(streams)
      ? streams.filter((x) => x && x.url && String(x.type || '').toLowerCase() !== 'embed' && !isBrokenKuhiStreamUrl(x.url))
      : [];
    const isHls = (x) => String(x.type || '').toLowerCase() === 'hls' || /\.m3u8(\?|$|#)/i.test(String(x.url));
    const isDirectVideo = (x) => /\.(mp4|webm|m4v)(\?|$|#)/i.test(String(x.url));
    return (
      list.find((x) => x.isActive && isHls(x)) ||
      list.find(isHls) ||
      list.find((x) => x.isActive && isDirectVideo(x)) ||
      list.find(isDirectVideo) ||
      null
    );
  }

  async function playKuhiDirect(srvDef, statusNote = '') {
    const anilistId = Number(state.player.item?.anilistId);
    if (!anilistId) return false;
    const ep = state.player.episode || 1;
    const t = srvDef.kuhiType || 'sub';
    // Cancela qualquer pré-carregamento em andamento para priorizar totalmente o episódio atual
    cancelKuhiPrefetch({ clearHover: true });
    // Overlay de feedback: o provider-race frio pode levar 15-40s — usuário precisa saber que está trabalhando
    const overlayShow = (msg) => {
      try {
        const vp = $('playerViewport');
        if (!vp) return;
        let el = document.getElementById('kuhiLoadOverlay');
        if (!el) {
          vp.insertAdjacentHTML('beforeend', `
            <div id="kuhiLoadOverlay" style="position:absolute; inset:0; z-index:7; background:#0b0b12; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; text-align:center; padding:16px;">
              <div class="harvest-spinner" aria-hidden="true"></div>
              <strong id="kuhiLoadMsg">Consultando servidores de anime (Kuhi)…</strong>
              <p class="muted small" style="margin:0;">A 1a busca pode demorar até 40s (mapeando provedores).<br>As próximas ficam instantâneas.</p>
            </div>`);
          el = document.getElementById('kuhiLoadOverlay');
        }
        const m2 = document.getElementById('kuhiLoadMsg');
        if (m2 && msg) m2.textContent = msg;
      } catch {}
    };
    const overlayHide = () => { try { document.getElementById('kuhiLoadOverlay')?.remove(); } catch {} };
    try {
      overlayShow(`Consultando servidores de anime (Kuhi)…${statusNote ? ` ${statusNote}` : ''}`);
      // 1ª tentativa: tenta primeiro o provedor vencedor rápido (se houver). Só repete em erro transitório de rede/502.
      const grab = async (type, timeoutMs = 45000, forceProvider = '') => {
        const t0 = Date.now();
        const r = await fetch(buildKuhiExtractUrl(anilistId, ep, type, forceProvider), { signal: AbortSignal.timeout(timeoutMs) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        const st = pickPlayableKuhiStream(d.streams);
        if (!st) {
          const hadBrokenFlix = Array.isArray(d.streams) && d.streams.some((x) => x && isBrokenKuhiStreamUrl(x.url));
          const err = new Error(hadBrokenFlix ? 'stream flixcloud encriptado/inválido' : 'sem streams');
          err.noStreams = !hadBrokenFlix;
          err.brokenFlix = hadBrokenFlix;
          throw err;
        }
        rememberKuhiProvider(anilistId, d.provider, Date.now() - t0);
        return { d, st };
      };
      let data, stream;
      try {
        ({ d: data, st: stream } = await grab(t, 45000));
      } catch (e1) {
        if (e1?.brokenFlix) {
          overlayShow('Reanime retornou stream encriptado — tentando Anikoto (Kuhi)…');
          try {
            ({ d: data, st: stream } = await grab(t, 35000, 'anikoto'));
          } catch (e2) {
            overlayHide();
            const raId = t === 'dub' ? 'reanime_dub' : 'reanime_sub';
            const raSrv = EMBED_SERVERS.find((x) => x.id === raId) || { id: raId, reanimeType: t };
            const opened = await playReanimeEmbed(raSrv);
            if (opened) return true;
            throw e2;
          }
        } else {
          if (e1?.noStreams) throw e1;
          overlayShow(`Provedores de anime demoraram — tentando de novo (Kuhi)…`);
          ({ d: data, st: stream } = await grab(t, 30000));
        }
      }
      console.log(`[Plasma Kuhi] ${srvDef.id} ep${ep}: provider=${data.provider} ${stream.url.slice(0, 90)}`);
      // Legendas nativas do Kuhi (.ass/.srt) convertidas p/ VTT via proxy
      if (t === 'sub') {
        try {
          const subs = (stream.subtitles || []).filter((x) => x.url && (x.format === 'ass' || x.format === 'srt'));
          const pick = subs.find((x) => /pt|br(asil)?/i.test(x.language || ''))
            || subs.find((x) => /full/i.test(x.language || ''))
            || subs[0];
          if (pick) {
            const vr = await fetch(`${getApiBase()}/api/kuhi/vtt?url=${encodeURIComponent(pick.url)}`);
            if (vr.ok) {
              const vttText = await vr.text();
              if (/^WEBVTT/.test(vttText.trim())) {
                state.player.activeSubVtt = vttText;
                state.player.activeSubLabel = pick.language || 'Legenda (Kuhi)';
                state.player.activeSubLang = /pt|br/i.test(pick.language || '') ? 'pt' : 'en';
                state.player.activeSubEpisodeKey = `${state.player.item?.tmdbId}:${state.player.season || 1}:${state.player.episode || 1}`;
                state.player.pendingSubLang = state.player.activeSubLang;
                console.log(`[Plasma Kuhi] legenda aplicada: ${state.player.activeSubLabel} (${vttText.length}b)`);
              }
            }
          }
        } catch {}
      }
      overlayHide();
      const pseudoUrl = srvDef.animeUrl(anilistId, ep);
      const played = playHarvestedM3u8({ url: stream.url, referer: stream.referer || 'https://flixcloud.cc/' }, pseudoUrl);
      if (!played) throw new Error('playback falhou');
      state.player.kind = 'native';
      state.player.harvestWinnerId = srvDef.id;
      saveWatchHistory();
      return true;
    } catch (e) {
      console.warn('[Plasma Kuhi] falhou:', e.message || e);
      overlayHide();
      state.player.harvestTried.add(state.player.serverId);
      // Não troca silenciosamente de SUB (japonês) -> DUB (inglês) antes de tentar os outros servidores japoneses dedicados!
      const next = tryNextHarvestServer(`Kuhi (${t}) sem stream`);
      if (next) return true;
      return false;
    }
  }

  async function playReanimeEmbed(srvDef) {
    const anilistId = Number(state.player.item?.anilistId);
    if (!anilistId) {
      toast('ReAnime requer título reconhecido como anime (AniList ID).');
      return false;
    }
    const ep = Math.max(1, Number(state.player.episode || 1));
    const type = srvDef?.reanimeType === 'dub' ? 'dub' : 'sub';
    try {
      stopHarvestSession({ clearSlot: true });
      clearPlayerTimers();
      destroyHlsInstance();
      const r = await fetch(`${getApiBase()}/api/reanime/embed?anilistId=${anilistId}&ep=${ep}&type=${type}`, {
        signal: AbortSignal.timeout(15000),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.url) {
        toast(d?.error || `ReAnime (${type.toUpperCase()}) indisponível para este episódio.`);
        return false;
      }
      state.player.serverId = srvDef?.id || (type === 'dub' ? 'reanime_dub' : 'reanime_sub');
      paintPlayerServers(cachedExtraRepos);
      navigatePlayerToEmbed(d.url);
      saveWatchHistory();
      toast(`Reproduzindo via ReAnime (${d.server || type.toUpperCase()})`, 'success');
      return true;
    } catch (e) {
      toast(`ReAnime falhou: ${e.message || e}`);
      return false;
    }
  }

  // Núcleo de playKuhiDirect sem overlay/retry (usado pelo fallback sub<->dub)
  async function playKuhiDirectCore(srvDef, statusNote) {
    const anilistId = Number(state.player.item?.anilistId);
    if (!anilistId) return false;
    const ep = state.player.episode || 1;
    const t = srvDef.kuhiType || 'sub';
    const t0 = Date.now();
    const r = await fetch(buildKuhiExtractUrl(anilistId, ep, t), { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    const stream = pickPlayableKuhiStream(data.streams);
    if (!stream) throw new Error('sem streams');
    rememberKuhiProvider(anilistId, data.provider, Date.now() - t0);
    const pseudoUrl = srvDef.animeUrl(anilistId, ep);
    const played = playHarvestedM3u8({ url: stream.url, referer: stream.referer || 'https://flixcloud.cc/' }, pseudoUrl);
    if (!played) throw new Error('playback falhou');
    state.player.kind = 'native';
    state.player.harvestWinnerId = srvDef.id;
    saveWatchHistory();
    return true;
  }

  const srvHealthCache = new Map(); // id -> {until, dead}
  async function isServerUnhealthy(srvDef) {
    if (!srvDef?.origin) return false;
    const c = srvHealthCache.get(srvDef.id);
    const now = Date.now();
    if (c && c.until > now) return c.dead;
    let dead = false;
    try {
      const host = String(srvDef.origin).replace(/^https?:\/\//, '').replace(/\/$/, '');
      const r = await fetch(`${getApiBase()}/api/server-health?host=${encodeURIComponent(host)}`, { signal: AbortSignal.timeout(8000) });
      const j = await r.json().catch(() => null);
      // Só DNS-morto, redirect para outro site (domínio vendido/estacionado) ou conexão recusada pula a corrida.
      // Lento/timeout ou tlsWarn (CA recente do Node que o Chromium aceita) = tenta do mesmo jeito.
      dead = Boolean(j?.dnsFail) || Boolean(j?.redirectedAway) || (j && j.ok === false && j.timedOut === false && !j.tlsWarn && !j.status);
    } catch { dead = false; }
    srvHealthCache.set(srvDef.id, { until: now + 10 * 60000, dead });
    return dead;
  }

  async function startHarvestPlayback(embedUrl, { resetTried = true, statusNote = '', singleServer = false } = {}) {
    const kuhiSrv = EMBED_SERVERS.find((s3) => s3.id === state.player.serverId);
    if (kuhiSrv?.direct && Number(state.player.item?.anilistId) > 0) {
      return playKuhiDirect(kuhiSrv, statusNote);
    }
    const cleanUrl = String(embedUrl || '').trim();
    if (!cleanUrl || !hasNativeHarvester()) {
      return navigatePlayerToEmbed(cleanUrl);
    }

    // CACHE: stream colhido há pouco para este título/episódio? toca direto (exceto quando o usuário escolheu manualmente outro servidor)
    if (!singleServer && !state.player.audioSearch?.active) {
      const ckKey = harvestCacheKey();
      const ckHit = harvestCacheGet(ckKey);
      if (ckHit?.url) {
        state.player.harvestTried.add(state.player.serverId);
        console.log('[Plasma Harvest] cache hit:', ckKey);
        return playHarvestedM3u8(ckHit, cleanUrl);
      }
    }

    if (resetTried) {
      state.player.kuhiAltTried = false;
      state.player.harvestTried = new Set();
    }

    const eligibleServers = getServersForItem(state.player.item).filter((s) => !s.direct && !s.reanimeType);
    const totalServers = Math.max(1, eligibleServers.length);
    const maxSec = Math.round(HARVEST_TIMEOUT_MS / 1000);
    const srvLabel = EMBED_SERVERS.find((s) => s.id === state.player.serverId)?.label || state.player.serverId;

    stopHarvestSession({ clearSlot: true });
    clearPlayerTimers();
    destroyHlsInstance();

    state.player.kind = 'harvest';
    $('customPlayerBar')?.classList.add('hidden');
    $('cpbSettingsPopover')?.classList.add('hidden');
    state.player.webviewEl = null;
    state.player.nativeVideoEl = null;
    state.player.currentUrl = cleanUrl;
    state.player.harvestActive = true;
    state.player.harvestLastStream = '';
    $('playerLoadingBar').classList.remove('hidden');

    try {
      if (isElectron && window.plasmaBridge?.clearCapturedStreams) {
        const cleared = await window.plasmaBridge.clearCapturedStreams();
        state.player.harvestCount = Number(cleared?.count || 0);
      } else if (hasAndroidHarvester()) {
        window.PlasmaAndroidApp.clearCapturedStreams();
        state.player.harvestCount = 0;
      }
      renderHarvestChipUI();
    } catch {}

    const attemptNum = Math.min(totalServers, state.player.harvestTried.size + 1);
    const viewport = $('playerViewport');
    viewport.innerHTML = `
      <div class="harvest-overlay">
        <div class="harvest-spinner" aria-hidden="true"></div>
        <strong>Colhendo stream (${attemptNum}/${totalServers} servidores)...</strong>
        <p id="harvestStatusText">${esc(statusNote || `Consultando ${srvLabel} e servidores em paralelo…`)} (<span id="harvestElapsedSec">0</span>s / ${maxSec}s)</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">
          <button type="button" id="btnHarvestNextNow" class="btn btn-glass btn-sm">Próximo servidor →</button>
          <button type="button" id="btnHarvestFallbackNow" class="btn btn-glass btn-sm">Usar player do servidor</button>
        </div>
      </div>`;

    const nextBtn = $('btnHarvestNextNow');
    if (nextBtn) {
      nextBtn.onclick = () => tryNextHarvestServer('pulado');
    }
    const fallbackBtn = $('btnHarvestFallbackNow');
    if (fallbackBtn) {
      fallbackBtn.onclick = () => {
        stopHarvestSession({ clearSlot: true });
        navigatePlayerToEmbed(cleanUrl);
      };
    }

    const startedAt = Date.now();
    state.player.harvestTickTimer = setInterval(() => {
      const el = $('harvestElapsedSec');
      if (el) el.textContent = String(Math.min(maxSec, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);

    const onCaptured = (payload) => {
      if (typeof payload?.count === 'number') {
        state.player.harvestCount = payload.count;
        renderHarvestChipUI();
      }
      if (!state.player.open || !state.player.harvestActive || state.player.currentUrl !== cleanUrl) return;
      const entry = payload?.entry;
      if (entry?.url) {
        // atribuição do vencedor pelo host do referer/m3u8 (melhor esforço)
        const hostOf = (u) => { try { return String(u || '').replace(/^https?:\/\//, '').split('/')[0].toLowerCase(); } catch { return ''; } };
        const eHosts = [hostOf(entry.referer), hostOf(entry.url)];
        const winner = EMBED_SERVERS.find((s4) => eHosts.some((h) => h && (h === hostOf(s4.origin) || h.endsWith('.' + hostOf(s4.origin)))))
          || EMBED_SERVERS.find((s4) => (state.player.harvestRaceBatch || []).includes(s4.id))
          || EMBED_SERVERS.find((s4) => state.player.harvestTried.has(s4.id) && getServersForItem(state.player.item).some((x) => (x.id || x) === s4.id))
          || null;
        if (winner) {
          state.player.serverId = winner.id;
          srvStatBump(winner.id, true);
          paintPlayerServers(cachedExtraRepos);
        }
        playHarvestedM3u8(entry, cleanUrl);
      }
    };

    if (isElectron && window.plasmaBridge?.onStreamCaptured) {
      state.player.harvestUnsub = window.plasmaBridge.onStreamCaptured(onCaptured);
      const slot = $('playerHarvesterSlot');
      if (!slot) {
        stopHarvestSession({ clearSlot: true });
        toast('Player próprio indisponível para este servidor');
        return navigatePlayerToEmbed(cleanUrl);
      }
      // CORRIDA PARALELA (modelo Kuhi): até 3 servidores ao mesmo tempo; o primeiro
      // stream válido vence (a captura é por sessão, o referer identifica o vencedor).
      const it0 = state.player.item;
      const looksAnime = it0 && (it0.isAnime || it0.source === 'anilist' || ['ja', 'ko', 'zh'].includes(String(it0.originalLanguage || '').toLowerCase()));
      if (looksAnime && !Number(it0.anilistId) && !state.player.aniReResolved) {
        state.player.aniReResolved = true;
        try { await resolveTmdbAnimeToAniList(it0); } catch {}
      }
      let ordered = orderedHarvestServers()
        .filter((id) => !state.player.harvestTried.has(id))
        .filter((id) => {
          const d = EMBED_SERVERS.find((s3) => s3.id === id) || {};
          return !d.direct && !d.reanimeType;
        }); // kuhi/reanime não usam harvester de webview

      // Garante que o servidor selecionado atual (ex.: escolhido pelo usuário ou próximo da fila) seja testado PRIMEIRO e nunca pulado!
      const curSrvId = state.player.serverId;
      const curSrvDef = EMBED_SERVERS.find((s3) => s3.id === curSrvId);
      if (curSrvDef && !curSrvDef.direct && !curSrvDef.reanimeType && !state.player.harvestTried.has(curSrvId)) {
        ordered = [curSrvId, ...ordered.filter((id) => id !== curSrvId)];
      }

      let batch;
      if (singleServer || state.player.audioSearch?.active) {
        batch = ordered.slice(0, 1);
      } else {
        // Para animes com servidores dedicados (SUB ou DUB), corre APENAS eles primeiro — evita que vidfast/vidlink (inglês) vençam a corrida!
        const prefLang = getTitleAudioPref(it0);
        const animeDedicatedPool = Number(it0?.anilistId) > 0
          ? (prefLang === 'en' ? ['vidnest_ani_dub', 'megaplay_dub'] : ['vidnest_ani_sub', 'megaplay_sub'])
          : [];
        const untriedDedicated = ordered.filter((id) => animeDedicatedPool.includes(id));
        batch = (untriedDedicated.length ? untriedDedicated : ordered).slice(0, 3);
      }

      if (!batch.length) {
        stopHarvestSession({ clearSlot: true });
        return tryArchiveOrShowFallback();
      }
      batch.forEach((id) => state.player.harvestTried.add(id));
      // preflight de saúde em paralelo (cache 10min) — mortos saem antes de abrir webview
      const defs = batch.map((id) => EMBED_SERVERS.find((s3) => s3.id === id)).filter(Boolean);
      const health = await Promise.all(defs.map((d) => isServerUnhealthy(d)));
      const alive = defs.filter((d, ix) => !health[ix]);
      state.player.harvestRaceBatch = alive.map((d) => d.id);
      if (!alive.length) {
        return tryNextHarvestServer('fora do ar');
      }

      // Libera todos os domínios do lote paralelo na trava anti-redirect (mantendo bloqueio de anúncios/popups!)
      try {
        const snap = await window.plasmaBridge.allowNavigation(
          buildEmbedUrl(alive[0].id, state.player.item, state.player.season, state.player.episode),
          true,
          alive.map((d) => d.origin)
        );
        state.adblock = { ...state.adblock, ...snap };
        renderAdblockUI();
      } catch {}

      const batchLabel = alive.map((d) => d.label.replace(' Anime', '').replace(' (Original SUB)', '·SUB').replace(' (DUB)', '·DUB')).join(' + ');
      const stText = $('harvestStatusText');
      if (stText) stText.innerHTML = `Correndo ${alive.length} servidor${alive.length > 1 ? 'es em paralelo' : ''}: <strong>${esc(batchLabel)}</strong> (<span id="harvestElapsedSec">0</span>s / ${maxSec}s)`;

      for (const d of alive) {
        const wv = document.createElement('webview');
        wv.setAttribute('partition', 'persist:plasma-player');
        wv.setAttribute('allowpopups', 'false');
        wv.setAttribute('allowfullscreen', 'true');
        wv.style.width = '1280px';
        wv.style.height = '720px';
        wv.dataset.srvId = d.id;
        wv.addEventListener('dom-ready', () => {
          try { if (typeof wv.setAudioMuted === 'function') wv.setAudioMuted(true); } catch {}
        });
        wv.addEventListener('did-fail-load', (e) => {
          if (!state.player.harvestActive || e.errorCode === -3 || !e.isMainFrame) return;
          try { wv.remove(); } catch {}
          if (!slot.querySelector('webview')) tryNextHarvestServer('todos falharam ao carregar');
        });
        wv.addEventListener('did-stop-loading', () => {
          try { if (typeof wv.setAudioMuted === 'function') wv.setAudioMuted(true); } catch {}
          const tryAutoKick = () => {
            if (!state.player.harvestActive || !wv.isConnected) return;
            try {
              const wcId = typeof wv.getWebContentsId === 'function' ? wv.getWebContentsId() : 0;
              if (wcId) window.plasmaBridge.triggerAutoPlay(wcId, false).catch(() => {});
            } catch {}
          };
          state.player.harvestAutoPlayTimers.push(setTimeout(tryAutoKick, 700));
          state.player.harvestAutoPlayTimers.push(setTimeout(tryAutoKick, 2400));
          state.player.harvestAutoPlayTimers.push(setTimeout(tryAutoKick, 5500));
          state.player.harvestAutoPlayTimers.push(setTimeout(tryAutoKick, 9000));
        });
        slot.appendChild(wv);
        state.player.harvestWebviewEl = wv;
        wv.setAttribute('src', buildEmbedUrl(d.id, state.player.item, state.player.season, state.player.episode));
      }
    } else if (hasAndroidHarvester()) {
      const thisSrv = EMBED_SERVERS.find((s3) => s3.id === state.player.serverId);
      state.player.harvestTried.add(state.player.serverId);
      if (thisSrv && !thisSrv.direct && await isServerUnhealthy(thisSrv)) {
        console.warn(`[Plasma Harvest] ${thisSrv.label}: fora do ar (preflight) — pulando`);
        return tryNextHarvestServer('fora do ar');
      }
      androidStreamListeners.add(onCaptured);
      state.player.harvestUnsub = () => androidStreamListeners.delete(onCaptured);
      try {
        const harvestTarget = thisSrv && !thisSrv.direct && !thisSrv.reanimeType
          ? buildEmbedUrl(thisSrv.id, state.player.item, state.player.season, state.player.episode)
          : cleanUrl;
        window.PlasmaAndroidApp.startHarvest(harvestTarget);
      } catch {
        stopHarvestSession({ clearSlot: true });
        return navigatePlayerToEmbed(cleanUrl);
      }
    }

    // Timeout rápido por lote: sem stream -> tenta automaticamente o próximo lote / Archive
    state.player.harvestTimer = setTimeout(async () => {
      if (!state.player.open || !state.player.harvestActive || state.player.currentUrl !== cleanUrl) return;
      try {
        let snap = null;
        if (isElectron && window.plasmaBridge?.getCapturedStreams) {
          snap = await window.plasmaBridge.getCapturedStreams();
        } else if (hasAndroidHarvester()) {
          snap = JSON.parse(window.PlasmaAndroidApp.getCapturedStreams() || '{"count":0,"streams":[]}');
        }
        if (snap?.streams?.length) {
          state.player.harvestCount = snap.count;
          renderHarvestChipUI();
          const orderedSnap = snap.streams.slice().sort((x, y) => (Number(/\.m3u8/i.test(y.url || '')) - Number(/\.m3u8/i.test(x.url || ''))));
          playHarvestedM3u8(orderedSnap[0], cleanUrl);
          return;
        }
      } catch {}
      (state.player.harvestRaceBatch || []).forEach((id) => srvStatBump(id, false));
      tryNextHarvestServer(`sem stream em ${maxSec}s`);
    }, HARVEST_TIMEOUT_MS);
  }

  // ---------- Fallback inteligente p/ filmes e séries raras / clássicos: Internet Archive + Torrents ----------
  function ensureArchiveMatchForCurrentItem(item = state.player.item) {
    if (!item || !item.title) return Promise.resolve({ best: null, candidates: [] });
    const itemType = item.type === 'tv' ? 'tv' : 'movie';
    const key = `${item.tmdbId || item.title}:${itemType}:${String(item.year || '').slice(0, 4)}`;
    if (state.player.archiveMatchKey === key && state.player.archiveMatchPromise) {
      return state.player.archiveMatchPromise;
    }
    state.player.archiveMatchKey = key;
    state.player.archiveMatchData = null;

    const p = (async () => {
      try {
        let origTitle = String(item.originalTitle || '').trim();
        let runtime = Number(item.runtime || 0);
        let year = String(item.year || '').slice(0, 4);
        let altTitles = Array.isArray(item.altTitles) ? item.altTitles.slice() : [];
        // Itens vindos do Histórico/Watchlist podem não ter originalTitle/altTitles: consulta cache ou /api/online/details
        if ((!origTitle || !year || !altTitles.length) && item.tmdbId) {
          const dKey = `${itemType}:${item.tmdbId}`;
          const cached = mediaDetailsCache.get(dKey)?.data;
          if (cached) {
            if (!origTitle && cached.originalTitle) origTitle = cached.originalTitle;
            if (!runtime && cached.runtime) runtime = Number(cached.runtime || 0);
            if (!year && cached.year) year = String(cached.year).slice(0, 4);
            if (!altTitles.length && Array.isArray(cached.altTitles)) altTitles = cached.altTitles.slice();
            if (!altTitles.length && cached.englishTitle) altTitles = [cached.englishTitle];
          } else {
            try {
              const full = await api(`/api/online/details?type=${itemType}&tmdbId=${item.tmdbId}`);
              if (full) {
                if (!origTitle && full.originalTitle) origTitle = full.originalTitle;
                if (!runtime && full.runtime) runtime = Number(full.runtime || 0);
                if (!year && full.year) year = String(full.year).slice(0, 4);
                if (!altTitles.length) {
                  altTitles = [
                    ...(full.englishTitle ? [full.englishTitle] : []),
                    ...(Array.isArray(full.altTitles) ? full.altTitles : []),
                  ];
                }
                item.originalTitle = origTitle || item.originalTitle || '';
                item.runtime = runtime || item.runtime || 0;
              }
            } catch {}
          }
        }
        const qs = new URLSearchParams({
          title: String(item.title || '').trim(),
          originalTitle: origTitle,
          altTitles: [...new Set(altTitles.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 6).join('||'),
          type: itemType,
          year,
          runtime: runtime ? String(runtime) : '',
        });
        const data = await api(`/api/archive/match?${qs.toString()}`);
        const normalized = {
          best: data?.best || null,
          candidates: Array.isArray(data?.candidates) ? data.candidates : [],
        };
        if (state.player.archiveMatchKey === key) {
          state.player.archiveMatchData = normalized;
          if (normalized.candidates.length) state.player.archiveCandidates = normalized.candidates;
        }
        return normalized;
      } catch {
        return { best: null, candidates: [] };
      }
    })();

    state.player.archiveMatchPromise = p;
    return p;
  }

  function playTmdbItemFromArchive(archiveMatch, candidates = [], { auto = false } = {}) {
    if (!archiveMatch?.videos?.length) return false;
    stopHarvestSession({ clearSlot: true });
    clearPlayerTimers();
    destroyHlsInstance();

    state.player.serverId = 'archive';
    state.player.archiveMeta = archiveMatch;
    if (Array.isArray(candidates) && candidates.length) {
      state.player.archiveCandidates = candidates;
    }
    state.player.archiveFallbackTried = true;
    paintPlayerServers(cachedExtraRepos);
    $('btnPlayerDownload')?.classList.remove('hidden');
    $('btnPlayerAudio')?.classList.remove('hidden');
    $('btnPlayerCaptions')?.classList.remove('hidden');

    const videos = archiveMatch.videos;
    const subs = archiveMatch.subtitles || [];
    let activeIdx = state.player.item?.type === 'tv' && videos.length > 1
      ? Math.min(videos.length - 1, Math.max(0, (state.player.episode || 1) - 1))
      : 0;
    playNativeVideoUrl(videos[activeIdx].url, subs);

    if (videos.length > 1) {
      const drawer = $('playerEpisodesDrawer');
      const list = $('playerEpisodesList');
      $('epDrawerHeading').textContent = `Partes / Episódios · Internet Archive (${videos.length})`;
      drawer.classList.remove('hidden');
      const renderParts = () => {
        list.innerHTML = videos
          .map(
            (v, i) => `
            <button type="button" class="ep-card ${i === activeIdx ? 'active' : ''}" data-ar-part="${i}">
              <span class="ep-card-num">${state.player.item?.type === 'tv' ? `E${String(i + 1).padStart(2, '0')}` : `P${String(i + 1).padStart(2, '0')}`}</span>
              <span class="ep-card-name" title="${esc(v.name)}">${esc(v.name)}</span>
            </button>`
          )
          .join('');
        list.querySelectorAll('[data-ar-part]').forEach((b) => {
          b.onclick = () => {
            activeIdx = Number(b.dataset.arPart);
            playNativeVideoUrl(videos[activeIdx].url, subs);
            renderParts();
          };
        });
      };
      renderParts();
    } else if (state.player.item?.type === 'movie') {
      $('playerEpisodesDrawer')?.classList.add('hidden');
    }

    saveWatchHistory();
    toast(
      auto
        ? `Encontrado no Internet Archive: ${archiveMatch.title}${videos.length > 1 ? ` (${videos.length} arquivos)` : ''} — reproduzindo direto!`
        : `Reproduzindo via Internet Archive: ${archiveMatch.title}`,
      'success'
    );
    return true;
  }

  async function tryArchiveOrShowFallback() {
    if (!state.player.open || !state.player.item?.tmdbId) return false;
    const item = state.player.item;
    const viewport = $('playerViewport');

    if (!state.player.archiveFallbackTried) {
      state.player.archiveFallbackTried = true;
      if (viewport) {
        viewport.innerHTML = `
          <div class="harvest-overlay">
            <div class="harvest-spinner" aria-hidden="true"></div>
            <strong>Buscando no Internet Archive…</strong>
            <p class="muted small" style="margin:0;">Os servidores principais não tinham este título. Verificando acervos de clássicos e raridades…</p>
          </div>`;
      }
      const res = await ensureArchiveMatchForCurrentItem(item);
      if (!state.player.open || state.player.item?.tmdbId !== item.tmdbId) return false;
      if (res?.best?.videos?.length) {
        return playTmdbItemFromArchive(res.best, res.candidates || [], { auto: true });
      }
      showPlaybackFallbackOverlay(res?.candidates || []);
      return false;
    }

    showPlaybackFallbackOverlay(state.player.archiveCandidates || []);
    return false;
  }

  function showPlaybackFallbackOverlay(archiveCandidates = []) {
    stopHarvestSession({ clearSlot: true });
    clearPlayerTimers();
    destroyHlsInstance();
    $('playerLoadingBar')?.classList.add('hidden');
    $('customPlayerBar')?.classList.add('hidden');

    const item = state.player.item;
    const viewport = $('playerViewport');
    if (!viewport || !item) return;

    const isKids = Boolean(state.currentProfile?.is_kids);
    const fbId = pickHttpEmbedFallbackId(item);
    const fbUrl = buildEmbedUrl(fbId, item, state.player.season, state.player.episode);

    const candButtons = (archiveCandidates || [])
      .slice(0, 3)
      .map(
        (c, idx) => `
        <button type="button" class="btn btn-accent btn-sm" data-fb-archive="${idx}">
          ▶ Archive: ${esc(String(c.title || c.identifier).slice(0, 48))}${c.year ? ` (${esc(c.year)})` : ''}
        </button>`
      )
      .join('');

    viewport.innerHTML = `
      <div class="harvest-overlay" style="gap:12px; max-width:640px; margin:0 auto;">
        <strong style="font-size:1.05rem;">Nenhum servidor automático encontrou este título</strong>
        <p class="muted small" style="margin:0; line-height:1.5;">
          Filmes antigos ou raros costumam estar disponíveis no <strong>Internet Archive</strong> ou via <strong>🧲 Torrent (Stremio)</strong>.
        </p>
        ${candButtons ? `<div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">${candButtons}</div>` : ''}
        <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center;">
          ${!isKids ? '<button type="button" id="btnFbOpenTorrents" class="btn btn-accent btn-sm">🧲 Ver fontes Torrent…</button>' : ''}
          <button type="button" id="btnFbSearchArchive" class="btn btn-glass btn-sm">🏛️ Buscar no Internet Archive</button>
          <button type="button" id="btnFbOpenEmbed" class="btn btn-glass btn-sm">Abrir player do servidor</button>
        </div>
      </div>`;

    viewport.querySelectorAll('[data-fb-archive]').forEach((btn) => {
      btn.onclick = () => {
        const cand = archiveCandidates[Number(btn.dataset.fbArchive)];
        if (cand?.videos?.length) playTmdbItemFromArchive(cand, archiveCandidates);
      };
    });

    const btnTor = $('btnFbOpenTorrents');
    if (btnTor) {
      btnTor.onclick = () => openTorrentsPopover();
      // Consulta contagem de torrents em background para indicar imediatamente ao usuário quantas fontes existem
      if (item.tmdbId) {
        const q = new URLSearchParams({
          type: item.type || 'movie',
          tmdbId: String(item.tmdbId),
          season: String(state.player.season || 1),
          episode: String(state.player.episode || 1),
          lang: 'all',
        });
        fetch(`${getApiBase()}/api/stremio/streams?${q.toString()}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            const rows = d?.streams || [];
            if (!btnTor.isConnected) return;
            if (!rows.length) {
              btnTor.textContent = '🧲 Torrents (nenhum encontrado)';
              return;
            }
            const topSeeds = Math.max(0, ...rows.map((r) => Number(r.seeders || 0)));
            btnTor.textContent = topSeeds > 0
              ? `🧲 Abrir Torrents (${rows.length} fontes · até ${topSeeds} seeds)`
              : `🧲 Abrir Torrents (${rows.length} fontes)`;
          })
          .catch(() => {});
      }
    }

    const btnArch = $('btnFbSearchArchive');
    if (btnArch) {
      btnArch.onclick = () => {
        const q = item.originalTitle || item.title || '';
        closePlayer();
        state.section = 'acervo';
        state.acervo.tab = 'archive';
        renderCurrentView();
        const inp = $('archiveQueryInput');
        if (inp) inp.value = q;
        state.acervo.query = q;
        loadArchiveCatalog(true);
      };
    }

    const btnEmb = $('btnFbOpenEmbed');
    if (btnEmb) {
      btnEmb.onclick = () => {
        state.player.serverId = fbId;
        state.player.triedServers = new Set([fbId]);
        paintPlayerServers(cachedExtraRepos);
        navigatePlayerToEmbed(fbUrl);
      };
    }
  }

  function focusActiveWebview() {
    if (!isElectron || !state.player.webviewEl || !document.hasFocus()) return;
    try {
      state.player.webviewEl.focus();
      const wcId = getActiveWebviewId();
      if (wcId) window.plasmaBridge.focusPlayerWebview(wcId).catch(() => {});
    } catch {}
  }

  function tryNextEmbedServer(reason = '') {
    if (!state.player.open || state.player.kind !== 'embed' || !state.player.item?.tmdbId) return false;
    state.player.triedServers.add(state.player.serverId);
    const available = getServersForItem(state.player.item).filter((s) => !s.direct);
    const nextSrv = available.find((s) => !state.player.triedServers.has(s.id));
    if (!nextSrv) {
      tryArchiveOrShowFallback();
      return false;
    }
    const prevLabel = EMBED_SERVERS.find((s) => s.id === state.player.serverId)?.label || state.player.serverId;
    state.player.serverId = nextSrv.id;
    renderPlayerServers();
    toast(`${prevLabel} ${reason || 'indisponível'} — alternando para ${nextSrv.label}...`);
    const target = buildEmbedUrl(nextSrv.id, state.player.item, state.player.season, state.player.episode);
    navigatePlayerToEmbed(target);
    return true;
  }

  function scheduleHealthAndAutoPlay(targetUrl) {
    clearPlayerTimers();
    if (!isElectron || !state.player.open || state.player.kind !== 'embed') return;

    const runAutoPlay = async () => {
      if (!state.player.open || state.player.currentUrl !== targetUrl) return;
      if (state.player.autoPlayDoneForUrl === targetUrl) return;
      const wcId = getActiveWebviewId();
      if (!wcId) return;
      try {
        const res = await window.plasmaBridge.triggerAutoPlay(wcId, false);
        if (res?.playing || res?.started) {
          state.player.autoPlayDoneForUrl = targetUrl;
          focusActiveWebview();
          setTimeout(() => {
            const id2 = getActiveWebviewId();
            if (id2 && state.player.open) {
              window.plasmaBridge.injectPlayerBarControls(id2).catch(() => {});
              focusActiveWebview();
            }
          }, 1600);
          setTimeout(() => {
            const id3 = getActiveWebviewId();
            if (id3 && state.player.open) window.plasmaBridge.injectPlayerBarControls(id3).catch(() => {});
          }, 4200);
        }
      } catch {}
    };

    const runBarInject = async () => {
      if (!state.player.open || state.player.currentUrl !== targetUrl) return;
      const wcId = getActiveWebviewId();
      if (!wcId) return;
      try {
        const r = await window.plasmaBridge.injectPlayerBarControls(wcId);
        if (r?.injected) {
          // Na versão Electron desktop, oculta os botões extras do topo quando CC e ♫ já estão dentro da barra do player
          $('btnPlayerAudio')?.classList.add('hidden');
          $('btnPlayerCaptions')?.classList.add('hidden');
        }
      } catch {}
    };

    // Verificação automática de saúde para pular servidor quebrado/com challenge
    const runHealthCheck = async (strictTimeoutCheck) => {
      if (!state.player.open || state.player.currentUrl !== targetUrl) return;
      if (!state.player.item?.tmdbId) return;
      const wcId = getActiveWebviewId();
      if (!wcId) return;
      try {
        const h = await window.plasmaBridge.checkPlayerHealth(wcId);
        if (h?.hasChallenge) {
          tryNextEmbedServer('exigiu verificação');
          return;
        }
        if (h?.hasError) {
          tryNextEmbedServer('não encontrou fonte');
          return;
        }
        if (strictTimeoutCheck && !h?.healthy) {
          tryNextEmbedServer('não carregou o vídeo');
        }
      } catch {}
    };

    state.player.autoPlayTimers.push(setTimeout(runAutoPlay, 700));
    state.player.autoPlayTimers.push(setTimeout(runAutoPlay, 2000));
    state.player.autoPlayTimers.push(setTimeout(runBarInject, 1200));
    state.player.autoPlayTimers.push(setTimeout(runBarInject, 3000));
    state.player.autoPlayTimers.push(setTimeout(runBarInject, 5500));
    state.player.autoPlayTimers.push(setTimeout(runBarInject, 9000));
    state.player.autoPlayTimers.push(setTimeout(runBarInject, 14000));

    state.player.healthTimers.push(setTimeout(() => runHealthCheck(false), 4500));
    state.player.healthTimers.push(setTimeout(() => runHealthCheck(true), 11500));
  }

  function ensurePlayerWebview() {
    state.player.kind = 'embed';
    state.player.nativeVideoEl = null;
    if (state.player.webviewEl && state.player.webviewEl.isConnected) return state.player.webviewEl;

    const viewport = $('playerViewport');
    viewport.innerHTML = '';

    if (isElectron) {
      const wv = document.createElement('webview');
      wv.id = 'playerWebview';
      wv.setAttribute('partition', 'persist:plasma-player');
      wv.setAttribute('allowpopups', 'false');
      wv.setAttribute('allowfullscreen', 'true');
      wv.style.width = '100%';
      wv.style.height = '100%';
      wv.src = 'about:blank';

      wv.addEventListener('did-start-loading', () => {
        $('playerLoadingBar').classList.remove('hidden');
      });
      wv.addEventListener('did-stop-loading', () => {
        $('playerLoadingBar').classList.add('hidden');
        focusActiveWebview();
        scheduleLiveTrackDetection();
        if (state.player.open && state.player.currentUrl && state.player.currentUrl !== 'about:blank') {
          scheduleHealthAndAutoPlay(state.player.currentUrl);
        }
      });
      wv.addEventListener('did-fail-load', (e) => {
        if (!state.player.open || e.errorCode === -3 || !e.isMainFrame) return;
        $('playerLoadingBar').classList.add('hidden');
        tryNextEmbedServer('falhou ao carregar');
      });

      viewport.appendChild(wv);
      state.player.webviewEl = wv;
      return wv;
    }

    const iframe = document.createElement('iframe');
    iframe.allowFullscreen = true;
    iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    iframe.referrerPolicy = 'no-referrer';
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
    viewport.appendChild(iframe);
    state.player.webviewEl = iframe;
    return iframe;
  }

  async function navigatePlayerToEmbed(url) {
    let cleanUrl = String(url || '').trim();
    if (!cleanUrl) return;
    // Proteção definitiva: nunca tenta abrir pseudo-URL kuhi:// num <webview>/<iframe> (evita tela preta!)
    if (/^kuhi:\/\//i.test(cleanUrl)) {
      const fbId = pickHttpEmbedFallbackId(state.player.item);
      state.player.serverId = fbId;
      paintPlayerServers(cachedExtraRepos);
      cleanUrl = buildEmbedUrl(fbId, state.player.item, state.player.season, state.player.episode);
      if (!/^https?:\/\//i.test(cleanUrl)) return;
    }

    stopHarvestSession({ clearSlot: true });
    destroyHlsInstance();
    $('customPlayerBar')?.classList.add('hidden');
    $('cpbSettingsPopover')?.classList.add('hidden');
    document.querySelector('.player-quick-seek')?.classList.remove('hidden');
    state.player.currentUrl = cleanUrl;
    state.player.autoPlayDoneForUrl = '';
    clearPlayerTimers();

    if (isElectron) {
      try {
        const snap = await window.plasmaBridge.allowNavigation(cleanUrl, true);
        state.adblock = { ...state.adblock, ...snap };
        renderAdblockUI();
      } catch {}
    }

    const view = ensurePlayerWebview();

    // Estado visível durante o carregamento do embed (antes parecia tela preta morta)
    try {
      const vp = $('playerViewport') || view.parentElement;
      if (vp) {
        const srvLabel = EMBED_SERVERS.find((s4) => s4.id === state.player.serverId)?.label || 'do servidor';
        vp.insertAdjacentHTML('beforeend', `
          <div id="embedLoadOverlay" style="position:absolute; inset:0; z-index:6; background:#0b0b12; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; text-align:center; padding:16px;">
            <div class="harvest-spinner" aria-hidden="true"></div>
            <strong>Abrindo player do servidor (${esc(srvLabel)})…</strong>
            <p class="muted small" style="margin:0;">Nenhum stream direto foi encontrado nos servidores.<br>O player do servidor costuma levar alguns segundos para aparecer.</p>
          </div>`);
      }
    } catch {}
    const removeEmbedOverlay = () => { try { document.getElementById('embedLoadOverlay')?.remove(); } catch {} };
    try {
      view.addEventListener('did-stop-loading', removeEmbedOverlay, { once: true });
      view.addEventListener('dom-ready', removeEmbedOverlay, { once: true });
    } catch {}
    setTimeout(removeEmbedOverlay, 12000);

    if (isElectron) {
      if (typeof view.loadURL === 'function' && view.getAttribute('src') !== 'about:blank') {
        view.loadURL(cleanUrl).catch(() => {
          view.setAttribute('src', cleanUrl);
        });
      } else {
        view.setAttribute('src', cleanUrl);
      }
    } else {
      view.src = cleanUrl;
    }
  }

  async function navigatePlayerTo(url, opts = {}) {
    const raw = String(url || '');
    if (raw.startsWith('reanime://')) {
      const m = raw.match(/^reanime:\/\/(\d+)\/(\d+)\/(sub|dub)/i);
      const t = (m?.[3] || 'sub').toLowerCase();
      const srvDef = EMBED_SERVERS.find((s) => s.id === (t === 'dub' ? 'reanime_dub' : 'reanime_sub')) || { id: `reanime_${t}`, reanimeType: t };
      return playReanimeEmbed(srvDef);
    }
    if (state.player.harvestMode && hasNativeHarvester() && state.player.item?.tmdbId) {
      return startHarvestPlayback(url, opts);
    }
    return navigatePlayerToEmbed(url);
  }

  // Player HTML5 nativo (para Internet Archive e links diretos .mp4/.webm/.ogv)
  function playNativeVideoUrl(streamUrl, subtitles = []) {
    stopHarvestSession({ clearSlot: true });
    clearPlayerTimers();
    destroyHlsInstance();
    state.player.kind = 'native';
    state.player.webviewEl = null;
    state.player.currentUrl = streamUrl;
    state.player.harvestLastStream = '';
    state.player.harvestLastEntry = null;
    $('playerLoadingBar').classList.add('hidden');
    $('btnPlayerAudio')?.classList.remove('hidden');
    $('btnPlayerCaptions')?.classList.remove('hidden');

    const viewport = $('playerViewport');
    viewport.innerHTML = '';

    const video = document.createElement('video');
    video.controls = false;
    video.autoplay = true;
    video.playsInline = true;
    // Só ativa crossOrigin="anonymous" em URLs same-origin/locais — nós CDN do Archive (dn*.archive.org)
    // podem omitir Access-Control-Allow-Origin e o Chromium bloqueia o vídeo se crossOrigin estiver ligado!
    if (isSameOriginOrLocalUrl(streamUrl)) {
      video.crossOrigin = 'anonymous';
    }
    video.src = streamUrl;
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.background = '#000';
    video.style.cursor = 'pointer';

    subtitles.forEach((s, idx) => {
      const tr = document.createElement('track');
      tr.kind = 'subtitles';
      tr.label = s.label || `Legenda ${idx + 1}`;
      tr.srclang = 'pt';
      if (window.plasmaCloud?.enabled) {
        window.plasmaCloud.fetchSubtitleVtt(s.url)
          .then((vtt) => { tr.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' })); })
          .catch(() => {});
      } else {
        tr.src = `/api/online/subtitle-vtt?url=${encodeURIComponent(s.url)}`;
      }
      if (idx === 0) tr.default = true;
      video.appendChild(tr);
    });

    viewport.appendChild(video);
    state.player.nativeVideoEl = video;
    attachProgressSaver(video);
    attachVideoDiagnostics(video, (msg) => toast(`Vídeo não reproduzível (${msg})`, 'error'), 'vídeo');
    bindCustomPlayerBar(video, streamUrl, /\.m3u8(\?|$)/i.test(streamUrl));
    renderCustomQualityMenu(null, video);
    if (state.player.activeSubVtt) {
      const curEpKey = `${state.player.item?.tmdbId}:${state.player.season || 1}:${state.player.episode || 1}`;
      if (!state.player.activeSubEpisodeKey || state.player.activeSubEpisodeKey === curEpKey) {
        applyVttToNativeVideo(state.player.activeSubVtt, state.player.activeSubLabel, state.player.activeSubLang);
      }
    }
    video.play().catch(() => {});
  }

  function formatPlayerTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function syncHlsTracksToState(hls) {
    if (!hls) return;
    const audioTracks = [];
    const textTracks = [];
    if (Array.isArray(hls.audioTracks)) {
      hls.audioTracks.forEach((t, idx) => {
        audioTracks.push({
          engine: 'hls',
          index: idx,
          label: String(t.name || t.lang || `Áudio ${idx + 1}`),
          language: String(t.lang || ''),
          active: idx === hls.audioTrack,
        });
      });
    }
    if (Array.isArray(hls.subtitleTracks)) {
      hls.subtitleTracks.forEach((t, idx) => {
        textTracks.push({
          engine: 'hls',
          index: idx,
          label: String(t.name || t.lang || `Legenda ${idx + 1}`),
          language: String(t.lang || ''),
          active: idx === hls.subtitleTrack,
        });
      });
    }
    state.player.nativeAudioTracks = audioTracks;
    state.player.nativeTextTracks = textTracks;
    const curA = audioTracks.find((t) => t.active);
    if (curA) {
      state.player.activeAudioKey = `native:hls:${curA.index}`;
      state.player.activeAudioLabel = curA.label;
    }
    renderAudioPopover();
    renderCaptionsPopover();
  }

  function renderCustomQualityMenu(hls, video) {
    const qList = $('cpbQualityList');
    const sList = $('cpbSpeedList');
    if (qList) {
      const levels = hls && Array.isArray(hls.levels) ? hls.levels : [];
      if (levels.length) {
        const isAuto = Boolean(hls.autoLevelEnabled);
        const manualLv = typeof hls.manualLevel === 'number' ? hls.manualLevel : -1;
        const playingLv = typeof hls.currentLevel === 'number' && hls.currentLevel >= 0 ? hls.currentLevel : -1;
        const playingLabel = playingLv >= 0 && levels[playingLv]?.height ? ` (${levels[playingLv].height}p)` : '';
        const btns = [
          `<button type="button" class="cpb-pop-opt ${isAuto ? 'active' : ''}" data-hls-level="-1">Auto${isAuto ? playingLabel : ''}</button>`,
        ];
        levels
          .map((lv, idx) => ({ idx, height: Number(lv.height || 0), bitrate: Number(lv.bitrate || 0) }))
          .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
          .forEach((lv) => {
            const label = lv.height ? `${lv.height}p` : `${Math.round(lv.bitrate / 1000)}k`;
            const active = !isAuto && manualLv === lv.idx;
            btns.push(`<button type="button" class="cpb-pop-opt ${active ? 'active' : ''}" data-hls-level="${lv.idx}">${label}</button>`);
          });
        qList.innerHTML = btns.join('');
        qList.querySelectorAll('[data-hls-level]').forEach((b) => {
          b.onclick = (e) => {
            e.stopPropagation();
            const lv = Number(b.dataset.hlsLevel);
            // Troca imediata de qualidade no hls.js (evita ficar preso no buffer antigo)
            hls.currentLevel = lv;
            hls.nextLevel = lv;
            hls.loadLevel = lv;
            setTimeout(() => reapplyPreferredAudioTrack(hls), 300);
            console.log(`[Plasma HLS] Qualidade alterada para level=${lv} (auto=${hls.autoLevelEnabled})`);
            if (lv >= 0 && video && Number.isFinite(video.currentTime) && video.currentTime > 0) {
              try {
                // Força o re-buffer na nova resolução sem reiniciar o vídeo
                video.currentTime = video.currentTime;
              } catch {}
            }
            renderCustomQualityMenu(hls, video);
            toast(lv === -1 ? 'Qualidade: Automática' : `Qualidade: ${b.textContent} (aplicando...)`, 'success');
          };
        });
      } else {
        qList.innerHTML = '<span class="muted small">Automática (faixa única)</span>';
      }
    }
    if (sList && video) {
      const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
      const curRate = Number(video.playbackRate || 1);
      sList.innerHTML = speeds
        .map((sp) => `<button type="button" class="cpb-pop-opt ${Math.abs(curRate - sp) < 0.01 ? 'active' : ''}" data-vid-speed="${sp}">${sp}x</button>`)
        .join('');
      sList.querySelectorAll('[data-vid-speed]').forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          video.playbackRate = Number(b.dataset.vidSpeed);
          renderCustomQualityMenu(hls, video);
        };
      });
    }
  }

  function getTimelineSegments(dur) {
    if (!dur || !Number.isFinite(dur) || dur <= 0) {
      return { introEnd: 0, outroStart: 0, introDur: 0, mainDur: 0, outroDur: 0 };
    }
    const introEnd = Math.min(90, dur * 0.08);
    const outroDur = Math.min(Math.max(0, dur - introEnd), dur * 0.08);
    const outroStart = Math.max(introEnd, dur - outroDur);
    return {
      introEnd,
      outroStart,
      introDur: introEnd,
      mainDur: Math.max(0, outroStart - introEnd),
      outroDur: Math.max(0, dur - outroStart),
    };
  }

  function syncTimelineSegmentWeights(timeline, dur) {
    if (!timeline) return;
    const segIntro = timeline.querySelector('.seg-track[data-seg="intro"]');
    const segMain = timeline.querySelector('.seg-track[data-seg="main"]');
    const segOutro = timeline.querySelector('.seg-track[data-seg="outro"]');
    if (!segIntro || !segMain || !segOutro) return;
    if (!dur || !Number.isFinite(dur) || dur <= 0) {
      segIntro.style.flex = '0.08 0 0%';
      segMain.style.flex = '0.84 0 0%';
      segOutro.style.flex = '0.08 0 0%';
      return;
    }
    const { introDur, mainDur, outroDur } = getTimelineSegments(dur);
    segIntro.style.flex = `${introDur} 0 0%`;
    segMain.style.flex = `${mainDur} 0 0%`;
    segOutro.style.flex = `${outroDur} 0 0%`;
  }

  function renderTimelineFills(timeline, t, dur) {
    const fillIntro = $('segFillIntro');
    const fillMain = $('segFillMain');
    const fillOutro = $('segFillOutro');
    syncTimelineSegmentWeights(timeline, dur);
    if (!dur || !Number.isFinite(dur) || dur <= 0) {
      if (fillIntro) fillIntro.style.width = '0%';
      if (fillMain) fillMain.style.width = '0%';
      if (fillOutro) fillOutro.style.width = '0%';
      return getTimelineSegments(0);
    }
    const segs = getTimelineSegments(dur);
    const clampedT = Math.max(0, Math.min(dur, Number(t) || 0));
    const pctIntro = segs.introDur > 0 ? Math.max(0, Math.min(100, (clampedT / segs.introDur) * 100)) : 100;
    const pctMain = clampedT <= segs.introEnd
      ? 0
      : (segs.mainDur > 0 ? Math.max(0, Math.min(100, ((clampedT - segs.introEnd) / segs.mainDur) * 100)) : 100);
    const pctOutro = clampedT <= segs.outroStart
      ? 0
      : (segs.outroDur > 0 ? Math.max(0, Math.min(100, ((clampedT - segs.outroStart) / segs.outroDur) * 100)) : 0);
    if (fillIntro) fillIntro.style.width = `${pctIntro}%`;
    if (fillMain) fillMain.style.width = `${pctMain}%`;
    if (fillOutro) fillOutro.style.width = `${pctOutro}%`;
    return segs;
  }

  function getTimelineTimeAtX(timeline, clientX, dur) {
    if (!timeline || !dur || !Number.isFinite(dur) || dur <= 0) return 0;
    const { introEnd, outroStart, introDur, mainDur, outroDur } = getTimelineSegments(dur);
    const segIntro = timeline.querySelector('.seg-track[data-seg="intro"]');
    const segMain = timeline.querySelector('.seg-track[data-seg="main"]');
    const segOutro = timeline.querySelector('.seg-track[data-seg="outro"]');
    if (segIntro && segMain && segOutro) {
      const rIntro = segIntro.getBoundingClientRect();
      const rMain = segMain.getBoundingClientRect();
      const rOutro = segOutro.getBoundingClientRect();
      if (rIntro.width > 0 && clientX <= rIntro.right) {
        const frac = Math.max(0, Math.min(1, (clientX - rIntro.left) / rIntro.width));
        return frac * introDur;
      }
      if (clientX < rMain.left) return introEnd;
      if (rMain.width > 0 && clientX <= rMain.right) {
        const frac = Math.max(0, Math.min(1, (clientX - rMain.left) / rMain.width));
        return introEnd + frac * mainDur;
      }
      if (clientX < rOutro.left) return outroStart;
      if (rOutro.width > 0) {
        const frac = Math.max(0, Math.min(1, (clientX - rOutro.left) / rOutro.width));
        return outroStart + frac * outroDur;
      }
    }
    const rect = timeline.getBoundingClientRect();
    const frac = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
    return frac * dur;
  }

  let customBarHideTimer = null;
  function bindCustomPlayerBar(video, previewSourceUrl = '', previewIsHls = false) {
    const stage = $('playerStage');
    const customBar = $('customPlayerBar');
    const timeline = $('segmentedTimeline');
    const hoverTip = $('cpbHoverTip');
    const skipBtn = $('btnSkipSegment');
    if (!customBar || !video) return;

    if (!previewSourceUrl || scrubPreview.sourceUrl !== previewSourceUrl) {
      destroyScrubPreview();
    }

    customBar.classList.remove('hidden', 'bar-hidden');
    if (timeline) timeline.classList.remove('hidden');
    if (skipBtn) skipBtn.classList.add('hidden');
    $('cpbSettingsPopover')?.classList.add('hidden');

    // Oculta os botões duplicados fora do player quando a barra interna unificada está visível
    $('btnPlayerAudio')?.classList.add('hidden');
    $('btnPlayerCaptions')?.classList.add('hidden');
    document.querySelector('.player-quick-seek')?.classList.add('hidden');

    let isScrubbing = false;
    let scrubTargetSec = 0;

    const updatePlayIcons = () => {
      const paused = Boolean(video.paused);
      $('cpbIconPlay')?.classList.toggle('hidden', !paused);
      $('cpbIconPause')?.classList.toggle('hidden', paused);
    };

    const updateVolIcons = () => {
      const muted = Boolean(video.muted || video.volume === 0);
      $('cpbIconVolOn')?.classList.toggle('hidden', muted);
      $('cpbIconVolOff')?.classList.toggle('hidden', !muted);
      const rng = $('cpbVolumeRange');
      if (rng && !muted) rng.value = String(video.volume);
      if (rng && muted) rng.value = '0';
    };

    const updateTimeAndProgress = (overrideTime = null) => {
      const dur = video.duration && Number.isFinite(video.duration) ? video.duration : 0;
      const t = overrideTime !== null ? overrideTime : (isScrubbing ? scrubTargetSec : (video.currentTime || 0));
      const lbl = $('cpbTimeLabel');
      if (lbl) lbl.textContent = `${formatPlayerTime(t)} / ${formatPlayerTime(dur)}`;
      const { introEnd, outroStart } = renderTimelineFills(timeline, t, dur);
      if (!dur) {
        if (skipBtn) skipBtn.classList.add('hidden');
        return;
      }
      if (skipBtn) {
        if (t >= 2 && t < introEnd) {
          skipBtn.textContent = 'Skip Intro';
          skipBtn.classList.remove('hidden');
          skipBtn.onclick = () => { video.currentTime = introEnd; };
        } else if (t >= outroStart && t < dur - 2) {
          skipBtn.textContent = 'Skip Outro';
          skipBtn.classList.remove('hidden');
          skipBtn.onclick = () => { video.currentTime = Math.max(0, dur - 1); };
        } else {
          skipBtn.classList.add('hidden');
        }
      }
    };

    const showBarTemp = () => {
      customBar.classList.remove('bar-hidden');
      clearTimeout(customBarHideTimer);
      // Nunca esconde a barra enquanto o vídeo ainda não carregou nenhum frame (evita tela sem controles no celular)
      if (!video.paused && video.readyState >= 2 && !isScrubbing && $('cpbSettingsPopover')?.classList.contains('hidden')) {
        customBarHideTimer = setTimeout(() => {
          if (!video.paused && video.readyState >= 2 && !isScrubbing && $('cpbSettingsPopover')?.classList.contains('hidden')) {
            customBar.classList.add('bar-hidden');
          }
        }, 2800);
      }
    };

    video.addEventListener('play', () => { updatePlayIcons(); showBarTemp(); });
    video.addEventListener('pause', () => { updatePlayIcons(); clearTimeout(customBarHideTimer); customBar.classList.remove('bar-hidden'); });
    video.addEventListener('volumechange', updateVolIcons);
    video.addEventListener('timeupdate', () => updateTimeAndProgress());
    video.addEventListener('loadedmetadata', () => updateTimeAndProgress());
    video.addEventListener('loadeddata', () => {
      if (previewSourceUrl) scheduleScrubPreviewPrewarm(previewSourceUrl, previewIsHls, video.duration || 0);
    }, { once: true });
    video.addEventListener('durationchange', () => updateTimeAndProgress());
    video.addEventListener('seeking', () => updateTimeAndProgress());
    video.addEventListener('seeked', () => updateTimeAndProgress());

    // Clique no vídeo alterna play/pause; duplo clique alterna tela cheia
    video.onclick = (e) => {
      e.stopPropagation();
      $('cpbSettingsPopover')?.classList.add('hidden');
      if (video.paused) video.play().catch(() => {});
      else video.pause();
      showBarTemp();
    };
    video.ondblclick = (e) => {
      e.stopPropagation();
      setPlayerFullScreen(!state.player.fullScreen);
    };

    if (stage) {
      stage.onmousemove = showBarTemp;
      stage.ontouchstart = () => { if (!customBar.classList.contains('hidden')) showBarTemp(); };
      stage.onmouseleave = () => {
        if (!video.paused && !isScrubbing && $('cpbSettingsPopover')?.classList.contains('hidden')) {
          customBar.classList.add('bar-hidden');
        }
      };
    }

    $('cpbPlayBtn').onclick = (e) => {
      e.stopPropagation();
      if (video.paused) video.play().catch(() => {});
      else video.pause();
      showBarTemp();
    };
    $('cpbBack10').onclick = (e) => {
      e.stopPropagation();
      video.currentTime = Math.max(0, (video.currentTime || 0) - 10);
      showBarTemp();
    };
    $('cpbFwd10').onclick = (e) => {
      e.stopPropagation();
      const dur = video.duration || Infinity;
      video.currentTime = Math.min(dur - 0.5, (video.currentTime || 0) + 10);
      showBarTemp();
    };
    $('cpbMuteBtn').onclick = (e) => {
      e.stopPropagation();
      video.muted = !video.muted;
      showBarTemp();
    };
    $('cpbVolumeRange').oninput = (e) => {
      const val = Number(e.target.value);
      video.volume = val;
      video.muted = val === 0;
      showBarTemp();
    };
    $('cpbCaptionsBtn').onclick = (e) => {
      e.stopPropagation();
      $('cpbSettingsPopover')?.classList.add('hidden');
      detectLiveTracks(false);
      if (state.player.item?.tmdbId && !state.player.externalSubtitles.length && !state.player.loadingExtSubs) {
        loadExternalSubtitlesForCurrentItem();
      }
      openModal('captionsPopover');
    };
    $('cpbAudioBtn').onclick = (e) => {
      e.stopPropagation();
      $('cpbSettingsPopover')?.classList.add('hidden');
      detectLiveTracks(false);
      openModal('audioPopover');
    };
    $('cpbSettingsBtn').onclick = (e) => {
      e.stopPropagation();
      const pop = $('cpbSettingsPopover');
      if (!pop) return;
      renderCustomQualityMenu(state.player.hlsInstance, video);
      pop.classList.toggle('hidden');
      clearTimeout(customBarHideTimer);
      customBar.classList.remove('bar-hidden');
    };
    $('cpbFullscreenBtn').onclick = (e) => {
      e.stopPropagation();
      setPlayerFullScreen(!state.player.fullScreen);
    };

    if (timeline) {
      const updateHoverTip = (clientX, dur) => {
        if (!hoverTip || !dur) return 0;
        const rect = timeline.getBoundingClientRect();
        const posFrac = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
        const hoverSec = getTimelineTimeAtX(timeline, clientX, dur);
        const timeEl = $('cpbHoverTime');
        if (timeEl) timeEl.textContent = formatPlayerTime(hoverSec);
        else hoverTip.textContent = formatPlayerTime(hoverSec);
        const minPct = rect.width > 0 ? (88 / rect.width) * 100 : 8;
        const clampedPct = Math.max(minPct, Math.min(100 - minPct, posFrac * 100));
        hoverTip.style.left = `${clampedPct}%`;
        hoverTip.classList.remove('hidden');
        if (previewSourceUrl) {
          requestScrubPreviewFrame(hoverSec, previewSourceUrl, previewIsHls, video);
        }
        return hoverSec;
      };

      timeline.querySelectorAll('.seg-track').forEach((seg) => { seg.onclick = null; });
      timeline.onclick = (e) => e.stopPropagation();
      timeline.onmousemove = null;

      timeline.onpointerdown = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.stopPropagation();
        const dur = video.duration && Number.isFinite(video.duration) ? video.duration : 0;
        if (!dur) return;
        isScrubbing = true;
        try { timeline.setPointerCapture?.(e.pointerId); } catch {}
        scrubTargetSec = updateHoverTip(e.clientX, dur);
        updateTimeAndProgress(scrubTargetSec);
        showBarTemp();
      };

      timeline.onpointermove = (e) => {
        const dur = video.duration && Number.isFinite(video.duration) ? video.duration : 0;
        if (!dur) return;
        const hoverSec = updateHoverTip(e.clientX, dur);
        if (isScrubbing) {
          scrubTargetSec = hoverSec;
          updateTimeAndProgress(scrubTargetSec);
          showBarTemp();
        }
      };

      timeline.onpointerup = (e) => {
        if (!isScrubbing) return;
        e.stopPropagation();
        isScrubbing = false;
        try { timeline.releasePointerCapture?.(e.pointerId); } catch {}
        const dur = video.duration && Number.isFinite(video.duration) ? video.duration : 0;
        if (dur) {
          scrubTargetSec = getTimelineTimeAtX(timeline, e.clientX, dur);
          video.currentTime = scrubTargetSec;
          updateTimeAndProgress(scrubTargetSec);
        }
        showBarTemp();
      };

      timeline.onpointercancel = (e) => {
        if (!isScrubbing) return;
        isScrubbing = false;
        try { timeline.releasePointerCapture?.(e.pointerId); } catch {}
        hoverTip?.classList.add('hidden');
        updateTimeAndProgress();
      };

      timeline.onmouseleave = () => {
        if (!isScrubbing) hoverTip?.classList.add('hidden');
      };
    }

    updatePlayIcons();
    updateVolIcons();
    updateTimeAndProgress();
  }

  function bindSegmentedTimelineToVideo(video) {
    const bar = $('segmentedTimeline');
    const skipBtn = $('btnSkipSegment');
    if (!bar || !skipBtn || !video) return;
    bar.classList.remove('hidden');
    skipBtn.classList.add('hidden');

    const update = () => {
      if (!video || !video.duration || !Number.isFinite(video.duration)) {
        renderTimelineFills(bar, 0, 0);
        return;
      }
      const dur = video.duration;
      const t = video.currentTime || 0;
      const { introEnd, outroStart } = renderTimelineFills(bar, t, dur);

      if (t >= 2 && t < introEnd) {
        skipBtn.textContent = 'Skip Intro';
        skipBtn.classList.remove('hidden');
        skipBtn.onclick = () => { video.currentTime = introEnd; };
      } else if (t >= outroStart && t < dur - 2) {
        skipBtn.textContent = 'Skip Outro';
        skipBtn.classList.remove('hidden');
        skipBtn.onclick = () => { video.currentTime = Math.max(0, dur - 1); };
      } else {
        skipBtn.classList.add('hidden');
      }
    };

    video.addEventListener('timeupdate', update);
    video.addEventListener('loadedmetadata', update);
    video.addEventListener('durationchange', update);
    video.addEventListener('seeked', update);
    bar.querySelectorAll('.seg-track').forEach((seg) => { seg.onclick = null; });
    bar.onclick = (e) => {
      if (!video.duration || !Number.isFinite(video.duration)) return;
      video.currentTime = getTimelineTimeAtX(bar, e.clientX, video.duration);
      update();
    };
  }

  function buildEmbedUrl(serverId, item, season, episode) {
    const available = getServersForItem(item);
    const srv = available.find((s) => s.id === serverId) || available[0] || EMBED_SERVERS[0];
    if (srv.animeOnly && srv.animeUrl && Number(item?.anilistId) > 0) {
      return srv.animeUrl(Number(item.anilistId), Math.max(1, Number(episode || 1)));
    }
    const subHint = state.player.activeSubLang && state.player.activeSubLang !== 'off' ? state.player.activeSubLang.slice(0, 2) : '';
    const subFile = state.player.activeSubUrl || '';
    const subLabel = state.player.activeSubLabel && state.player.activeSubLabel !== 'Off' ? state.player.activeSubLabel : '';
    if (item.type === 'movie') return srv.movie(item.tmdbId, subHint, subFile, subLabel);
    return srv.tv(item.tmdbId, season, episode, subHint, subFile, subLabel);
  }

  function syncSubDelayUI() {
    const val = Number(state.player.subDelay || 0);
    const label = `${val >= 0 ? '+' : ''}${val.toFixed(1)}s`;
    const span = $('subDelayValue');
    if (span) span.textContent = label;
    const inp = $('subDelayInput');
    if (inp && document.activeElement !== inp) inp.value = val.toFixed(1);
  }

  function shiftVttTimestamps(vttText, delaySec = 0) {
    const raw = String(vttText || '');
    const d = Number(delaySec || 0);
    if (!raw || Math.abs(d) < 0.05) return raw;
    const toSec = (ts) => {
      const p = String(ts).trim().replace(',', '.').split(':').map(Number);
      if (p.length === 3) return (p[0] * 3600) + (p[1] * 60) + p[2];
      if (p.length === 2) return (p[0] * 60) + p[1];
      return 0;
    };
    const fmt = (sec) => {
      const c = Math.max(0, sec);
      const hh = String(Math.floor(c / 3600)).padStart(2, '0');
      const mm = String(Math.floor((c % 3600) / 60)).padStart(2, '0');
      const ss = (c % 60).toFixed(3).padStart(6, '0');
      return `${hh}:${mm}:${ss}`;
    };
    return raw.replace(
      /((?:\d{2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{2}:)?\d{2}:\d{2}[.,]\d{3})/g,
      (_m, a, b) => `${fmt(toSec(a) + d)} --> ${fmt(toSec(b) + d)}`
    );
  }

  function shiftNativeTrackCuesInPlace(video, delaySec = 0) {
    if (!video || !video.textTracks) return 0;
    const d = Number(delaySec || 0);
    let count = 0;
    for (let i = 0; i < video.textTracks.length; i++) {
      const track = video.textTracks[i];
      if (track.mode !== 'showing' || !track.cues || !track.cues.length) continue;
      // IMPORTANTE: track.cues é uma lista viva e ordenada; iterar direto enquanto altera startTime reordena e pula cues!
      const snapshot = Array.from(track.cues);
      let trackTouched = false;
      for (let j = 0; j < snapshot.length; j++) {
        const cue = snapshot[j];
        if (typeof cue._plasmaOrigStart !== 'number') {
          cue._plasmaOrigStart = cue.startTime;
          cue._plasmaOrigEnd = cue.endTime;
        }
        try {
          cue.startTime = Math.max(0, cue._plasmaOrigStart + d);
          cue.endTime = Math.max(0, cue._plasmaOrigEnd + d);
          trackTouched = true;
          count += 1;
        } catch {}
      }
      if (trackTouched) {
        track.mode = 'hidden';
        track.mode = 'showing';
      }
    }
    return count;
  }

  let activeNativeSubBlobUrl = '';
  function applyVttToNativeVideo(vttText, label = 'Legenda', lang = 'pt', delaySec = state.player.subDelay) {
    const video = state.player.nativeVideoEl;
    if (!video) return false;
    // Desativa legenda interna do hls.js para não duplicar/sobrepor à legenda externa deslocada!
    if (state.player.hlsInstance) {
      try {
        state.player.hlsInstance.subtitleTrack = -1;
        state.player.hlsInstance.subtitleDisplay = false;
      } catch {}
    }
    video.querySelectorAll('track[data-plasma-ext="1"]').forEach((t) => t.remove());
    Array.from(video.textTracks || []).forEach((t) => { t.mode = 'disabled'; });
    if (activeNativeSubBlobUrl) {
      try { URL.revokeObjectURL(activeNativeSubBlobUrl); } catch {}
      activeNativeSubBlobUrl = '';
    }
    if (!vttText) return true;
    const finalVtt = shiftVttTimestamps(vttText, delaySec);
    const blobUrl = URL.createObjectURL(new Blob([finalVtt], { type: 'text/vtt;charset=utf-8' }));
    activeNativeSubBlobUrl = blobUrl;
    const tr = document.createElement('track');
    tr.dataset.plasmaExt = '1';
    tr.kind = 'subtitles';
    tr.label = label;
    tr.srclang = lang;
    tr.src = blobUrl;
    tr.default = true;
    const show = () => {
      try {
        if (tr.track) tr.track.mode = 'showing';
        applySubLinePosition(video, state.prefs?.subStyle?.bottomPct ?? 4);
      } catch {}
    };
    tr.addEventListener('load', show, { once: true });
    video.appendChild(tr);
    show();
    setTimeout(show, 80);
    return true;
  }

  // ---------- Menus integrados à barra única do player: Audio Language & Captions ----------
  function closeAllTrackPopovers() {
    $('audioPopover')?.classList.add('hidden');
    $('captionsPopover')?.classList.add('hidden');
  }

  function toggleTrackPopover(id) {
    const target = $(id);
    const wasHidden = target.classList.contains('hidden');
    closeAllTrackPopovers();
    if (wasHidden) {
      target.classList.remove('hidden');
      detectLiveTracks(false);
    }
  }

  function scheduleLiveTrackDetection() {
    clearTimeout(state.player.trackDetectTimer);
    if (!isElectron || !state.player.open || state.player.kind !== 'embed') return;
    detectLiveTracks(false);
    state.player.trackDetectTimer = setTimeout(() => {
      detectLiveTracks(true);
    }, 3500);
  }

  async function detectLiveTracks(autoApplyPreferred = false) {
    if (!isElectron || !state.player.open || state.player.kind !== 'embed') {
      renderAudioPopover();
      renderCaptionsPopover();
      return;
    }
    const wcId = getActiveWebviewId();
    if (!wcId) return;
    try {
      const data = await window.plasmaBridge.getPlayerTracks(wcId);
      state.player.nativeAudioTracks = data.audioTracks || [];
      state.player.nativeTextTracks = data.textTracks || [];

      const activeNativeA = state.player.nativeAudioTracks.find((t) => t.active);
      if (activeNativeA && !autoApplyPreferred) {
        state.player.activeAudioKey = `native:${activeNativeA.engine}:${activeNativeA.index}`;
        state.player.activeAudioLabel = activeNativeA.label;
      }

      if (autoApplyPreferred && state.player.nativeAudioTracks.length > 1) {
        const titlePref = getTitleAudioPref(state.player.item);
        const pref = titlePref ? `preset:${titlePref}` : localStorage.getItem('plasma_pref_audio') || '';
        if (pref.startsWith('preset:') && pref !== 'preset:auto') {
          const langCode = pref.slice('preset:'.length);
          const preset = AUDIO_LANGUAGES.find((l) => l.code === langCode);
          if (preset) {
            const res = await window.plasmaBridge.setPlayerAudioTrack(wcId, {
              language: preset.code,
              label: preset.label,
            });
            if (res?.switched) state.player.activeAudioLabel = res.matchedLabel || preset.label;
          }
        }
      }

      if (autoApplyPreferred && state.player.activeSubKey.startsWith('ext:') && state.player.activeSubVtt) {
        await window.plasmaBridge.setPlayerSubtitleTrack(wcId, {
          mode: 'external',
          label: state.player.activeSubLabel,
          language: state.player.activeSubLang,
          vttText: state.player.activeSubVtt,
          delaySec: state.player.subDelay,
        });
      }
    } catch {}
    renderAudioPopover();
    renderCaptionsPopover();
  }

  async function loadExternalSubtitlesForCurrentItem() {
    const it = state.player.item;
    state.player.externalSubtitles = [];
    if (!it || !it.tmdbId) {
      renderCaptionsPopover();
      return;
    }
    state.player.loadingExtSubs = true;
    renderCaptionsPopover();
    try {
      const qs = new URLSearchParams({
        type: it.type,
        tmdbId: String(it.tmdbId),
        season: String(state.player.season || 1),
        episode: String(state.player.episode || 1),
        title: String(it.title || it.name || ''),
      });
      const data = await api(`/api/online/subtitles?${qs.toString()}`);
      state.player.externalSubtitles = data.subtitles || [];
    } catch {
      state.player.externalSubtitles = [];
    } finally {
      state.player.loadingExtSubs = false;
      renderCaptionsPopover();
      // auto-aplica o idioma que estava em uso no episódio anterior (simula o clique no CC)
      const want = String(state.player.pendingSubLang || '').toLowerCase();
      if (want && want !== 'off') {
        const all = state.player.externalSubtitles || [];
        let idx = all.findIndex((s2) => String(s2.code || '').toLowerCase() === want);
        if (idx < 0) idx = all.findIndex((s2) => String(s2.code || '').toLowerCase().startsWith(want.slice(0, 2)));
        if (idx >= 0) {
          const btn = document.querySelector(`#captionsPopoverList [data-sub-ext="${idx}"]`);
          if (btn) btn.click();
        }
      }
    }
  }

  function renderAudioPopover() {
    const list = $('audioPopoverList');
    const curLabel = state.player.activeAudioLabel || 'Original';
    $('audioPopoverCurrent').textContent = curLabel;

    const blocks = [];
    if (state.player.nativeAudioTracks.length) {
      blocks.push('<div class="track-section-label">Faixas detectadas neste servidor</div>');
      state.player.nativeAudioTracks.forEach((t, i) => {
        const key = `native:${t.engine}:${t.index}`;
        const active = state.player.activeAudioKey === key || (t.active && !state.player.activeAudioKey.startsWith('native:'));
        blocks.push(`
          <button type="button" class="track-option ${active ? 'active' : ''}" data-audio-native="${i}">
            <span class="track-check">${active ? '✓' : ''}</span>
            <span class="track-opt-label">${esc(t.label)}</span>
            <span class="track-opt-tag">Ao vivo</span>
          </button>`);
      });
    }
    if (state.player.open && state.player.nativeAudioTracks.length > 1) {
      blocks.push('<div class="muted small" style="padding:4px 12px 2px; line-height:1.4; color:#6ee7b7;">Multi-áudio: troca instantânea neste stream, sem mudar de servidor.</div>');
    } else if (state.player.open && state.player.nativeAudioTracks.length <= 1) {
      blocks.push('<div class="muted small" style="padding:6px 12px 2px; line-height:1.4;">Este stream tem áudio único. Clicar em outro idioma busca automaticamente a melhor fonte (sem abrir Servidores).</div>');
    }
    blocks.push('<div class="track-section-label">Preferência de idioma</div>');

    const mx = state.player.langMatrix || {};
    const scanning = langScanActive();
    // Só idiomas VERIFICADOS: declarados em algum manifesto da matriz + garantidos
    // pelos servidores dedicados de anime disponíveis (SUB=japonês, DUB=inglês)
    const verified = new Set();
    const availIds = getServersForItem(state.player.item).map((s) => s.id || s);
    const DEDICATED = { ja: ['kuhi_sub', 'reanime_sub', 'vidnest_ani_sub', 'megaplay_sub'], en: ['kuhi_dub', 'reanime_dub', 'vidnest_ani_dub', 'megaplay_dub'] };
    for (const [code, ids] of Object.entries(DEDICATED)) {
      if (ids.some((id) => availIds.includes(id))) verified.add(code);
    }
    for (const lang of AUDIO_LANGUAGES) {
      if (lang.code !== 'auto' && matrixLangsFor(lang.code).length) verified.add(lang.code);
    }
    const visibleLangs = AUDIO_LANGUAGES.filter((l) => l.code === 'auto' || verified.has(l.code));
    if (scanning && visibleLangs.length <= 1) {
      blocks.push('<div class="muted small" style="padding:6px 12px 2px;">🔍 verificando quais idiomas cada servidor tem…</div>');
    }
    for (const lang of visibleLangs) {
      const key = `preset:${lang.code}`;
      const active = state.player.activeAudioKey === key;
      const srvs = matrixLangsFor(lang.code).filter((id) => id !== state.player.serverId);
      const srvLabels = srvs.map((id) => EMBED_SERVERS.find((s2) => s2.id === id)?.label || id).slice(0, 3);
      let badge = '';
      if (srvLabels.length) {
        badge = `<span class="track-opt-tag" title="Disponível em: ${esc(srvLabels.join(', '))}">📍 ${esc(srvLabels.join(', '))}</span>`;
      } else if (scanning) {
        badge = '<span class="track-opt-tag muted">🔍 verificando…</span>';
      }
      blocks.push(`
        <button type="button" class="track-option ${active ? 'active' : ''}" data-audio-preset="${esc(lang.code)}">
          <span class="track-check">${active ? '✓' : ''}</span>
          <span class="track-opt-label">${esc(lang.label)}</span>
          ${badge}
        </button>`);
    }
    const qRows = Object.entries(mx)
      .filter(([id, info]) => id !== state.player.serverId && (info.qualities || []).length)
      .map(([id, info]) => ({ id, max: Math.max(...info.qualities), label: EMBED_SERVERS.find((s2) => s2.id === id)?.label || id }))
      .sort((a, b) => b.max - a.max)
      .slice(0, 3);
    if (qRows.length) {
      blocks.push('<div class="track-section-label">Qualidade em outros servidores</div>');
      qRows.forEach((q) => blocks.push(`
        <div class="track-option" style="cursor:default;">
          <span class="track-check"></span>
          <span class="track-opt-label">${esc(q.label)}</span>
          <span class="track-opt-tag">até ${q.max}p</span>
        </div>`));
    }

    list.innerHTML = blocks.join('');

    list.querySelectorAll('[data-audio-native]').forEach((btn) => {
      btn.onclick = async () => {
        const track = state.player.nativeAudioTracks[Number(btn.dataset.audioNative)];
        if (!track) return;
        if (track.engine === 'hls' && state.player.hlsInstance) {
          state.player.hlsInstance.audioTrack = track.index;
          rememberPreferredAudioTrack(state.player.hlsInstance, track.index);
        } else {
          const wcId = getActiveWebviewId();
          if (isElectron && wcId) {
            await window.plasmaBridge.setPlayerAudioTrack(wcId, {
              engine: track.engine,
              index: track.index,
              language: track.language,
              label: track.label,
            });
          }
        }
        state.player.activeAudioKey = `native:${track.engine}:${track.index}`;
        state.player.activeAudioLabel = track.label;
        if (track.language) saveTitleAudioPref(state.player.item, track.language);
        renderAudioPopover();
        toast(`Áudio alterado para ${track.label}`, 'success');
      };
    });

    list.querySelectorAll('[data-audio-preset]').forEach((btn) => {
      btn.onclick = async () => {
        const code = btn.dataset.audioPreset;
        const lang = AUDIO_LANGUAGES.find((l) => l.code === code);
        if (!lang) return;
        state.player.activeAudioKey = `preset:${lang.code}`;
        state.player.activeAudioLabel = lang.short || lang.label;
        localStorage.setItem('plasma_pref_audio', state.player.activeAudioKey);
        localStorage.setItem('plasma_pref_audio_label', state.player.activeAudioLabel);
        renderAudioPopover();

        const hls = state.player.hlsInstance;
        if (state.player.kind === 'native' && hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length) {
          if (lang.code === 'auto') {
            cancelAudioLanguageSearch();
            hls.audioTrack = 0;
            rememberPreferredAudioTrack(hls, 0);
            state.player.activeAudioLabel = hls.audioTracks[0]?.name || 'Original';
            renderAudioPopover();
            toast(`Áudio: ${state.player.activeAudioLabel}`, 'success');
            return;
          }
          const targetIdx = findMatchingHlsAudioTrack(hls, lang.code);
          if (targetIdx >= 0) {
            cancelAudioLanguageSearch();
            hls.audioTrack = targetIdx;
            rememberPreferredAudioTrack(hls, targetIdx);
            state.player.activeAudioKey = `native:hls:${targetIdx}`;
            state.player.activeAudioLabel = hls.audioTracks[targetIdx].name || lang.label;
            saveTitleAudioPref(state.player.item, lang.code);
            renderAudioPopover();
            toast(`Áudio alterado para ${state.player.activeAudioLabel}!`, 'success');
            return;
          }
          // TROCA DIRETA: animes têm servidor dedicado por idioma (áudio muxado no stream)
          const availServerIds = getServersForItem(state.player.item).map((s) => s.id || s);
          const animeHosts = (ANIME_LANG_SERVERS[lang.code] || []).filter((id) => availServerIds.includes(id));
          if (animeHosts.length) {
            cancelAudioLanguageSearch();
            if (animeHosts.includes(state.player.serverId)) {
              state.player.activeAudioKey = `preset:${lang.code}`;
              state.player.activeAudioLabel = lang.short || lang.label;
              saveTitleAudioPref(state.player.item, lang.code);
              renderAudioPopover();
              toast(`Este servidor já toca em ${lang.short} (áudio original do stream)`, 'success');
              return;
            }
            const nextId = animeHosts[0];
            const nextLabel = EMBED_SERVERS.find((s2) => s2.id === nextId)?.label || nextId;
            state.player.serverId = nextId;
            state.player.activeAudioKey = `preset:${lang.code}`;
            state.player.activeAudioLabel = lang.short || lang.label;
            saveTitleAudioPref(state.player.item, lang.code);
            paintPlayerServers(cachedExtraRepos);
            const nextUrl = buildEmbedUrl(nextId, state.player.item, state.player.season, state.player.episode);
            closeModal('audioPopover');
            startHarvestPlayback(nextUrl, { resetTried: true, statusNote: `Trocando para ${nextLabel} (${lang.short})…` });
            return;
          }
          closeModal('audioPopover');
          startAudioLanguageSearch(lang);
          return;
        }

        const wcId = getActiveWebviewId();
        if (isElectron && wcId && lang.code !== 'auto') {
          const res = await window.plasmaBridge.setPlayerAudioTrack(wcId, {
            language: lang.code,
            label: lang.label,
          });
          if (res?.switched) {
            cancelAudioLanguageSearch();
            state.player.activeAudioLabel = res.matchedLabel || lang.label;
            saveTitleAudioPref(state.player.item, lang.code);
            renderAudioPopover();
            toast(`Áudio alterado para ${state.player.activeAudioLabel}!`, 'success');
            return;
          }
          closeModal('audioPopover');
          startAudioLanguageSearch(lang);
        } else if (state.player.kind === 'native' && state.player.nativeVideoEl?.audioTracks?.length > 1) {
          const code2 = lang.code.slice(0, 2).toLowerCase();
          let found = false;
          for (const tr of state.player.nativeVideoEl.audioTracks) {
            const match = String(tr.language || '').toLowerCase().startsWith(code2);
            tr.enabled = match;
            if (match) found = true;
          }
          if (found) {
            cancelAudioLanguageSearch();
            saveTitleAudioPref(state.player.item, lang.code);
            toast(`Idioma de áudio: ${lang.label}`, 'success');
          } else {
            closeModal('audioPopover');
            startAudioLanguageSearch(lang);
          }
        } else {
          closeModal('audioPopover');
          startAudioLanguageSearch(lang);
        }
      };
    });
  }

  // ---------- Fontes Stremio (torrents + streams diretos) ----------
  const TORRENT_LANGS = [
    { v: 'all', label: 'Todos os idiomas' },
    { v: 'pt-BR', label: 'Português (Brasil)' },
    { v: 'pt', label: 'Português' },
    { v: 'en', label: 'Inglês' },
    { v: 'es', label: 'Espanhol' },
    { v: 'ja', label: 'Japonês' },
    { v: 'it', label: 'Italiano' },
    { v: 'fr', label: 'Francês' },
    { v: 'de', label: 'Alemão' },
    { v: 'ko', label: 'Coreano' },
    { v: 'ru', label: 'Russo' },
  ];

  function openTorrentsPopover() {
    const pop = $('torrentsPopover');
    const sel = $('torrentLangSel');
    if (!sel.options.length) {
      TORRENT_LANGS.forEach((l) => {
        const o = document.createElement('option');
        o.value = l.v; o.textContent = l.label;
        sel.appendChild(o);
      });
      sel.value = 'pt-BR';
      sel.onchange = () => {
        const lbl = TORRENT_LANGS.find((l) => l.v === sel.value)?.label || sel.value;
        $('torrentsCurrent').textContent = lbl;
        loadTorrentStreams();
      };
    }
    $('torrentsCurrent').textContent = TORRENT_LANGS.find((l) => l.v === sel.value)?.label || 'Todos';
    openModal('torrentsPopover');
    loadTorrentStreams();
  }

  async function loadTorrentStreams() {
    const item = state.player.item;
    const list = $('torrentsList');
    if (!item?.tmdbId) { list.innerHTML = '<span class="muted">Abra um título primeiro.</span>'; return; }
    const lang = $('torrentLangSel').value;
    list.innerHTML = '<span class="muted">Consultando add-ons…</span>';
    try {
      const q = new URLSearchParams({ type: item.type || 'movie', tmdbId: item.tmdbId, season: state.player.season || 1, episode: state.player.episode || 1, lang });
      const sr = await fetch(`${getApiBase()}/api/stremio/streams?${q}`);
      const d = await sr.json().catch(() => null);
      if (!sr.ok || !d) throw new Error(d?.error || `HTTP ${sr.status}`);
      const rows = d.streams || [];
      if (!rows.length) { list.innerHTML = '<span class="muted">Nenhuma fonte retornada pelos add-ons.</span>'; return; }
      const esc = (t) => String(t || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      list.innerHTML = rows.map((r, i) => {
        const badges = [
          r.quality ? `<span class="track-opt-tag">${esc(r.quality)}</span>` : '',
          typeof r.seeders === 'number' && !r.direct
            ? `<span class="track-opt-tag" style="${r.seeders > 0 ? 'color:#6ee7b7;' : 'opacity:.6;'}">👤 ${r.seeders}</span>`
            : '',
          r.dubbed ? '<span class="track-opt-tag">🎙 DUB</span>' : (r.legendado ? '<span class="track-opt-tag">💬 LEG</span>' : ''),
          (r.langs || []).slice(0, 4).map((l) => `<span class="track-opt-tag">${esc(l)}</span>`).join(''),
          r.size ? `<span class="track-opt-tag">${esc(r.size)}</span>` : '',
          r.multi ? '<span class="track-opt-tag">MULTI</span>' : '',
        ].filter(Boolean).join(' ');
        const actions = [
          (r.direct || r.magnet) ? `<button class="btn btn-accent btn-sm" data-tplay="${i}">▶ Tocar</button>` : '',
          r.magnet ? `<button class="btn btn-glass btn-sm" data-tcopy="${i}">📋 Magnet</button>` : '',
        ].filter(Boolean).join(' ');
        return `<div class="track-option" style="display:flex; justify-content:space-between; gap:10px; align-items:center; padding:9px 10px;">
          <div style="min-width:0;">
            <div class="track-opt-label" style="white-space:normal;" title="${esc(r.title)}">${esc(r.title)}</div>
            <div style="margin-top:4px;">${badges} <span class="muted" style="font-size:.7rem;">· ${esc(r.addon)}</span></div>
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0;">${actions}</div>
        </div>`;
      }).join('');
      state.player.torrentRows = rows;
      list.querySelectorAll('[data-tplay]').forEach((b) => {
        b.onclick = () => {
          const row = state.player.torrentRows[Number(b.dataset.tplay)];
          if (!row) return;
          if (row.direct && !row.magnet) {
            playHarvestedM3u8({ url: row.direct, referer: '' }, '');
            closeModal('torrentsPopover');
            return;
          }
          playTorrentStream(row, b);
        };
      });
      list.querySelectorAll('[data-tcopy]').forEach((b) => {
        b.onclick = async () => {
          const row = state.player.torrentRows[Number(b.dataset.tcopy)];
          try { await navigator.clipboard.writeText(row.magnet); toast('Magnet copiado! Cole no seu cliente de torrent.', 'success'); }
          catch { toast('Não consegui copiar — veja o console.', 'error'); console.log(row.magnet); }
        };
      });
    } catch (e) {
      list.innerHTML = `<span class="muted err">Erro: ${esc(e.message)}</span>`;
    }
  }

  // Streaming progressivo via motor local (webtorrent): escolheu o torrent -> toca enquanto baixa
  async function playTorrentStream(row, btn) {
    const magnet = String(row?.magnet || '').trim();
    if (!magnet) return;
    const wasLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ conectando…';
    try {
      const r0 = await fetch(`${getApiBase()}/api/torrent/play`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ magnet }) });
      const j0 = await r0.json().catch(() => null);
      if (!j0?.ok) throw new Error(j0?.error || 'motor não iniciou o torrent');
      state.player.torrentActive = true;
      const t0 = Date.now();
      let lastPct = -1;
      while (Date.now() - t0 < 180000) {
        await new Promise((res) => setTimeout(res, 2000));
        let st = null;
        try { st = await (await fetch(`${getApiBase()}/api/torrent/status`)).json(); } catch { continue; }
        if (!st?.ok) throw new Error('motor de torrent offline');
        if (!st.active) throw new Error('torrent não está mais ativo');
        if (st.error) throw new Error(st.error);
        const pct = Math.round((st.progress || 0) * 100);
        const speedMb = ((st.downloadSpeed || 0) / 1e6).toFixed(1);
        const label = `⏳ ${pct}% · ${st.numPeers || 0} peers · ${speedMb} MB/s`;
        if (label !== lastPct) { btn.textContent = label; lastPct = label; }
        if (st.ready && st.picked != null && (st.downloaded || 0) > 3_000_000) {
          closeModal('torrentsPopover');
          // Legendas que vêm DENTRO do torrent (.srt/.vtt) — pt-BR primeiro
          const base = `http://127.0.0.1:${st.port || 7017}`;
          const subFiles = (st.files || [])
            .filter((f) => /\.(srt|vtt)$/i.test(f.name || ''))
            .map((f) => ({ url: `${base}/file/${f.index}`, label: (f.name || '').replace(/\.(srt|vtt)$/i, '') }))
            .sort((x, y) => (Number(/pt|br|por/i.test(y.label)) - Number(/pt|br|por/i.test(x.label))))
            .slice(0, 6);
          playNativeVideoUrl(`${base}/file/${st.picked}`, subFiles);
          state.player.torrentActive = true;
          toast(`Streaming: ${st.name || st.pickedName || 'torrent'} (${pct}%${subFiles.length ? ` · ${subFiles.length} legenda(s) inclusas` : ''})`, 'success');
          return;
        }
      }
      throw new Error('tempo esgotado esperando peers');
    } catch (e) {
      btn.disabled = false;
      btn.textContent = wasLabel;
      toast(`Torrent: ${e.message}`, 'error');
    }
  }

  function renderCaptionsPopover() {
    const list = $('captionsPopoverList');
    const curLabel = state.player.activeSubLabel || 'Off';
    $('captionsPopoverCurrent').textContent = curLabel;
    syncSubDelayUI();

    const blocks = [];
    const isOff = state.player.activeSubKey === 'off';
    blocks.push(`
      <button type="button" class="track-option ${isOff ? 'active' : ''}" data-sub-off="1">
        <span class="track-check">${isOff ? '✓' : ''}</span>
        <span class="track-opt-label">Off</span>
      </button>`);

    if (state.player.nativeTextTracks.length) {
      blocks.push('<div class="track-section-label">Legendas do player</div>');
      state.player.nativeTextTracks.forEach((t, i) => {
        const key = `native:${t.engine}:${t.index}`;
        const active = state.player.activeSubKey === key;
        blocks.push(`
          <button type="button" class="track-option ${active ? 'active' : ''}" data-sub-native="${i}">
            <span class="track-check">${active ? '✓' : ''}</span>
            <span class="track-opt-label">${esc(t.label)}</span>
            <span class="track-opt-tag">Player</span>
          </button>`);
      });
    }

    if (state.player.loadingExtSubs) {
      blocks.push('<div class="track-section-label">Carregando legendas...</div>');
    } else if (state.player.externalSubtitles.length) {
      blocks.push('<div class="track-section-label">Legendas disponíveis</div>');
      state.player.externalSubtitles.forEach((s, i) => {
        const key = `ext:${s.id}`;
        const active = state.player.activeSubKey === key;
        blocks.push(`
          <button type="button" class="track-option ${active ? 'active' : ''}" data-sub-ext="${i}">
            <span class="track-check">${active ? '✓' : ''}</span>
            <span class="track-opt-label">${esc(s.label)}</span>
          </button>`);
      });
    } else if (state.player.item?.tmdbId) {
      blocks.push('<div class="muted small" style="padding:8px 12px 4px; line-height:1.4;">Nenhuma legenda carregada ainda.</div>');
      blocks.push('<button type="button" class="track-option" data-sub-reload="1"><span class="track-check">↻</span><span class="track-opt-label">Buscar legendas novamente</span></button>');
    }

    list.innerHTML = blocks.join('');

    list.querySelector('[data-sub-reload]')?.addEventListener('click', () => {
      loadExternalSubtitlesForCurrentItem();
    });

    list.querySelector('[data-sub-off]').onclick = async () => {
      state.player.activeSubKey = 'off';
      state.player.activeSubLabel = 'Off';
      state.player.activeSubVtt = '';
      state.player.activeSubUrl = '';
      state.player.activeSubLang = 'off';
      localStorage.setItem('plasma_pref_sub_lang', 'off');
      const wcId = getActiveWebviewId();
      if (state.player.hlsInstance && typeof state.player.hlsInstance.subtitleTrack === 'number') {
        state.player.hlsInstance.subtitleTrack = -1;
      }
      if (isElectron && wcId) await window.plasmaBridge.setPlayerSubtitleTrack(wcId, { mode: 'off' });
      else if (state.player.kind === 'native') applyVttToNativeVideo('');
      renderCaptionsPopover();
      closeModal('captionsPopover');
      toast('Legendas desativadas.');
    };

    list.querySelectorAll('[data-sub-native]').forEach((btn) => {
      btn.onclick = async () => {
        const track = state.player.nativeTextTracks[Number(btn.dataset.subNative)];
        if (!track) return;
        if (track.engine === 'hls' && state.player.hlsInstance) {
          state.player.hlsInstance.subtitleTrack = track.index;
          state.player.activeSubKey = `native:hls:${track.index}`;
          state.player.activeSubLabel = track.label;
          renderCaptionsPopover();
          closeModal('captionsPopover');
          toast(`Legenda: ${track.label}`, 'success');
          return;
        }
        const wcId = getActiveWebviewId();
        if (isElectron && wcId) {
          await window.plasmaBridge.setPlayerSubtitleTrack(wcId, {
            mode: 'native',
            engine: track.engine,
            index: track.index,
            label: track.label,
            language: track.language,
          });
        }
        state.player.activeSubKey = `native:${track.engine}:${track.index}`;
        state.player.activeSubLabel = track.label;
        state.player.activeSubVtt = '';
        if (track.language) {
          state.player.activeSubLang = track.language;
          localStorage.setItem('plasma_pref_sub_lang', track.language);
        }
        renderCaptionsPopover();
        toast(`Legenda ativada: ${track.label}`, 'success');
      };
    });

    list.querySelectorAll('[data-sub-ext]').forEach((btn) => {
      btn.onclick = async () => {
        const sub = state.player.externalSubtitles[Number(btn.dataset.subExt)];
        if (!sub) return;
        toast(`Carregando legenda ${sub.label}...`);
        try {
          let vttText = '';
          if (window.plasmaCloud?.enabled) {
            vttText = await window.plasmaCloud.fetchSubtitleVtt(sub.url);
          } else {
            const res = await fetch(`${getApiBase()}/api/online/subtitle-vtt?url=${encodeURIComponent(sub.url)}`);
            if (!res.ok) throw new Error('Falha ao baixar legenda.');
            vttText = await res.text();
          }
          state.player.activeSubKey = `ext:${sub.id}`;
          state.player.activeSubLabel = sub.label;
          state.player.activeSubVtt = vttText;
          state.player.activeSubEpisodeKey = `${state.player.item?.tmdbId}:${state.player.season || 1}:${state.player.episode || 1}`;
          state.player.pendingSubLang = String(sub.code || '').toLowerCase() || 'pt';
          state.player.activeSubUrl = sub.url;
          state.player.activeSubLang = sub.code || 'pt';
          localStorage.setItem('plasma_pref_sub_lang', state.player.activeSubLang);

          const wcId = getActiveWebviewId();
          if (isElectron && wcId) {
            const applied = await window.plasmaBridge.setPlayerSubtitleTrack(wcId, {
              mode: 'external',
              label: sub.label,
              language: sub.code || 'pt',
              vttText,
              delaySec: state.player.subDelay,
              cueStyle: state.prefs.subStyle,
            });
            renderCaptionsPopover();
            closeModal('captionsPopover');
            toast(applied?.ok ? `Legenda ${sub.label} ativada!` : `Legenda ${sub.label} pronta.`, 'success');
          } else if (state.player.kind === 'native') {
            applyVttToNativeVideo(vttText, sub.label, sub.code || 'pt');
            renderCaptionsPopover();
            closeModal('captionsPopover');
            toast(`Legenda ${sub.label} ativada!`, 'success');
          } else {
            // No Android APK / Web: aplica legenda automaticamente recarregando o embed com parâmetro de idioma (ou sub_file no Vidlink)
            renderCaptionsPopover();
            closeModal('captionsPopover');
            const target = buildEmbedUrl(state.player.serverId, state.player.item, state.player.season, state.player.episode);
            navigatePlayerTo(target);
            toast(`Legenda ${sub.label} solicitada no servidor! (Dica: Vidsrc, Vidfast e Vidlink aplicam automático)`, 'success');
          }
        } catch (err) {
          toast(err.message);
        }
      };
    });
  }

  async function reapplyExternalSubDelay() {
    syncSubDelayUI();
    const d = Number(state.player.subDelay || 0);
    const dir = d < 0 ? 'adiantada' : d > 0 ? 'atrasada' : 'original';
    const lbl = `${d >= 0 ? '+' : ''}${d.toFixed(1)}s (${dir})`;
    if (state.player.kind === 'native' && state.player.nativeVideoEl) {
      if (state.player.activeSubVtt) {
        applyVttToNativeVideo(state.player.activeSubVtt, state.player.activeSubLabel, state.player.activeSubLang, d);
        toast(`Legenda: ${lbl}`, 'success');
        return;
      }
      // Faixa embutida (HLS / Archive sem activeSubVtt): desloca cues in-place com snapshot
      const shifted = shiftNativeTrackCuesInPlace(state.player.nativeVideoEl, d);
      if (shifted > 0) {
        toast(`Legenda: ${lbl} · ${shifted} falas`, 'success');
        return;
      }
      toast(`Legenda: ${lbl} (nenhuma legenda ativa)`, 'info');
      return;
    }
    if (!state.player.activeSubVtt || !isElectron) return;
    const wcId = getActiveWebviewId();
    if (!wcId) return;
    await window.plasmaBridge.setPlayerSubtitleTrack(wcId, {
      mode: 'external',
      label: state.player.activeSubLabel,
      language: state.player.activeSubLang,
      vttText: state.player.activeSubVtt,
      delaySec: d,
      cueStyle: state.prefs.subStyle,
    });
    toast(`Legenda: ${lbl}`, 'success');
  }

  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (!b) return '';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let v = b;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return `${v.toFixed(i >= 2 ? 1 : 0)} ${u[i]}`;
  }

  function isTitleHidden(item) {
    if (!item || !item.tmdbId) return false;
    return state.flags.hidden.some((f) => Number(f.tmdbId) === Number(item.tmdbId) && f.type === item.type);
  }

  function isTitleWatched(item) {
    if (!item || !item.tmdbId) return false;
    return state.flags.watched.some((f) => Number(f.tmdbId) === Number(item.tmdbId) && f.type === item.type);
  }

  async function toggleTitleFlag(item, flag) {
    if (!item || !item.tmdbId) return;
    try {
      const res = await api('/api/online/flags/toggle', {
        method: 'POST',
        body: { tmdbId: item.tmdbId, type: item.type, flag, title: item.title, poster: item.poster },
      });
      state.flags = await api('/api/online/flags');
      toast(
        flag === 'hidden'
          ? res.active ? 'Título ocultado deste perfil.' : 'Título restaurado.'
          : res.active ? 'Marcado como já visto!' : 'Removido de já vistos.',
        'success'
      );
      if (flag === 'hidden') renderCurrentView();
      updatePlayerWatchedBtn();
    } catch (err) {
      toast(err.message);
    }
  }

  function updatePlayerWatchedBtn() {
    const btn = $('btnPlayerWatched');
    if (!state.player.item || !state.player.item.tmdbId) {
      btn.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    btn.textContent = isTitleWatched(state.player.item) ? '✓ Já visto' : 'Marcar visto';
  }

  async function seekActivePlayer(deltaSec, absoluteSec = null) {
    if (state.player.kind === 'native' && state.player.nativeVideoEl) {
      const v = state.player.nativeVideoEl;
      const target = absoluteSec !== null ? absoluteSec : (v.currentTime || 0) + deltaSec;
      v.currentTime = Math.max(0, v.duration ? Math.min(v.duration - 0.5, target) : target);
      return;
    }
    if (isElectron && state.player.open) {
      const wcId = getActiveWebviewId();
      if (wcId) await window.plasmaBridge.seekPlayerBy(wcId, deltaSec, absoluteSec);
    }
  }

  function hexToRgbaCss(hex, alpha) {
    const c = String(hex || '#000000').replace('#', '');
    const r = parseInt(c.slice(0, 2) || '0', 16) || 0;
    const g = parseInt(c.slice(2, 4) || '0', 16) || 0;
    const b = parseInt(c.slice(4, 6) || '0', 16) || 0;
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, Number(alpha ?? 0.72)))})`;
  }

  // Estilo de legenda aplicado aos <track> nativos (video::cue) — v94; a definição se
  // perdeu num patch e o selectProfile morria com ReferenceError ANTES do renderCurrentView
  // (Home vazia no boot até trocar de aba e voltar).
  function applySubLinePosition(video, bottomPct = 4) {
    if (!video || !video.textTracks) return;
    const bp = Math.max(0, Math.min(85, Number(bottomPct ?? 4)));
    const lineVal = Math.max(5, Math.min(96, 94 - bp));
    for (let i = 0; i < video.textTracks.length; i++) {
      const track = video.textTracks[i];
      if (!track || track.mode !== 'showing' || !track.cues || !track.cues.length) continue;
      let changed = false;
      for (const cue of Array.from(track.cues)) {
        try {
          if (cue.snapToLines !== false || cue.line !== lineVal) {
            cue.snapToLines = false;
            cue.line = lineVal;
            changed = true;
          }
        } catch {}
      }
      if (changed) {
        track.mode = 'hidden';
        track.mode = 'showing';
      }
    }
  }

  function applySubStyleCSS() {
    try {
      const s = state.prefs.subStyle || {};
      let el = document.getElementById('plasmaSubStyleCue');
      if (!el) {
        el = document.createElement('style');
        el.id = 'plasmaSubStyleCue';
        document.head.appendChild(el);
      }
      el.textContent = `video::cue { font-size: ${Number(s.fontSize || 1.05).toFixed(2)}em; font-family: ${s.fontFamily || 'Inter, -apple-system, sans-serif'}; color: ${hexToRgbaCss(s.color || '#ffffff', s.textOpacity ?? 1)}; background-color: ${hexToRgbaCss(s.bgColor || '#000000', s.bgOpacity ?? 0.72)}; text-shadow: 0 2px 6px rgba(0,0,0,0.9); }`;
      if (state.player.kind === 'native' && state.player.nativeVideoEl) {
        applySubLinePosition(state.player.nativeVideoEl, s.bottomPct ?? 4);
      }
    } catch {}
  }

  function syncAllSubStyleInputs() {
    const s = state.prefs.subStyle || {};
    const vals = {
      fontSize: Number(s.fontSize || 1.05),
      fontFamily: s.fontFamily || 'Inter, -apple-system, sans-serif',
      color: s.color || '#ffffff',
      textOpacity: Number(s.textOpacity ?? 1),
      bgColor: s.bgColor || '#000000',
      bgOpacity: Number(s.bgOpacity ?? 0.72),
      bottomPct: Math.max(0, Math.min(85, Number(s.bottomPct ?? 4))),
    };
    const pairs = [
      ['subSizeRange', vals.fontSize], ['pSubSizeRange', vals.fontSize],
      ['subFontSelect', vals.fontFamily], ['pSubFontSelect', vals.fontFamily],
      ['subColorInput', vals.color], ['pSubColorInput', vals.color],
      ['subTextOpRange', vals.textOpacity], ['pSubTextOpRange', vals.textOpacity],
      ['subBgColorInput', vals.bgColor], ['pSubBgColorInput', vals.bgColor],
      ['subBgOpRange', vals.bgOpacity], ['pSubBgOpRange', vals.bgOpacity],
      ['subBottomRange', vals.bottomPct], ['pSubBottomRange', vals.bottomPct],
    ];
    for (const [id, v] of pairs) {
      const el = $(id);
      if (el) el.value = v;
    }
    updateSubPreviewUI();
  }

  function updateSubPreviewUI() {
    const s = state.prefs.subStyle || {};
    const bp = Math.max(0, Math.min(85, Number(s.bottomPct ?? 4)));
    const setText = (id, t) => { const el = $(id); if (el) el.textContent = t; };
    setText('subSizeVal', `${Number(s.fontSize || 1.05).toFixed(2)}x`);
    setText('subTextOpVal', `${Math.round(Number(s.textOpacity ?? 1) * 100)}%`);
    setText('subBgOpVal', `${Math.round(Number(s.bgOpacity ?? 0.72) * 100)}%`);
    setText('subBottomVal', `${bp}%`);
    setText('pSubSizeVal', `${Number(s.fontSize || 1.05).toFixed(2)}x`);
    setText('pSubTextOpVal', `${Math.round(Number(s.textOpacity ?? 1) * 100)}%`);
    setText('pSubBgOpVal', `${Math.round(Number(s.bgOpacity ?? 0.72) * 100)}%`);
    setText('pSubBottomVal', `${bp}%`);
    for (const id of ['subPreviewText', 'pSubPreviewText']) {
      const txt = $(id);
      if (!txt) continue;
      txt.style.fontSize = `${Number(s.fontSize || 1.05)}em`;
      txt.style.fontFamily = s.fontFamily || 'Inter, -apple-system, sans-serif';
      txt.style.color = hexToRgbaCss(s.color || '#ffffff', s.textOpacity ?? 1);
      txt.style.backgroundColor = hexToRgbaCss(s.bgColor || '#000000', s.bgOpacity ?? 0.72);
      if (id === 'pSubPreviewText') txt.style.marginBottom = `${Math.round(bp * 0.45)}px`;
    }
  }

  async function openInfoPreviewModal(item) {
    if (!item) return;
    const content = $('infoPreviewContent');
    content.innerHTML = '<div class="muted small">Carregando ficha técnica...</div>';
    openModal('infoPreviewModal');
    let details = item;
    if (item.tmdbId) {
      try {
        details = await api(`/api/online/details?type=${encodeURIComponent(item.type || 'movie')}&tmdbId=${item.tmdbId}`);
      } catch {}
    }
    const runtimeStr = details.runtime
      ? details.runtime >= 60
        ? `${Math.floor(details.runtime / 60)}h ${String(details.runtime % 60).padStart(2, '0')}m`
        : `${details.runtime} min`
      : '';
    content.innerHTML = `
      <div class="media-info-top">
        ${details.poster ? `<img class="media-info-poster" src="${esc(details.poster)}" alt="${esc(details.title)}" />` : ''}
        <div class="media-info-main">
          <div class="media-info-title-row"><h3>${esc(details.title)}</h3></div>
          ${details.tagline ? `<div class="media-info-tagline">"${esc(details.tagline)}"</div>` : ''}
          <div class="media-stars-row">
            ${details.rating > 0 ? `<span class="stars-visual">${renderStars(details.rating)}</span> <strong>${Number(details.rating).toFixed(1)}/10</strong>` : ''}
            ${details.year ? `<span class="muted">• ${esc(details.year)}</span>` : ''}
            ${runtimeStr ? `<span class="muted">• ${esc(runtimeStr)}</span>` : ''}
          </div>
          <div class="media-genres">
            ${(details.genres || []).map((g) => `<span class="pill-tag">${esc(g)}</span>`).join('')}
            <span class="pill-tag">CC · OpenSubtitles</span>
          </div>
          <p class="media-synopsis">${esc(details.overview || 'Sem sinopse disponível.')}</p>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:14px;">
            <button type="button" id="btnPreviewPlayNow" class="btn btn-accent">▶ Assistir Agora</button>
            ${item.tmdbId ? `<button type="button" id="btnPreviewWatchlist" class="btn btn-glass">${isInWatchlist(item) ? '✓ Na Lista' : '+ Minha Lista'}</button>` : ''}
            ${item.tmdbId ? `<button type="button" id="btnPreviewHide" class="btn btn-danger btn-sm">🙈 Ocultar</button>` : ''}
          </div>
        </div>
      </div>
      ${
        (details.cast || []).length
          ? `<div class="cast-section" style="margin-top:16px;"><h4>Elenco Principal</h4><div class="cast-strip">
              ${details.cast.slice(0, 10).map((p) => `<div class="cast-card">${p.photo ? `<img class="cast-avatar" src="${esc(p.photo)}" alt="${esc(p.name)}" />` : '<div class="cast-avatar">🎭</div>'}<span class="cast-name">${esc(p.name)}</span></div>`).join('')}
            </div></div>`
          : ''
      }
    `;
    $('btnPreviewPlayNow').onclick = () => {
      closeModal('infoPreviewModal');
      openOnlinePlayer(item);
    };
    const wlBtn = $('btnPreviewWatchlist');
    if (wlBtn) wlBtn.onclick = () => { toggleWatchlist(item); closeModal('infoPreviewModal'); };
    const hideBtn = $('btnPreviewHide');
    if (hideBtn) hideBtn.onclick = () => { toggleTitleFlag(item, 'hidden'); closeModal('infoPreviewModal'); };
  }

  // ---------- Informações da Mídia abaixo do Player (Sinopse, Elenco, Estrelas) ----------
  function renderMediaInfoBox(d) {
    const box = $('playerMediaInfo');
    if (!d) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');

    const runtimeStr = d.runtime
      ? d.runtime >= 60
        ? `${Math.floor(d.runtime / 60)}h ${String(d.runtime % 60).padStart(2, '0')}m`
        : `${d.runtime} min`
      : '';
    const tvMeta =
      d.type === 'tv' && d.seasonsCount
        ? `${d.seasonsCount} temp. · ${d.episodesCount || 0} ep.`
        : '';

    const dirHtml = (d.directors || []).length
      ? `<div class="media-directors"><strong>${d.type === 'tv' ? 'Criação' : 'Direção'}:</strong> ${d.directors
          .map((dir) =>
            dir.id
              ? `<button type="button" class="person-link-btn" data-person-id="${dir.id}" data-person-name="${esc(dir.name)}">${esc(dir.name)}</button>`
              : esc(dir.name || dir)
          )
          .join(', ')}</div>`
      : d.creator
        ? `<div class="media-directors"><strong>Origem / Autor:</strong> ${esc(d.creator)}</div>`
        : '';

    const castHtml = (d.cast || []).length
      ? `
        <div class="cast-section">
          <h4>Elenco Principal</h4>
          <div class="cast-strip">
            ${d.cast
              .map(
                (p) => `
                <button type="button" class="cast-card" data-person-id="${p.id}" data-person-name="${esc(p.name)}" title="Ver filmografia de ${esc(p.name)}">
                  ${p.photo ? `<img class="cast-avatar" src="${esc(p.photo)}" loading="lazy" alt="${esc(p.name)}" />` : '<div class="cast-avatar">🎭</div>'}
                  <span class="cast-name">${esc(p.name)}</span>
                  ${p.character ? `<span class="cast-role">${esc(p.character)}</span>` : ''}
                </button>`
              )
              .join('')}
          </div>
        </div>`
      : '';

    const relatedList = (d.related || []).filter((it) => !isTitleHidden(it)).slice(0, 18);
    const relatedHtml = relatedList.length
      ? `
        <div class="related-section">
          <div class="related-head">
            <h4>Relacionados${d.collection?.name ? ` · <span class="muted">${esc(d.collection.name)}</span>` : ''}</h4>
          </div>
          <div class="related-strip">
            ${relatedList
              .map((it, idx) => {
                const reason = it.relatedReason ? `<span class="related-badge">${esc(it.relatedReason)}</span>` : '';
                const yr = String(it.year || '').slice(0, 4);
                return `
                  <button type="button" class="related-card" data-related-idx="${idx}" title="${esc(it.title)}">
                    <div class="related-poster-wrap">
                      ${it.poster ? `<img class="related-poster" src="${esc(it.poster)}" loading="lazy" alt="${esc(it.title)}" />` : '<div class="related-poster related-poster-empty">🎬</div>'}
                      ${reason}
                    </div>
                    <span class="related-title">${esc(it.title)}</span>
                    ${yr || it.rating ? `<span class="related-meta">${esc(yr)}${it.rating ? `${yr ? ' · ' : ''}★ ${Number(it.rating).toFixed(1)}` : ''}</span>` : ''}
                  </button>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

    box.innerHTML = `
      <div class="media-info-top">
        ${d.poster ? `<img class="media-info-poster" src="${esc(d.poster)}" alt="${esc(d.title)}" />` : ''}
        <div class="media-info-main">
          <div class="media-info-title-row">
            <h3>${esc(d.title)}</h3>
            ${d.originalTitle && d.originalTitle !== d.title ? `<span class="muted small">(${esc(d.originalTitle)})</span>` : ''}
          </div>
          ${d.tagline ? `<div class="media-info-tagline">"${esc(d.tagline)}"</div>` : ''}
          <div class="media-stars-row">
            ${
              d.rating > 0
                ? `<span class="stars-visual" title="${Number(d.rating).toFixed(1)} / 10">${renderStars(d.rating)}</span>
                   <strong>${Number(d.rating).toFixed(1)} / 10</strong>
                   ${d.voteCount ? `<span class="muted">(${formatNumber(d.voteCount)} votos)</span>` : ''}`
                : ''
            }
            ${d.year ? `<span class="muted">• ${esc(d.year)}</span>` : ''}
            ${runtimeStr ? `<span class="muted">• ${esc(runtimeStr)}</span>` : ''}
            ${tvMeta ? `<span class="muted">• ${esc(tvMeta)}</span>` : ''}
          </div>
          ${
            d.tmdbId
              ? `<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:10px;">
                  <button type="button" class="btn btn-glass btn-sm" id="btnInfoFav">${isInFavorites(d) ? '❤️ Favorito' : '🤍 Favoritar'}</button>
                  <button type="button" class="btn btn-glass btn-sm" id="btnInfoWaitlist">${isInWaitlist(d) ? '🔔 Na Lista de Espera' : '🔔 Lista de Espera'}</button>
                  <button type="button" class="btn btn-glass btn-sm" id="btnInfoHide" title="Remove das recomendações deste perfil">${isTitleHidden(d) ? '👁️ Mostrar novamente' : '🚫 Não tenho interesse'}</button>
                  <label class="user-rating-box" title="Sua nota pessoal de 0.0 a 5.0 (aceita decimais como 4.5 ou 4.9)">
                    <span>⭐ Sua nota (0–5):</span>
                    <input id="inputUserRating" type="number" min="0" max="5" step="0.1" value="${getUserRatingFor(d) || ''}" placeholder="4.5" />
                    <button type="button" class="track-foot-btn" id="btnSaveUserRating">Salvar</button>
                  </label>
                </div>`
              : ''
          }
          ${
            (d.genres || []).length
              ? `<div class="media-genres">${d.genres.map((g) => `<span class="pill-tag">${esc(g)}</span>`).join('')}</div>`
              : ''
          }
          <p class="media-synopsis">${esc(d.overview || 'Sem sinopse disponível em português.')}</p>
          ${dirHtml}
        </div>
      </div>
      ${castHtml}
      ${relatedHtml}
    `;

    const favBtn = $('btnInfoFav');
    if (favBtn) favBtn.onclick = async () => { await toggleFavorite(d); refreshRecommendationsBackground(); };
    const waitBtn = $('btnInfoWaitlist');
    if (waitBtn) waitBtn.onclick = () => toggleWaitlist(d);
    const hideBtn = $('btnInfoHide');
    if (hideBtn) {
      hideBtn.onclick = async () => {
        await toggleTitleFlag(d, 'hidden');
        hideBtn.textContent = isTitleHidden(d) ? '👁️ Mostrar novamente' : '🚫 Não tenho interesse';
        refreshRecommendationsBackground();
      };
    }
    const rateBtn = $('btnSaveUserRating');
    if (rateBtn) {
      rateBtn.onclick = async () => {
        const score = Number($('inputUserRating').value);
        if (!Number.isFinite(score) || score < 0 || score > 5) return toast('Digite uma nota entre 0 e 5.');
        await saveUserRating(d, score);
        refreshRecommendationsBackground();
      };
    }

    box.querySelectorAll('[data-related-idx]').forEach((btn) => {
      btn.onclick = () => {
        const pick = relatedList[Number(btn.dataset.relatedIdx)];
        if (pick) openOnlinePlayer(pick);
      };
    });

    box.querySelectorAll('[data-person-id]').forEach((btn) => {
      btn.onclick = () => {
        const pid = Number(btn.dataset.personId);
        const pname = btn.dataset.personName || '';
        if (pid) openPersonFilmography(pid, pname);
      };
    });
  }

  const mediaDetailsCache = new Map(); // key -> { ts, data }
  const anilistRelatedCache = new Map(); // anilistId -> { ts, items }
  const DETAILS_CACHE_TTL_MS = 60 * 60 * 1000;

  async function refreshRecommendationsBackground() {
    try {
      const recs = await api('/api/online/recommendations');
      if (recs && (Array.isArray(recs.results) || Array.isArray(recs.shelves))) {
        state.recommendations = recs;
      }
    } catch {}
  }

  async function fetchAniListRelated(anilistId) {
    const id = Number(anilistId);
    if (!id) return [];
    const hit = anilistRelatedCache.get(id);
    if (hit && Date.now() - hit.ts < DETAILS_CACHE_TTL_MS) return hit.items;
    const REL_LABEL = {
      SEQUEL: 'Sequência',
      PREQUEL: 'Prequel',
      SIDE_STORY: 'História paralela',
      SPIN_OFF: 'Spin-off',
      PARENT: 'Principal',
    };
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: `query ($id: Int) {
            Media(id: $id, type: ANIME, isAdult: false) {
              relations {
                edges {
                  relationType
                  node {
                    id type format isAdult seasonYear startDate { year } averageScore
                    title { romaji english native }
                    coverImage { extraLarge large }
                  }
                }
              }
              recommendations(page: 1, perPage: 10, sort: RATING_DESC) {
                nodes {
                  mediaRecommendation {
                    id type format isAdult seasonYear startDate { year } averageScore
                    title { romaji english native }
                    coverImage { extraLarge large }
                  }
                }
              }
            }
          }`,
          variables: { id },
        }),
      });
      if (!res.ok) return [];
      const json = await res.json();
      const media = json?.data?.Media;
      if (!media) return [];
      const out = [];
      const seen = new Set([id]);
      const pushNode = (n, reason) => {
        if (!n || !n.id || n.type !== 'ANIME' || n.isAdult || seen.has(Number(n.id))) return;
        const poster = n.coverImage?.extraLarge || n.coverImage?.large || '';
        if (!poster) return;
        seen.add(Number(n.id));
        out.push({
          source: 'anilist',
          anilistId: Number(n.id),
          tmdbId: 0,
          type: n.format === 'MOVIE' ? 'movie' : 'tv',
          title: n.title?.english || n.title?.romaji || n.title?.native || '',
          originalTitle: n.title?.native || n.title?.romaji || '',
          year: String(n.seasonYear || n.startDate?.year || ''),
          poster,
          rating: n.averageScore ? Number((n.averageScore / 10).toFixed(1)) : 0,
          isAnime: true,
          relatedReason: reason,
        });
      };
      for (const e of media.relations?.edges || []) {
        const lbl = REL_LABEL[e?.relationType];
        if (lbl) pushNode(e.node, lbl);
      }
      for (const node of media.recommendations?.nodes || []) {
        pushNode(node?.mediaRecommendation, 'AniList');
      }
      anilistRelatedCache.set(id, { ts: Date.now(), items: out.slice(0, 14) });
      return out.slice(0, 14);
    } catch {
      return [];
    }
  }

  async function loadMediaDetailsForItem(item) {
    if (!item) return renderMediaInfoBox(null);
    // Exibe dados básicos imediatamente enquanto busca detalhes + elenco + relacionados
    renderMediaInfoBox({
      title: item.title,
      year: String(item.year || '').slice(0, 4),
      rating: item.rating || 0,
      overview: item.overview || '',
      poster: item.poster || '',
      creator: item.creator || '',
      type: item.type || 'movie',
    });

    if (!item.tmdbId) return;
    const dKey = `${item.type || 'movie'}:${item.tmdbId}`;
    try {
      let full = null;
      const cached = mediaDetailsCache.get(dKey);
      if (cached && Date.now() - cached.ts < DETAILS_CACHE_TTL_MS) {
        full = { ...cached.data };
      } else {
        full = await api(`/api/online/details?type=${encodeURIComponent(item.type || 'movie')}&tmdbId=${item.tmdbId}`);
        if (full && full.tmdbId) {
          mediaDetailsCache.set(dKey, { ts: Date.now(), data: full });
          if (mediaDetailsCache.size > 60) {
            const oldest = mediaDetailsCache.keys().next().value;
            if (oldest !== undefined) mediaDetailsCache.delete(oldest);
          }
        }
      }
      if (state.player.open && state.player.item?.tmdbId === item.tmdbId) {
        if (full.originalTitle && !item.originalTitle) item.originalTitle = full.originalTitle;
        if (full.runtime && !item.runtime) item.runtime = Number(full.runtime || 0);
        if (full.year && !item.year) item.year = String(full.year);
        renderMediaInfoBox(full);
        if (!Number(item.anilistId) && Array.isArray(full.genreIds) && full.genreIds.includes(16) && ['ja', 'ko', 'zh'].includes(full.originalLanguage)) {
          item.isAnime = true;
          item.originalLanguage = full.originalLanguage;
          await resolveTmdbAnimeToAniList(item);
          if (state.player.open && state.player.item?.tmdbId === item.tmdbId && Number(item.anilistId) > 0) {
            paintPlayerServers(cachedExtraRepos);
          }
        }
        // Para animes, mescla relações/sequências e recomendações do AniList na frente dos relacionados do TMDB
        if (Number(item.anilistId) > 0) {
          const aniRel = await fetchAniListRelated(item.anilistId);
          if (aniRel.length && state.player.open && state.player.item?.tmdbId === item.tmdbId) {
            const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const existingTitles = new Set(aniRel.map((x) => norm(x.title)));
            const merged = [...aniRel, ...(full.related || []).filter((x) => !existingTitles.has(norm(x.title)))].slice(0, 18);
            renderMediaInfoBox({ ...full, related: merged });
          }
        }
      }
    } catch {}
  }

  // ---------- Servers (Oculto no botão "Servidores ▾" — inclui Archive + Repositórios!) ----------
  function isInFavorites(item) {
    if (!item || !item.tmdbId) return false;
    return (state.favorites || []).some((f) => Number(f.tmdbId) === Number(item.tmdbId) && f.type === item.type);
  }

  function isInWaitlist(item) {
    if (!item || !item.tmdbId) return false;
    return (state.waitlist || []).some((w) => Number(w.tmdbId) === Number(item.tmdbId) && w.type === item.type);
  }

  function getUserRatingFor(item) {
    if (!item || !item.tmdbId) return '';
    const found = (state.userRatings || []).find((r) => Number(r.tmdbId) === Number(item.tmdbId) && r.type === item.type);
    return found ? Number(found.score).toFixed(1) : '';
  }

  async function toggleFavorite(item) {
    if (!item || !item.tmdbId) return;
    const res = await api('/api/online/favorites/toggle', { method: 'POST', body: item });
    state.favorites = await api('/api/online/favorites');
    const b = $('btnInfoFav');
    if (b) b.textContent = res.active ? '❤️ Favorito' : '🤍 Favoritar';
    toast(res.active ? 'Adicionado aos Favoritos!' : 'Removido dos Favoritos.', 'success');
    if (state.section === 'watchlist') renderCurrentView();
  }

  async function toggleWaitlist(item) {
    if (!item || !item.tmdbId) return;
    const res = await api('/api/online/waitlist/toggle', { method: 'POST', body: item });
    state.waitlist = await api('/api/online/waitlist');
    const b = $('btnInfoWaitlist');
    if (b) b.textContent = res.active ? '🔔 Na Lista de Espera' : '🔔 Lista de Espera';
    toast(res.active ? 'Adicionado à Lista de Espera! Você será notificado no lançamento.' : 'Removido da Lista de Espera.', 'success');
    if (state.section === 'watchlist') renderCurrentView();
  }

  async function saveUserRating(item, score) {
    const res = await api('/api/online/ratings', {
      method: 'POST',
      body: { tmdbId: item.tmdbId, type: item.type, score },
    });
    state.userRatings = await api('/api/online/ratings');
    toast(`Sua nota salva: ${Number(res.score).toFixed(1)} ★`, 'success');
  }

  async function loadNotifications() {
    try {
      const data = await api('/api/notifications');
      const badge = $('notifBadge');
      badge.textContent = String(data.unread || 0);
      badge.classList.toggle('hidden', !data.unread);
      const list = $('notifList');
      list.innerHTML = (data.items || []).length
        ? data.items
            .map(
              (n) => `
              <div class="notif-item ${n.isRead ? '' : 'unread'}">
                <strong>${esc(n.title)}</strong>
                ${n.body ? `<div class="muted small">${esc(n.body)}</div>` : ''}
              </div>`
            )
            .join('')
        : '<div class="muted small" style="padding:14px;">Sem notificações.</div>';
    } catch {}
  }

  let cachedExtraRepos = [];
  let cachedExtraReposAt = 0;

  function paintPlayerServers(extraRepos = []) {
    const bar = $('playerServersBar');
    if (!bar) return;
    const activeSrvLabel =
      EMBED_SERVERS.find((s) => s.id === state.player.serverId)?.label ||
      (state.player.serverId === 'archive' ? 'Archive' : 'Servidores');
    const menuLabel = $('btnServerMenuLabel');
    if (menuLabel) menuLabel.textContent = `${activeSrvLabel} ▾`;

    const blocks = [];
    const availableServers = getServersForItem(state.player.item);
    const animeServers = availableServers.filter((s) => s.animeOnly);
    const generalServers = availableServers.filter((s) => !s.animeOnly);
    if (animeServers.length) {
      blocks.push('<div class="track-section-label">Anime · Original / Dub</div>');
      for (const s of animeServers) {
        const active = s.id === state.player.serverId;
        blocks.push(`
          <button type="button" class="track-option ${active ? 'active' : ''}" data-srv="${s.id}">
            <span class="track-check">${active ? '✓' : ''}</span>
            <span class="track-opt-label">${esc(s.label)}</span>
          </button>`);
      }
    }
    if (state.player.item?.tmdbId && generalServers.length) {
      if (animeServers.length) blocks.push('<div class="track-section-label">Servidores Gerais</div>');
      for (const s of generalServers) {
        const active = s.id === state.player.serverId;
        blocks.push(`
          <button type="button" class="track-option ${active ? 'active' : ''}" data-srv="${s.id}">
            <span class="track-check">${active ? '✓' : ''}</span>
            <span class="track-opt-label">${esc(s.label)}</span>
          </button>`);
      }
    }

    // Opção Internet Archive integrada como servidor!
    blocks.push('<div class="track-section-label">Acervo &amp; Repositórios</div>');
    blocks.push(`
      <button type="button" class="track-option ${state.player.serverId === 'archive' ? 'active' : ''}" data-srv-archive="1">
        <span class="track-check">${state.player.serverId === 'archive' ? '✓' : ''}</span>
        <span class="track-opt-label">Internet Archive</span>
      </button>`);

    const arCands = Array.isArray(state.player.archiveCandidates) ? state.player.archiveCandidates : [];
    if (arCands.length > 1) {
      arCands.slice(0, 4).forEach((c, idx) => {
        const activeCand = state.player.serverId === 'archive' && state.player.archiveMeta?.identifier === c.identifier;
        blocks.push(`
          <button type="button" class="track-option ${activeCand ? 'active' : ''}" data-srv-archive-cand="${idx}" style="padding-left:22px;">
            <span class="track-check">${activeCand ? '✓' : '↳'}</span>
            <span class="track-opt-label">${esc(String(c.title || c.identifier).slice(0, 42))}${c.year ? ` (${esc(c.year)})` : ''}</span>
            <span class="track-opt-tag">${c.videos?.length > 1 ? `${c.videos.length}p` : 'MP4'}</span>
          </button>`);
      });
    }

    for (const r of extraRepos) {
      blocks.push(`
        <button type="button" class="track-option" data-srv-repo="${r.id}" data-srv-rname="${esc(r.name)}">
          <span class="track-check"></span>
          <span class="track-opt-label">${esc(r.name)}</span>
          ${r.status === 'pending' ? '<span class="track-opt-tag">Privado</span>' : ''}
        </button>`);
    }

    bar.innerHTML = blocks.join('');

    bar.querySelectorAll('[data-srv]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        $('serverPopover').classList.add('hidden');
        cancelAudioLanguageSearch();
        state.player.kind = 'embed';
        state.player.serverId = btn.dataset.srv;
        state.player.triedServers = new Set([btn.dataset.srv]);
        paintPlayerServers(cachedExtraRepos);
        const target = buildEmbedUrl(state.player.serverId, state.player.item, state.player.season, state.player.episode);
        navigatePlayerTo(target, { resetTried: true, singleServer: true });
        saveWatchHistory();
        toast(`Servidor: ${EMBED_SERVERS.find((s) => s.id === state.player.serverId)?.label || state.player.serverId}`, 'success');
      };
    });

    bar.querySelectorAll('[data-srv-archive-cand]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        $('serverPopover').classList.add('hidden');
        const cand = (state.player.archiveCandidates || [])[Number(btn.dataset.srvArchiveCand)];
        if (cand?.videos?.length) playTmdbItemFromArchive(cand, state.player.archiveCandidates);
      };
    });

    const archBtn = bar.querySelector('[data-srv-archive]');
    if (archBtn) {
      archBtn.onclick = async (e) => {
        e.stopPropagation();
        $('serverPopover').classList.add('hidden');
        const it = state.player.item;
        const q = it?.originalTitle || it?.title || '';
        if (!q) return;
        state.player.serverId = 'archive';
        paintPlayerServers(cachedExtraRepos);
        toast(`Buscando "${q}" no Internet Archive...`);
        try {
          if (it?.tmdbId) {
            const matched = await ensureArchiveMatchForCurrentItem(it);
            const pick = matched?.best || (matched?.candidates || [])[0];
            if (pick?.videos?.length) {
              playTmdbItemFromArchive(pick, matched.candidates || []);
              return;
            }
          }
          const res = await api(`/api/archive/search?q=${encodeURIComponent(q)}&page=1`);
          if (!res.results?.length) return toast('Nenhum resultado encontrado no Archive para este título.');
          openArchiveItemPlayer(res.results[0]);
        } catch (err) {
          toast(err.message);
        }
      };
    }

    bar.querySelectorAll('[data-srv-repo]').forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        $('serverPopover').classList.add('hidden');
        const repoId = Number(btn.dataset.srvRepo);
        const rName = btn.dataset.srvRname || 'Repositório';
        const q = state.player.item?.title || '';
        try {
          const items = await api(`/api/custom/items?repoId=${repoId}&q=${encodeURIComponent(q)}`);
          if (!items.length) return toast(`Nenhum título correspondente em "${rName}".`);
          openCustomItemPlayer(items[0]);
        } catch (err) {
          toast(err.message);
        }
      };
    });
  }

  async function renderPlayerServers() {
    // Pinta imediatamente de forma síncrona (zero atraso no clique/toque!)
    paintPlayerServers(cachedExtraRepos);
    if (Date.now() - cachedExtraReposAt > 30000) {
      try {
        const data = await api('/api/player/sources');
        const nextRepos = data.repos || [];
        cachedExtraReposAt = Date.now();
        if (JSON.stringify(nextRepos) !== JSON.stringify(cachedExtraRepos)) {
          cachedExtraRepos = nextRepos;
          paintPlayerServers(cachedExtraRepos);
        }
      } catch {}
    }
  }

  async function saveWatchHistory() {
    const it = state.player.item;
    if (!it || !it.tmdbId) return;
    try {
      await api('/api/online/history', {
        method: 'POST',
        body: {
          ...it,
          season: state.player.season,
          episode: state.player.episode,
          serverId: state.player.serverId,
        },
      });
      state.history = await api('/api/online/history');
    } catch {}
  }

  async function loadSeasonEpisodes(tmdbId, seasonNum) {
    const drawer = $('playerEpisodesDrawer');
    const list = $('playerEpisodesList');
    $('epDrawerHeading').textContent = `Episódios · Temporada ${seasonNum}`;
    list.innerHTML = '<div class="muted small">Carregando episódios...</div>';
    drawer.classList.remove('hidden');

    try {
      const data = await api(`/api/online/tv/season?tmdbId=${tmdbId}&season=${seasonNum}`);
      state.player.episodes = data.episodes || [];
      if (!state.player.episodes.length) {
        list.innerHTML = '<div class="muted small">Nenhum episódio listado.</div>';
        return;
      }
      renderEpisodesDrawer();
    } catch {
      drawer.classList.add('hidden');
    }
  }

  function renderEpisodesDrawer() {
    const list = $('playerEpisodesList');
    list.innerHTML = state.player.episodes
      .map(
        (ep) => `
        <button type="button" class="ep-card ${ep.episode === state.player.episode ? 'active' : ''}" data-ep-pick="${ep.episode}">
          <span class="ep-card-num">E${String(ep.episode).padStart(2, '0')}</span>
          <span class="ep-card-name" title="${esc(ep.name)}">${esc(ep.name)}</span>
        </button>`
      )
      .join('');

    list.querySelectorAll('[data-ep-pick]').forEach((btn) => {
      const epNum = Number(btn.dataset.epPick);
      const scheduleHover = () => {
        if (state.player.kuhiHoverTimer) clearTimeout(state.player.kuhiHoverTimer);
        state.player.kuhiHoverTimer = setTimeout(() => {
          prefetchKuhiEpisodeNow(epNum);
        }, 220);
      };
      const cancelHover = () => {
        if (state.player.kuhiHoverTimer) {
          clearTimeout(state.player.kuhiHoverTimer);
          state.player.kuhiHoverTimer = null;
        }
      };
      btn.addEventListener('mouseenter', scheduleHover);
      btn.addEventListener('focus', scheduleHover);
      btn.addEventListener('mouseleave', cancelHover);
      btn.addEventListener('blur', cancelHover);
      btn.onclick = () => {
        cancelKuhiPrefetch({ clearHover: true });
        try { flushWatchProgress(); } catch {}
        state.player.episode = epNum;
        state.player.triedServers = new Set([state.player.serverId]);
        const epInput = $('onlineEpisodeNum');
        if (epInput) epInput.value = String(epNum);
        renderEpisodesDrawer();
        const url = buildEmbedUrl(state.player.serverId, state.player.item, state.player.season, state.player.episode);
        navigatePlayerTo(url);
        loadExternalSubtitlesForCurrentItem();
        saveWatchHistory();
      };
    });
  }

  const tmdbToAniListCache = new Map(); // cacheKey -> { id, ts }
  const ANILIST_MISS_TTL_MS = 2 * 60 * 1000;
  async function resolveTmdbAnimeToAniList(item) {
    if (!item || Number(item.anilistId) > 0) return item;
    const cacheKey = `${item.type || 'tv'}:${item.tmdbId || item.title}`;
    if (tmdbToAniListCache.has(cacheKey)) {
      const hit = tmdbToAniListCache.get(cacheKey);
      if (hit && hit.id > 0) {
        item.anilistId = hit.id;
        return item;
      }
      if (hit && Date.now() - hit.ts < ANILIST_MISS_TTL_MS) return item;
      tmdbToAniListCache.delete(cacheKey);
    }
    let hadNetworkError = false;
    const seenQ = new Set();
    const tryQueries = async (listOfQueries) => {
      const wantedYear = Number(String(item.year || '').slice(0, 4)) || 0;
      const wantedMovie = item.type === 'movie';
      for (const rawQ of listOfQueries) {
        const q = String(rawQ || '').trim();
        if (!q) continue;
        const normQ = q.toLowerCase();
        if (seenQ.has(normQ)) continue;
        seenQ.add(normQ);
        try {
          const res = await fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              query: `query ($search: String) {
                Page(page: 1, perPage: 6) {
                  media(search: $search, type: ANIME, isAdult: false) {
                    id format seasonYear startDate { year } title { romaji english native }
                  }
                }
              }`,
              variables: { search: q },
            }),
          });
          if (!res.ok) { hadNetworkError = true; continue; }
          const json = await res.json();
          const list = json?.data?.Page?.media || [];
          if (!list.length) continue;
          const yrOf = (m) => Number(m.seasonYear || m.startDate?.year || 0);
          const match =
            list.find((m) => (m.format === 'MOVIE') === wantedMovie && wantedYear && Math.abs(yrOf(m) - wantedYear) <= 1) ||
            list.find((m) => (m.format === 'MOVIE') === wantedMovie && !wantedYear) ||
            (!wantedYear ? list[0] : list.find((m) => wantedYear && Math.abs(yrOf(m) - wantedYear) <= 2)) ||
            null;
          if (match?.id) {
            item.anilistId = Number(match.id);
            item.isAnime = true;
            tmdbToAniListCache.set(cacheKey, { id: item.anilistId, ts: Date.now() });
            console.log(`[Plasma AniList] Resolvido "${item.title}" via "${q}" -> anilistId=${item.anilistId}`);
            return true;
          }
        } catch { hadNetworkError = true; }
      }
      return false;
    };

    // 1) Tenta primeiro os títulos já disponíveis no card (originalTitle / englishTitle / altTitles / title)
    const initialCandidates = [
      item.originalTitle,
      item.englishTitle,
      ...(Array.isArray(item.altTitles) ? item.altTitles : []),
      item.title,
    ];
    if (await tryQueries(initialCandidates)) return item;

    // 2) Fallback: busca título em inglês e títulos alternativos (JP/US/GB) no TMDB — resolve casos com
    //    título em PT-BR diferente e kanji variante (ex.: TMDB "怪傑ゾロ" vs AniList "快傑ゾロ" -> "Kaiketsu Zorro")!
    if (item.tmdbId) {
      try {
        const dKey = `${item.type || 'tv'}:${item.tmdbId}`;
        let full = mediaDetailsCache.get(dKey)?.data;
        if (!full || (!full.englishTitle && !(full.altTitles || []).length)) {
          full = await api(`/api/online/details?type=${encodeURIComponent(item.type || 'tv')}&tmdbId=${item.tmdbId}`);
          if (full && full.tmdbId) mediaDetailsCache.set(dKey, { ts: Date.now(), data: full });
        }
        if (full) {
          if (full.year && !item.year) item.year = String(full.year);
          if (full.englishTitle) item.englishTitle = full.englishTitle;
          if (Array.isArray(full.altTitles) && full.altTitles.length) item.altTitles = full.altTitles;
          const extra = [
            full.englishTitle,
            ...(Array.isArray(full.altTitles) ? full.altTitles : []),
            full.originalTitle,
          ];
          if (await tryQueries(extra)) return item;
        }
      } catch {}
    }

    if (!hadNetworkError) tmdbToAniListCache.set(cacheKey, { id: 0, ts: Date.now() });
    return item;
  }

  // Resolve tmdbId sob demanda quando o usuário clica num card vindo da AniList
  async function resolveAniListItemToTmdb(item) {
    if (!item || item.tmdbId || item.source !== 'anilist') return item;
    const candidates = [item.title, item.originalTitle].filter(Boolean);
    const wantedType = item.type === 'movie' ? 'movie' : 'tv';
    const wantedYear = String(item.year || '').slice(0, 4);
    for (const q of candidates) {
      try {
        const res = await api(`/api/online/search?q=${encodeURIComponent(q)}&scope=title&media=${wantedType === 'movie' ? 'movie' : 'anime'}&page=1`);
        const list = res?.results || [];
        const best =
          list.find((r) => wantedYear && String(r.year || '').slice(0, 4) === wantedYear && r.type === wantedType) ||
          list.find((r) => r.type === wantedType) ||
          list[0];
        if (best?.tmdbId) {
          item.tmdbId = Number(best.tmdbId);
          item.type = best.type || wantedType;
          return item;
        }
      } catch {}
    }
    try {
      const res = await api(`/api/online/search?q=${encodeURIComponent(item.title || item.originalTitle || '')}&scope=title&media=all&page=1`);
      const best = (res?.results || [])[0];
      if (best?.tmdbId) {
        item.tmdbId = Number(best.tmdbId);
        item.type = best.type || wantedType;
      }
    } catch {}
    return item;
  }

  async function openOnlinePlayer(item) {
    if (!item) return;
    if (item.source === 'archive') return openArchiveItemPlayer(item);
    if (item.source === 'custom') return openCustomItemPlayer(item);
    if (item.source === 'offline') {
      if (item.status && item.status !== 'done') {
        toast('Download ainda em andamento...');
        return;
      }
      return openCustomItemPlayer(item);
    }
    if (item.source === 'anilist' && !item.tmdbId) {
      toast(`Localizando "${item.title}" para reprodução...`);
      await resolveAniListItemToTmdb(item);
      if (!item.tmdbId) {
        return toast(`Não foi possível encontrar "${item.title}" no TMDB para reprodução.`);
      }
    }

    // Se o anime veio do TMDB (Histórico/Home/Busca/Lista) sem anilistId, resolve sob demanda
    // para liberar MegaPlay Anime (SUB/DUB) e Vidnest Anime (SUB/DUB) no topo de Servidores!
    const looksLikeAnime =
      Number(item.anilistId) > 0 ||
      item.isAnime ||
      item.source === 'anilist' ||
      state.section === 'anime' ||
      ['ja', 'ko', 'zh'].includes(String(item.originalLanguage || '').toLowerCase()) ||
      /[\u3040-\u30ff\u4e00-\u9faf]/.test(`${item.title || ''} ${item.originalTitle || ''}`);
    if (looksLikeAnime && !Number(item.anilistId)) {
      await resolveTmdbAnimeToAniList(item);
    }

    closeAllTrackPopovers();
    state.player.open = true;
    state.player.kind = 'embed';
    state.player.item = item;
    state.player.season = Math.max(1, Number(item.season || 1));
    state.player.episode = Math.max(1, Number(item.episode || 1));
    const availableForItem = getServersForItem(item);
    const hasAniListId = Number(item.anilistId) > 0;
    const defaultServerId = hasAniListId ? 'kuhi_sub' : 'vidsrc';
    const preferSavedArchive = item.serverId === 'archive' && item.type === 'movie';
    state.player.serverId =
      preferSavedArchive
        ? 'archive'
        : item.serverId && availableForItem.some((s) => s.id === item.serverId)
          ? item.serverId
          : defaultServerId;
    state.player.triedServers = new Set([state.player.serverId]);
    state.player.nativeAudioTracks = [];
    state.player.nativeTextTracks = [];
    state.player.subDelay = 0;
    state.player.autoAudioTriedForKey = '';
    state.player.aniReResolved = false;
    state.player.archiveMatchKey = '';
    state.player.archiveMatchPromise = null;
    state.player.archiveMatchData = null;
    state.player.archiveMeta = null;
    state.player.archiveCandidates = [];
    state.player.archiveFallbackTried = false;

    $('playerPanel').classList.remove('hidden');
    $('playerModeBadge').textContent = item.type === 'tv' ? 'Série / Anime' : 'Filme';
    $('playerTitle').textContent = item.title;
    $('playerEpisodePicker').innerHTML = '';
    $('playerEpisodesDrawer').classList.add('hidden');
    $('btnPlayerDownload').classList.add('hidden');
    $('btnPlayerAudio')?.classList.remove('hidden');
    $('btnPlayerCaptions')?.classList.remove('hidden');
    updatePlayerWatchlistBtn();
    updatePlayerWatchedBtn();
    renderHarvestChipUI();
    renderPlayerServers();
    renderAudioPopover();
    renderCaptionsPopover();
    loadMediaDetailsForItem(item);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const itemYearNum = Number(String(item.year || '').slice(0, 4));
    if (item.type === 'movie' && itemYearNum > 0 && itemYearNum <= 1985) {
      // Pré-consulta o Internet Archive em paralelo p/ fallback instantâneo de clássicos
      ensureArchiveMatchForCurrentItem(item).catch(() => {});
      toast('Clássico: o Internet Archive também está disponível em Servidores ▾ (e entra automático se os embeds falharem).');
    }

    const playCurrent = async () => {
      // Se o histórico salvou 'archive' como servidor vencedor, abre direto do Internet Archive
      if (preferSavedArchive) {
        loadExternalSubtitlesForCurrentItem();
        const matched = await ensureArchiveMatchForCurrentItem(item);
        if (state.player.open && state.player.item?.tmdbId === item.tmdbId && matched?.best?.videos?.length) {
          playTmdbItemFromArchive(matched.best, matched.candidates || [], { auto: true });
          return;
        }
        state.player.serverId = defaultServerId;
        paintPlayerServers(cachedExtraRepos);
      }
      applyAudioPrefToServerSelection();
      if (state.player.harvestMode && hasNativeHarvester()) {
        state.player.harvestTried = new Set();
        const preferred = pickNextHarvestServerId();
        if (preferred) {
          state.player.serverId = preferred;
          paintPlayerServers(cachedExtraRepos);
        }
        const target = buildEmbedUrl(state.player.serverId, item, state.player.season, state.player.episode);
        navigatePlayerTo(target);
        loadExternalSubtitlesForCurrentItem();
        saveWatchHistory();
        return;
      }
      const requested = state.player.serverId;
      const best = await pickBestReachableServer(requested, item);
      if (best !== requested) {
        state.player.serverId = best;
        paintPlayerServers(cachedExtraRepos);
        const srvObj = EMBED_SERVERS.find((s) => s.id === best);
        toast(`Rede bloqueou o servidor anterior — usando ${srvObj?.label || best}`, 'info');
      }
      state.player.triedServers = new Set([state.player.serverId]);
      const target = buildEmbedUrl(state.player.serverId, item, state.player.season, state.player.episode);
      navigatePlayerTo(target);
      loadExternalSubtitlesForCurrentItem();
      saveWatchHistory();
    };

    if (item.type === 'movie') {
      playCurrent();
      return;
    }

    const picker = $('playerEpisodePicker');
    picker.innerHTML = '<span class="muted small">Carregando temporadas...</span>';
    playCurrent();

    try {
      const data = await api(`/api/online/tv?tmdbId=${item.tmdbId}`);
      const seasons = data.seasons || [];
      state.player.seasons = seasons;
      if (!seasons.length) {
        picker.innerHTML = '';
        return;
      }
      picker.innerHTML = `
        <select id="onlineSeasonSel">
          ${seasons
            .map(
              (s) =>
                `<option value="${s.season}" ${s.season === state.player.season ? 'selected' : ''}>T${s.season} · ${esc(s.name)}</option>`
            )
            .join('')}
        </select>
        <input id="onlineEpisodeNum" type="number" min="1" value="${state.player.episode}" style="width:74px;" title="Episódio" />
        <button id="onlinePlayEpBtn" type="button" class="btn btn-accent btn-sm">▶ Ep</button>
        <button id="onlineNextEpBtn" type="button" class="btn btn-glass btn-sm">Próx →</button>
      `;

      $('onlineSeasonSel').onchange = () => {
        state.player.season = Math.max(1, Number($('onlineSeasonSel').value) || 1);
        state.player.episode = 1;
        $('onlineEpisodeNum').value = '1';
        loadSeasonEpisodes(item.tmdbId, state.player.season);
        playCurrent();
      };
      $('onlinePlayEpBtn').onclick = () => {
        state.player.season = Math.max(1, Number($('onlineSeasonSel').value) || 1);
        state.player.episode = Math.max(1, Number($('onlineEpisodeNum').value) || 1);
        renderEpisodesDrawer();
        playCurrent();
      };
      $('onlineNextEpBtn').onclick = () => {
        try { flushWatchProgress(); } catch {}
        state.player.episode += 1;
        $('onlineEpisodeNum').value = String(state.player.episode);
        renderEpisodesDrawer();
        playCurrent();
      };

      loadSeasonEpisodes(item.tmdbId, state.player.season);
    } catch {
      picker.innerHTML = '';
    }
  }

  // Abre item do Internet Archive (stream direto HTML5 nativo + lista de partes/episódios + legendas)
  async function openArchiveItemPlayer(item) {
    closeAllTrackPopovers();
    state.player.open = true;
    state.player.item = item;
    $('playerPanel').classList.remove('hidden');
    $('playerModeBadge').textContent = 'Internet Archive';
    $('playerTitle').textContent = item.title;
    $('playerEpisodePicker').innerHTML = '';
    $('playerEpisodesDrawer').classList.add('hidden');
    $('btnPlayerDownload').classList.remove('hidden');
    updatePlayerWatchlistBtn();
    updatePlayerWatchedBtn();
    loadMediaDetailsForItem(item);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const itemYearNum = Number(String(item.year || '').slice(0, 4));
    if (item.type === 'movie' && itemYearNum > 0 && itemYearNum <= 1985) {
      toast('Clássico: o Internet Archive também está disponível em Servidores ▾ (áudio estéreo limpo).');
    }
    $('playerLoadingBar').classList.remove('hidden');

    try {
      const id = item.identifier || item.pageUrl || '';
      const meta = await api(`/api/archive/item?id=${encodeURIComponent(id)}`);
      renderMediaInfoBox({
        title: meta.title,
        year: meta.year,
        creator: meta.creator,
        overview: meta.overview,
        poster: meta.poster,
        type: meta.videos.length > 1 ? 'tv' : 'movie',
      });

      if (meta.videos && meta.videos.length) {
        playNativeVideoUrl(meta.videos[0].url, meta.subtitles || []);
        if (meta.videos.length > 1) {
          const drawer = $('playerEpisodesDrawer');
          const list = $('playerEpisodesList');
          $('epDrawerHeading').textContent = `Partes / Arquivos (${meta.videos.length})`;
          drawer.classList.remove('hidden');
          let activeIdx = 0;
          const renderParts = () => {
            list.innerHTML = meta.videos
              .map(
                (v, i) => `
                <button type="button" class="ep-card ${i === activeIdx ? 'active' : ''}" data-ar-part="${i}">
                  <span class="ep-card-num">P${String(i + 1).padStart(2, '0')}</span>
                  <span class="ep-card-name" title="${esc(v.name)}">${esc(v.name)}</span>
                </button>`
              )
              .join('');
            list.querySelectorAll('[data-ar-part]').forEach((b) => {
              b.onclick = () => {
                activeIdx = Number(b.dataset.arPart);
                playNativeVideoUrl(meta.videos[activeIdx].url, meta.subtitles || []);
                renderParts();
              };
            });
          };
          renderParts();
        }
      } else {
        // Fallback para embed oficial do Archive
        state.player.kind = 'embed';
        navigatePlayerTo(meta.embedUrl);
      }
    } catch (err) {
      $('playerLoadingBar').classList.add('hidden');
      toast(`Erro ao abrir do Archive: ${err.message}`);
    }
  }

  // Abre item adicionado manualmente ou via repositório
  async function openCustomItemPlayer(item) {
    const link = item.streamUrl || item.pageUrl || '';
    if (/archive\.org\/(details|embed)\//i.test(link) && !(item.episodes || []).length) {
      return openArchiveItemPlayer({ ...item, source: 'archive', pageUrl: link });
    }

    closeAllTrackPopovers();
    state.player.open = true;
    state.player.item = item;
    $('playerPanel').classList.remove('hidden');
    $('playerModeBadge').textContent = item.category || 'Meu Link';
    $('playerTitle').textContent = item.title;
    $('playerEpisodePicker').innerHTML = '';
    $('playerEpisodesDrawer').classList.add('hidden');
    $('btnPlayerDownload').classList.remove('hidden');
    updatePlayerWatchlistBtn();
    updatePlayerWatchedBtn();
    loadMediaDetailsForItem(item);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const itemYearNum = Number(String(item.year || '').slice(0, 4));
    if (item.type === 'movie' && itemYearNum > 0 && itemYearNum <= 1985) {
      toast('Clássico: o Internet Archive também está disponível em Servidores ▾ (áudio estéreo limpo).');
    }

    const playUrlSmart = (u) => {
      if (/\.(mp4|webm|ogv|m4v)(\?.*)?$/i.test(u)) {
        playNativeVideoUrl(u, []);
      } else {
        state.player.kind = 'embed';
        navigatePlayerTo(u);
      }
    };

    const eps = Array.isArray(item.episodes) ? item.episodes : [];
    if (eps.length) {
      let activeIdx = 0;
      const drawer = $('playerEpisodesDrawer');
      const list = $('playerEpisodesList');
      $('epDrawerHeading').textContent = `Episódios (${eps.length})`;
      drawer.classList.remove('hidden');
      const renderCustomEps = () => {
        list.innerHTML = eps
          .map(
            (ep, i) => `
            <button type="button" class="ep-card ${i === activeIdx ? 'active' : ''}" data-c-ep="${i}">
              <span class="ep-card-num">E${String(i + 1).padStart(2, '0')}</span>
              <span class="ep-card-name" title="${esc(ep.name || `Episódio ${i + 1}`)}">${esc(ep.name || `Episódio ${i + 1}`)}</span>
            </button>`
          )
          .join('');
        list.querySelectorAll('[data-c-ep]').forEach((b) => {
          b.onclick = () => {
            activeIdx = Number(b.dataset.cEp);
            playUrlSmart(eps[activeIdx].url);
            renderCustomEps();
          };
        });
      };
      renderCustomEps();
      playUrlSmart(eps[0].url);
      return;
    }

    if (link) playUrlSmart(link);
  }

  function closePlayer() {
    try { flushWatchProgress(); } catch {}
    cancelLangScan();
    if (!state.player.open) return;
    closeAllTrackPopovers();
    clearPlayerTimers();
    cancelAudioLanguageSearch();
    if (state.player.torrentActive) {
      state.player.torrentActive = false;
      fetch(`${getApiBase()}/api/torrent/stop`, { method: 'POST' }).catch(() => {});
    }
    stopHarvestSession({ clearSlot: true });
    destroyHlsInstance();
    if (state.player.fullScreen) {
      setPlayerFullScreen(false);
    }
    state.player.open = false;
    state.player.item = null;
    state.player.currentUrl = '';
    $('playerPanel').classList.add('hidden');
    $('playerMediaInfo').classList.add('hidden');
    $('segmentedTimeline').classList.add('hidden');
    $('customPlayerBar')?.classList.add('hidden');
    $('cpbSettingsPopover')?.classList.add('hidden');
    document.querySelector('.player-quick-seek')?.classList.remove('hidden');
    $('btnSkipSegment').classList.add('hidden');
    $('serverPopover').classList.add('hidden');
    if (state.player.nativeVideoEl) {
      try {
        state.player.nativeVideoEl.pause();
        state.player.nativeVideoEl.src = '';
      } catch {}
      state.player.nativeVideoEl = null;
    }
    if (state.player.webviewEl) {
      if (isElectron) state.player.webviewEl.setAttribute('src', 'about:blank');
      else state.player.webviewEl.src = 'about:blank';
    }
  }

  // ---------- Card Rendering (com ações rápidas ⓘ Ficha, ✓ Visto, 🙈 Ocultar) ----------
  function renderCardHtml(item, idx, extraTag = '') {
    const badge =
      extraTag ||
      (item.source === 'archive'
        ? 'Archive'
        : item.source === 'offline'
          ? 'Offline'
          : item.source === 'anilist'
            ? (item.latestEpisode > 0
                ? `Ep ${item.latestEpisode}`
                : item.countryCode === 'CN'
                  ? 'Donghua'
                  : item.countryCode === 'KR'
                    ? 'Aeni'
                    : item.type === 'movie'
                      ? 'Filme'
                      : 'Anime')
            : item.source === 'custom'
              ? item.category || 'Link'
              : item.type === 'tv'
                ? 'Série'
                : 'Filme');
    const year = String(item.year || '').slice(0, 4);
    const rating = Number(item.rating || 0);
    const canDelete = (item.source === 'custom' || item.source === 'offline') && item.id;
    const watched = isTitleWatched(item);
    return `
      <div class="online-card" data-item-idx="${idx}">
        <div class="online-card-poster">
          ${
            item.poster
              ? `<img src="${esc(item.poster)}" loading="lazy" alt="${esc(item.title)}" />`
              : '<div style="height:100%;display:flex;align-items:center;justify-content:center;color:#666;padding:10px;text-align:center;">🎬</div>'
          }
          <span class="card-badge">${esc(badge)}</span>
          ${rating > 0 ? `<span class="card-rating">★ ${rating.toFixed(1)}</span>` : ''}
          ${watched ? `<span class="card-watched-tag">✓ Visto</span>` : ''}
          ${canDelete ? `<button type="button" class="card-delete-btn" data-del-source="${esc(item.source)}" data-del-id="${item.id}" title="Remover item">✕</button>` : ''}
          ${
            item.tmdbId || canDelete
              ? `<button type="button" class="card-more-btn" data-card-more="${idx}" title="Mais opções" aria-label="Mais opções">⋮</button>`
              : ''
          }
          ${
            item.tmdbId
              ? `<div class="card-quick-actions">
                  <button type="button" class="card-action-btn" data-card-info="${idx}" title="Ficha técnica antes do play">i</button>
                  <div style="display:flex; gap:4px;">
                    <button type="button" class="card-action-btn" data-card-watched="${idx}" title="Marcar como já visto">✓</button>
                    <button type="button" class="card-action-btn danger" data-card-hide="${idx}" title="Ocultar título deste perfil">×</button>
                  </div>
                </div>`
              : ''
          }
        </div>
        <div class="online-card-info">
          <strong title="${esc(item.title)}">${esc(item.title)}</strong>
          <span class="muted">${esc(year || (item.source === 'archive' ? 'Internet Archive' : item.source === 'offline' ? 'Salvo Offline' : 'Online'))}</span>
        </div>
      </div>`;
  }

  function openCardActionSheet(item) {
    const content = $('cardActionSheetContent');
    if (!content || !item) return;
    const year = String(item.year || '').slice(0, 4);
    const rating = Number(item.rating || 0);
    const meta = [
      item.type === 'tv' ? 'Série' : 'Filme',
      year,
      rating > 0 ? `★ ${rating.toFixed(1)}` : '',
    ].filter(Boolean).join(' · ');
    const canDelete = (item.source === 'custom' || item.source === 'offline') && item.id;
    const watched = isTitleWatched(item);
    const inList = isInWatchlist(item);

    content.innerHTML = `
      <div class="card-sheet-head">
        ${item.poster ? `<img class="card-sheet-poster" src="${esc(item.poster)}" alt="${esc(item.title)}" />` : ''}
        <div class="card-sheet-meta">
          <h3>${esc(item.title)}</h3>
          <span class="muted small">${esc(meta || 'Plasma')}</span>
        </div>
      </div>
      <div class="card-sheet-actions">
        <button type="button" class="btn btn-accent card-sheet-btn" id="sheetBtnPlay">▶ Assistir agora</button>
        ${item.tmdbId ? `<button type="button" class="btn btn-glass card-sheet-btn" id="sheetBtnInfo">ⓘ Ficha técnica</button>` : ''}
        ${item.tmdbId ? `<button type="button" class="btn btn-glass card-sheet-btn" id="sheetBtnList">${inList ? '✓ Na Minha Lista' : '+ Adicionar à Minha Lista'}</button>` : ''}
        ${item.tmdbId ? `<button type="button" class="btn btn-glass card-sheet-btn" id="sheetBtnWatched">${watched ? '↩ Desmarcar como visto' : '✓ Marcar como visto'}</button>` : ''}
        ${item.tmdbId ? `<button type="button" class="btn btn-danger card-sheet-btn" id="sheetBtnHide">Ocultar deste perfil</button>` : ''}
        ${canDelete ? `<button type="button" class="btn btn-danger card-sheet-btn" id="sheetBtnDelete">Remover item</button>` : ''}
      </div>`;

    openModal('cardActionSheet');

    $('sheetBtnPlay').onclick = () => {
      closeModal('cardActionSheet');
      openOnlinePlayer(item);
    };
    const infoBtn = $('sheetBtnInfo');
    if (infoBtn) {
      infoBtn.onclick = () => {
        closeModal('cardActionSheet');
        openInfoPreviewModal(item);
      };
    }
    const listBtn = $('sheetBtnList');
    if (listBtn) {
      listBtn.onclick = () => {
        closeModal('cardActionSheet');
        toggleWatchlist(item);
      };
    }
    const watchedBtn = $('sheetBtnWatched');
    if (watchedBtn) {
      watchedBtn.onclick = () => {
        closeModal('cardActionSheet');
        toggleTitleFlag(item, 'watched');
      };
    }
    const hideBtn = $('sheetBtnHide');
    if (hideBtn) {
      hideBtn.onclick = () => {
        closeModal('cardActionSheet');
        toggleTitleFlag(item, 'hidden');
      };
    }
    const delBtn = $('sheetBtnDelete');
    if (delBtn) {
      delBtn.onclick = async () => {
        closeModal('cardActionSheet');
        const src = item.source;
        const id = Number(item.id);
        if (!confirm(src === 'offline' ? 'Apagar este download do disco?' : 'Remover este link da sua biblioteca?')) return;
        try {
          await api(src === 'offline' ? `/api/downloads/${id}` : `/api/custom/items/${id}`, { method: 'DELETE' });
          toast('Removido com sucesso.');
          if (src === 'offline') loadAcervoOffline();
          else loadAcervoCustom();
        } catch (err) {
          toast(err.message);
        }
      };
    }
  }

  function bindCardClicks(container, sourceList = state.renderedItems) {
    container.querySelectorAll('[data-item-idx]').forEach((card) => {
      if (card.dataset.bound === '1') return;
      card.dataset.bound = '1';
      card.onclick = (e) => {
        if (e.target.closest('[data-del-id], [data-card-info], [data-card-watched], [data-card-hide], [data-card-more]')) return;
        const item = sourceList[Number(card.dataset.itemIdx)];
        if (item) openOnlinePlayer(item);
      };
    });
    container.querySelectorAll('[data-card-more]').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.onclick = (e) => {
        e.stopPropagation();
        const item = sourceList[Number(btn.dataset.cardMore)];
        if (item) openCardActionSheet(item);
      };
    });
    container.querySelectorAll('[data-card-info]').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.onclick = async (e) => {
        e.stopPropagation();
        const item = sourceList[Number(btn.dataset.cardInfo)];
        if (!item) return;
        if (item.source === 'anilist' && !item.tmdbId) await resolveAniListItemToTmdb(item);
        if (item.tmdbId) openInfoPreviewModal(item);
      };
    });
    container.querySelectorAll('[data-card-watched]').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.onclick = (e) => {
        e.stopPropagation();
        const item = sourceList[Number(btn.dataset.cardWatched)];
        if (item) toggleTitleFlag(item, 'watched');
      };
    });
    container.querySelectorAll('[data-card-hide]').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.onclick = (e) => {
        e.stopPropagation();
        const item = sourceList[Number(btn.dataset.cardHide)];
        if (item) toggleTitleFlag(item, 'hidden');
      };
    });
    container.querySelectorAll('[data-del-id]').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.onclick = async (e) => {
        e.stopPropagation();
        const src = btn.dataset.delSource;
        const id = Number(btn.dataset.delId);
        if (!confirm(src === 'offline' ? 'Apagar este download do disco?' : 'Remover este link da sua biblioteca?')) return;
        try {
          await api(src === 'offline' ? `/api/downloads/${id}` : `/api/custom/items/${id}`, { method: 'DELETE' });
          toast('Removido com sucesso.');
          if (src === 'offline') loadAcervoOffline();
          else loadAcervoCustom();
        } catch (err) {
          toast(err.message);
        }
      };
    });
  }

  // ---------- Hero Spotlight Carousel ----------
  let heroAutoTimer = null;

  function stopHeroAutoRotate() {
    if (heroAutoTimer) {
      clearInterval(heroAutoTimer);
      heroAutoTimer = null;
    }
  }

  function renderHero(input) {
    const hero = $('heroSection');
    stopHeroAutoRotate();
    if (!input || state.searchQuery || state.section !== 'all') {
      hero.classList.add('hidden');
      return;
    }

    if (Array.isArray(input)) {
      state.heroItems = input.filter((it) => it && (it.backdrop || it.poster)).slice(0, 5);
      if (state.heroIndex >= state.heroItems.length) state.heroIndex = 0;
    } else if (!state.heroItems || !state.heroItems.length) {
      state.heroItems = [input];
      state.heroIndex = 0;
    } else {
      const idx = state.heroItems.findIndex((it) => Number(it.tmdbId) === Number(input.tmdbId) && it.type === input.type);
      if (idx >= 0) state.heroIndex = idx;
    }

    const items = state.heroItems;
    if (!items.length) {
      hero.classList.add('hidden');
      return;
    }

    const item = items[state.heroIndex] || items[0];
    state.heroItem = item;
    hero.classList.remove('hidden');
    const bg = item.backdrop || item.poster || '';
    const year = String(item.year || '').slice(0, 4);
    const inList = isInWatchlist(item);
    const hasSlides = items.length > 1;

    hero.innerHTML = `
      <div class="hero-card" id="heroCardClickable">
        <div class="hero-bg" style="${bg ? `background-image:url('${esc(bg)}')` : ''}"></div>
        <div class="hero-scrim"></div>
        ${hasSlides ? `<button type="button" class="hero-arrow hero-arrow-prev" id="btnHeroPrev" aria-label="Destaque anterior">‹</button>` : ''}
        ${hasSlides ? `<button type="button" class="hero-arrow hero-arrow-next" id="btnHeroNext" aria-label="Próximo destaque">›</button>` : ''}
        <div class="hero-content">
          <span class="pill-tag pill-accent">Destaque</span>
          <h1 class="hero-title">${esc(item.title)}</h1>
          <div class="hero-meta">
            <span>${item.type === 'tv' ? 'Série / Anime' : 'Filme'}</span>
            ${year ? `<span>• ${esc(year)}</span>` : ''}
            ${item.rating ? `<span>• ★ ${Number(item.rating).toFixed(1)}</span>` : ''}
          </div>
          ${item.overview ? `<p class="hero-synopsis">${esc(item.overview)}</p>` : ''}
          <div class="hero-actions">
            <button id="btnHeroPlay" class="btn btn-accent">▶ Assistir Agora</button>
            <button id="btnHeroList" class="btn btn-glass">${inList ? '✓ Na Lista' : '+ Lista'}</button>
            <button id="btnHeroInfo" class="btn btn-glass" title="Ficha técnica" aria-label="Ficha técnica">ⓘ</button>
          </div>
        </div>
        ${
          hasSlides
            ? `<div class="hero-dots" role="tablist" aria-label="Destaques">
                ${items.map((sl, i) => `<button type="button" class="hero-dot${i === state.heroIndex ? ' active' : ''}" data-hero-dot="${i}" aria-label="Ver ${esc(sl.title)}"></button>`).join('')}
              </div>`
            : ''
        }
      </div>`;

    const cardEl = $('heroCardClickable');
    cardEl.onclick = (e) => {
      if (e.target.closest('#btnHeroList, #btnHeroInfo, #btnHeroPrev, #btnHeroNext, [data-hero-dot]')) return;
      openOnlinePlayer(item);
    };
    $('btnHeroList').onclick = (e) => {
      e.stopPropagation();
      toggleWatchlist(item);
    };
    $('btnHeroInfo').onclick = (e) => {
      e.stopPropagation();
      openInfoPreviewModal(item);
    };

    if (hasSlides) {
      const goSlide = (nextIdx) => {
        state.heroIndex = (nextIdx + items.length) % items.length;
        renderHero(items);
      };
      $('btnHeroPrev').onclick = (e) => {
        e.stopPropagation();
        goSlide(state.heroIndex - 1);
      };
      $('btnHeroNext').onclick = (e) => {
        e.stopPropagation();
        goSlide(state.heroIndex + 1);
      };
      hero.querySelectorAll('[data-hero-dot]').forEach((dot) => {
        dot.onclick = (e) => {
          e.stopPropagation();
          goSlide(Number(dot.dataset.heroDot));
        };
      });
      const startAuto = () => {
        stopHeroAutoRotate();
        heroAutoTimer = setInterval(() => {
          if (state.section !== 'all' || state.searchQuery || state.player.open || document.hidden) return;
          state.heroIndex = (state.heroIndex + 1) % items.length;
          renderHero(items);
        }, 9000);
      };
      cardEl.onmouseenter = stopHeroAutoRotate;
      cardEl.onmouseleave = startAuto;
      startAuto();
    }
  }

  // ---------- Discover Paginado ----------
  function kidsLimitLabel(profile) {
    if (!profile?.is_kids) return '';
    const mr = ['L', '10', '12'].includes(String(profile.max_rating)) ? String(profile.max_rating) : '12';
    return mr === 'L' ? 'Livre' : `${mr}+`;
  }

  function applyKidsCertSelectConstraints() {
    const sel = $('discoverCertSelect');
    if (!sel) return;
    const isKids = Boolean(state.currentProfile?.is_kids);
    const maxR = isKids && ['L', '10', '12'].includes(String(state.currentProfile?.max_rating)) ? String(state.currentProfile.max_rating) : '12';
    const order = ['', 'L', '10', '12', '14', '16', '18'];
    const maxIdx = order.indexOf(maxR);
    Array.from(sel.options).forEach((opt) => {
      if (!isKids) {
        opt.disabled = false;
        opt.hidden = false;
        return;
      }
      const idx = order.indexOf(opt.value);
      const allowed = idx > 0 && idx <= maxIdx;
      opt.disabled = !allowed;
      opt.hidden = !allowed;
    });
    if (isKids) {
      const curIdx = order.indexOf(sel.value);
      if (curIdx <= 0 || curIdx > maxIdx) sel.value = maxR;
    }
  }

  function renderDiscoverSubcats() {
    const cfg = DISCOVER_CONFIG[state.discover.category];
    if (!cfg) return;
    applyKidsCertSelectConstraints();
    const kidsBannedSubs = new Set(['horror', 'thriller', 'crime', 'war', 'war_politics', 'adult', 'seinen', 'psychological', 'mystery']);
    const visibleSubcats = state.currentProfile?.is_kids
      ? cfg.subcats.filter((sc) => !kidsBannedSubs.has(sc.id))
      : cfg.subcats;
    $('discoverTitle').textContent = cfg.title;
    $('discoverSortSelect').value = state.discover.sort;
    const wrap = $('discoverSubcats');
    wrap.innerHTML = visibleSubcats
      .map(
        (sc) =>
          `<button type="button" class="chip ${sc.id === state.discover.sub ? 'active' : ''}" data-subcat="${esc(sc.id)}">${esc(sc.label)}</button>`
      )
      .join('');

    wrap.querySelectorAll('[data-subcat]').forEach((btn) => {
      btn.onclick = () => {
        if (state.discover.sub === btn.dataset.subcat) return;
        state.discover.sub = btn.dataset.subcat;
        renderDiscoverSubcats();
        loadDiscoverCatalog(true);
      };
    });
  }

  async function loadDiscoverCatalog(reset = false) {
    const d = state.discover;
    if (d.loading && !reset) return;
    if (!reset && d.page >= d.totalPages) return;

    const myReqId = ++d.reqId;
    if (reset) {
      d.page = 0;
      d.totalPages = 1;
      d.totalResults = 0;
      d.items = [];
      d.seenKeys = new Set();
      $('discoverGrid').innerHTML = '<div class="muted small">Carregando catálogo completo...</div>';
      $('discoverCount').textContent = 'Buscando...';
      $('btnDiscoverLoadMore').classList.add('hidden');
    }

    d.loading = true;
    const nextPage = d.page + 1;
    try {
      const qs = new URLSearchParams({
        category: d.category,
        sub: d.sub,
        sort: d.sort,
        lang: d.lang || '',
        year: d.year || '',
        cert: d.cert || '',
        page: String(nextPage),
      });
      const data = await api(`/api/online/discover?${qs.toString()}`);
      if (myReqId !== d.reqId) return;

      d.page = data.page || nextPage;
      d.totalPages = data.totalPages || 1;
      d.totalResults = data.totalResults || 0;

      const grid = $('discoverGrid');
      if (reset) grid.innerHTML = '';

      const addedHtml = [];
      for (const it of data.results || []) {
        if (isTitleHidden(it)) continue;
        const key = it.tmdbId ? `${it.type}:tmdb:${it.tmdbId}` : `${it.type}:${it.source || 'ext'}:${it.anilistId || it.title}`;
        if (d.seenKeys.has(key)) continue;
        d.seenKeys.add(key);
        const idx = d.items.push(it) - 1;
        addedHtml.push(renderCardHtml(it, idx));
      }

      if (addedHtml.length) {
        grid.insertAdjacentHTML('beforeend', addedHtml.join(''));
        bindCardClicks(grid, d.items);
      } else if (reset && !d.items.length) {
        grid.innerHTML = '<div class="empty-state"><p class="muted">Nenhum título encontrado nesta subcategoria.</p></div>';
      }

      $('discoverCount').textContent = d.totalResults
        ? `${formatNumber(d.items.length)} exibidos de ${formatNumber(d.totalResults)} títulos disponíveis`
        : `${formatNumber(d.items.length)} títulos`;

      const hasMore = d.page < d.totalPages;
      $('btnDiscoverLoadMore').classList.toggle('hidden', !hasMore);
      $('btnDiscoverLoadMore').textContent = `Carregar mais (página ${d.page + 1} de ${d.totalPages})`;
    } catch (err) {
      if (myReqId === d.reqId && reset) {
        $('discoverGrid').innerHTML = `<div class="muted small">Erro ao carregar catálogo: ${esc(err.message)}</div>`;
      }
    } finally {
      if (myReqId === d.reqId) d.loading = false;
    }
  }

  // ---------- Acervo: Internet Archive + Meus Links & Repositórios ----------
  async function loadArchiveCatalog(reset = true) {
    const ar = state.acervo;
    const grid = $('acervoGrid');
    if (reset) {
      ar.page = 1;
      ar.items = [];
      grid.innerHTML = '<div class="muted small">Consultando Internet Archive...</div>';
      $('btnArchiveLoadMore').classList.add('hidden');
    } else {
      ar.page += 1;
    }

    try {
      const qs = new URLSearchParams({
        q: ar.query || '',
        collection: ar.collection || '',
        page: String(ar.page),
      });
      const data = await api(`/api/archive/search?${qs.toString()}`);
      ar.totalResults = data.totalResults || 0;
      if (reset) grid.innerHTML = '';

      const added = [];
      for (const it of data.results || []) {
        const idx = ar.items.push(it) - 1;
        added.push(renderCardHtml(it, idx));
      }
      if (added.length) {
        grid.insertAdjacentHTML('beforeend', added.join(''));
        bindCardClicks(grid, ar.items);
      } else if (reset) {
        grid.innerHTML = '<div class="empty-state"><p class="muted">Nenhum vídeo encontrado no Internet Archive.</p></div>';
      }
      $('btnArchiveLoadMore').classList.toggle('hidden', ar.items.length >= ar.totalResults || !added.length);
    } catch (err) {
      if (reset) grid.innerHTML = `<div class="muted small">Erro Archive: ${esc(err.message)}</div>`;
    }
  }

  async function loadAcervoCustom() {
    const grid = $('acervoGrid');
    $('btnArchiveLoadMore').classList.add('hidden');
    try {
      const [items, repos] = await Promise.all([api('/api/custom/items'), api('/api/custom/repos')]);
      state.acervo.customItems = items || [];
      state.acervo.repos = repos || [];

      const reposList = $('customReposList');
      reposList.innerHTML = state.acervo.repos.length
        ? state.acervo.repos
            .map(
              (r) => `
              <div class="repo-row">
                <div>
                  <strong>${esc(r.name)}</strong>
                  <div class="muted small">${esc(r.kind)} · ${r.item_count || 0} itens</div>
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-glass btn-sm" data-sync-repo="${r.id}">↻</button>
                  <button type="button" class="btn btn-danger btn-sm" data-del-repo="${r.id}">✕</button>
                </div>
              </div>`
            )
            .join('')
        : '<div class="muted small">Nenhum repositório conectado ainda.</div>';

      reposList.querySelectorAll('[data-sync-repo]').forEach((b) => {
        b.onclick = async () => {
          toast('Sincronizando repositório...');
          try {
            const res = await api(`/api/custom/repos/${Number(b.dataset.syncRepo)}/sync`, { method: 'POST' });
            toast(`Sincronizado! ${res.imported} itens importados.`, 'success');
            loadAcervoCustom();
          } catch (err) {
            toast(err.message);
          }
        };
      });
      reposList.querySelectorAll('[data-del-repo]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('Remover este repositório e seus itens importados?')) return;
          await api(`/api/custom/repos/${Number(b.dataset.delRepo)}`, { method: 'DELETE' });
          toast('Repositório removido.');
          loadAcervoCustom();
        };
      });

      if (!state.acervo.customItems.length) {
        grid.innerHTML = '<div class="empty-state"><p class="muted">Adicione links de filmes, séries ou conecte um repositório acima.</p></div>';
        return;
      }
      grid.innerHTML = state.acervo.customItems.map((it, i) => renderCardHtml(it, i)).join('');
      bindCardClicks(grid, state.acervo.customItems);
    } catch (err) {
      grid.innerHTML = `<div class="muted small">Erro: ${esc(err.message)}</div>`;
    }
  }

  async function loadAcervoOffline() {
    const grid = $('acervoGrid');
    $('btnArchiveLoadMore').classList.add('hidden');
    clearTimeout(state.acervo.dlTimer);
    try {
      const list = await api('/api/downloads');
      state.acervo.downloads = list || [];
      if (!list.length) {
        grid.innerHTML = '<div class="empty-state"><p class="muted">Nenhum vídeo baixado ainda. Abra qualquer item do Internet Archive ou link direto MP4 e clique em <strong>↓ Baixar</strong> no topo do player.</p></div>';
        return;
      }
      const mapped = list.map((d) => ({
        id: d.id,
        source: 'offline',
        title: d.title,
        type: d.media_type === 'tv' ? 'tv' : 'movie',
        year: d.year || '',
        poster: d.poster || '',
        overview: d.overview || '',
        streamUrl: d.localUrl,
        status: d.status,
        fileSize: d.file_size,
        downloadedBytes: d.downloaded_bytes,
      }));
      state.acervo.downloads = mapped;
      grid.innerHTML = mapped
        .map((it, i) => {
          const pct = it.fileSize > 0 ? Math.min(100, Math.round((it.downloadedBytes / it.fileSize) * 100)) : it.status === 'ready' ? 100 : 0;
          const tag = it.status === 'ready' ? 'Offline' : it.status === 'error' ? 'Erro' : `${pct}%`;
          return renderCardHtml(it, i, tag);
        })
        .join('');
      bindCardClicks(grid, mapped);

      if (list.some((d) => d.status === 'downloading')) {
        state.acervo.dlTimer = setTimeout(() => {
          if (state.section === 'acervo' && state.acervo.tab === 'offline') loadAcervoOffline();
        }, 1800);
      }
    } catch (err) {
      grid.innerHTML = `<div class="muted small">Erro ao listar downloads: ${esc(err.message)}</div>`;
    }
  }

  function renderAcervoView() {
    const tab = state.acervo.tab;
    $('acervoArchivePane').classList.toggle('hidden', tab !== 'archive');
    $('acervoCustomPane').classList.toggle('hidden', tab !== 'custom');
    document.querySelectorAll('[data-acervo-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.acervoTab === tab);
    });
    clearTimeout(state.acervo.dlTimer);
    if (tab === 'archive') loadArchiveCatalog(true);
    else if (tab === 'custom') loadAcervoCustom();
    else loadAcervoOffline();
  }

  // ---------- Home Rows & View Switcher ----------
  async function fetchRow(kind) {
    if (state.rowCache.has(kind)) return state.rowCache.get(kind);
    const data = await api(`/api/online/row?kind=${encodeURIComponent(kind)}`);
    const items = data.results || [];
    if (items.length) state.rowCache.set(kind, items);
    return items;
  }

  function setSection(sec, initialSub = 'all') {
    state.section = sec;
    state.searchQuery = '';
    state.search.personId = null;
    $('searchInput').value = '';
    document.querySelectorAll('.nav-link').forEach((b) => {
      b.classList.toggle('active', b.dataset.section === sec);
    });
    document.querySelectorAll('.mnav-btn').forEach((b) => {
      const matches = (b.dataset.match || b.dataset.section || '').split(',');
      b.classList.toggle('active', matches.includes(sec));
    });
    document.querySelectorAll('.mobile-cat-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.section === sec);
    });
    if (DISCOVER_CONFIG[sec]) {
      state.discover.category = sec;
      state.discover.sub = initialSub || 'all';
    }
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function renderCurrentView() {
    const hasKey = Boolean(state.info?.hasTmdbKey);
    $('tmdbKeyBanner').classList.toggle('hidden', hasKey || state.section === 'acervo');

    const heroEl = $('heroSection');
    const discoverEl = $('discoverSection');
    const acervoEl = $('acervoSection');
    const searchEl = $('searchResultsSection');
    const rowsEl = $('onlineRowsSection');

    if (state.searchQuery || state.search.personId || state.search.year) {
      heroEl.classList.add('hidden');
      discoverEl.classList.add('hidden');
      acervoEl.classList.add('hidden');
      rowsEl.classList.add('hidden');
      searchEl.classList.remove('hidden');
      return;
    }

    searchEl.classList.add('hidden');
    acervoEl.classList.add('hidden');

    if (state.section === 'acervo') {
      heroEl.classList.add('hidden');
      discoverEl.classList.add('hidden');
      rowsEl.classList.add('hidden');
      acervoEl.classList.remove('hidden');
      renderAcervoView();
      return;
    }

    if (state.section === 'watchlist') {
      heroEl.classList.add('hidden');
      discoverEl.classList.add('hidden');
      rowsEl.classList.remove('hidden');
      state.renderedItems = [];
      const tab = state.watchlistTab || 'favorites';
      const downloads = await api('/api/downloads').catch(() => []);
      const favCount = (state.favorites || []).length;
      const laterCount = (state.watchlist || []).length;
      const waitCount = (state.waitlist || []).length;
      const dlCount = (downloads || []).length;

      let bodyHtml = '';
      if (tab === 'downloads') {
        if (!dlCount) {
          bodyHtml = `
            <div class="empty-state">
              <h3>Nenhum download ainda</h3>
              <p class="muted small">Abra um título do Internet Archive ou link direto no Electron e clique em <strong>↓ Baixar</strong>.</p>
            </div>`;
        } else {
          bodyHtml = `<div class="poster-grid">${downloads
            .map((d) => {
              const pct = d.totalBytes > 0 ? Math.round((d.downloadedBytes / d.totalBytes) * 100) : d.status === 'done' ? 100 : 0;
              const badge = d.status === 'done' ? '✓ Baixado' : d.status === 'error' ? 'Erro' : `Baixando ${pct}%`;
              const idx = state.renderedItems.push({
                source: 'offline',
                id: d.id,
                title: d.title,
                type: d.type || 'movie',
                year: d.year || '',
                poster: d.poster || '',
                overview: d.overview || '',
                streamUrl: d.streamUrl || '',
                status: d.status,
              }) - 1;
              return renderCardHtml(state.renderedItems[idx], idx, badge);
            })
            .join('')}</div>`;
        }
      } else {
        const list = tab === 'favorites' ? state.favorites || [] : tab === 'waitlist' ? state.waitlist || [] : state.watchlist || [];
        if (!list.length) {
          const emptyMsg =
            tab === 'favorites'
              ? 'Nenhum favorito ainda. Abra um título e clique em <strong>🤍 Favoritar</strong>.'
              : tab === 'waitlist'
                ? 'Sua Lista de Espera está vazia. Marque títulos futuros com <strong>🔔 Lista de Espera</strong> para receber notificação no lançamento.'
                : 'Nenhum título em Ver mais tarde. Clique em <strong>+ Minha Lista</strong> em qualquer título.';
          bodyHtml = `<div class="empty-state"><h3>Lista vazia</h3><p class="muted small">${emptyMsg}</p></div>`;
        } else {
          bodyHtml = `<div class="poster-grid">${list
            .map((it) => {
              const badge = tab === 'waitlist' ? (it.releaseDate ? `🔔 ${it.releaseDate}` : '🔔 Aguardando') : '';
              return renderCardHtml(it, state.renderedItems.push(it) - 1, badge);
            })
            .join('')}</div>`;
        }
      }

      rowsEl.innerHTML = `
        <div class="discover-header glass-panel" style="margin-bottom:18px;">
          <div class="discover-header-top">
            <h2 style="margin:0;">Minhas Listas</h2>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="chip ${tab === 'favorites' ? 'active' : ''}" data-wl-tab="favorites">Favoritos (${favCount})</button>
              <button type="button" class="chip ${tab === 'later' ? 'active' : ''}" data-wl-tab="later">Ver mais tarde (${laterCount})</button>
              <button type="button" class="chip ${tab === 'waitlist' ? 'active' : ''}" data-wl-tab="waitlist">Lista de espera (${waitCount})</button>
              <button type="button" class="chip ${tab === 'downloads' ? 'active' : ''}" data-wl-tab="downloads">Baixados (${dlCount})</button>
            </div>
          </div>
        </div>
        ${bodyHtml}`;

      rowsEl.querySelectorAll('[data-wl-tab]').forEach((b) => {
        b.onclick = () => {
          state.watchlistTab = b.dataset.wlTab;
          renderCurrentView();
        };
      });
      bindCardClicks(rowsEl, state.renderedItems);
      return;
    }

    if (!hasKey) {
      heroEl.classList.add('hidden');
      discoverEl.classList.add('hidden');
      rowsEl.classList.remove('hidden');
      rowsEl.innerHTML = `
        <div class="empty-state">
          <h3>Catálogo TMDB aguardando chave API</h3>
          <p class="muted small">Configure sua chave gratuita do TMDB em <strong>⚙ Configurações</strong> ou acesse a aba <strong>Acervo</strong>.</p>
          <button type="button" id="emptyOpenSettings" class="btn btn-accent" style="margin-top:14px;">⚙ Configurar TMDB</button>
        </div>`;
      $('emptyOpenSettings').onclick = openSettingsModal;
      return;
    }

    if (DISCOVER_CONFIG[state.section]) {
      heroEl.classList.add('hidden');
      rowsEl.classList.add('hidden');
      discoverEl.classList.remove('hidden');
      renderDiscoverSubcats();
      loadDiscoverCatalog(true);
      return;
    }

    // Início -> Hero + Fileiras sem scrollbars (com setas discretas no hover)
    discoverEl.classList.add('hidden');
    rowsEl.classList.remove('hidden');
    rowsEl.innerHTML = '<div class="muted small" style="padding:20px 0;">Carregando catálogo online...</div>';

    const loaded = await Promise.all(
      HOME_ROWS.map((def) =>
        fetchRow(def.kind)
          .then((items) => ({ ...def, items }))
          .catch(() => ({ ...def, items: [] }))
      )
    );

    state.renderedItems = [];
    const htmlBlocks = [];

    const seenHero = new Set();
    const heroCandidates = loaded
      .flatMap((r) => r.items)
      .filter((it) => {
        if (!it || !(it.backdrop || it.poster)) return false;
        const k = `${it.type}:${it.tmdbId || it.title}`;
        if (seenHero.has(k)) return false;
        seenHero.add(k);
        return true;
      })
      .slice(0, 5);
    renderHero(heroCandidates.length ? heroCandidates : null);

    if (state.history.length) {
      htmlBlocks.push(`
        <div class="online-row">
          <div class="online-row-head"><h3 class="online-row-title">⏱ Continuar / Recentes</h3></div>
          <div class="online-row-wrap">
            <button type="button" class="row-nav-btn row-nav-left" data-row-scroll="-1" aria-label="Anterior">‹</button>
            <div class="online-row-scroll">
              ${state.history
                .map((it) => {
                  const tag = it.type === 'tv' ? `T${it.season || 1}·E${it.episode || 1}` : 'Retomar';
                  return renderCardHtml(it, state.renderedItems.push(it) - 1, tag);
                })
                .join('')}
            </div>
            <button type="button" class="row-nav-btn row-nav-right" data-row-scroll="1" aria-label="Próximo">›</button>
          </div>
        </div>`);
    }

    // Fileiras inteligentes multi-semente com motivo transparente (Para Você + por semente)
    const recShelves = Array.isArray(state.recommendations?.shelves) && state.recommendations.shelves.length
      ? state.recommendations.shelves
      : state.recommendations?.results?.length
        ? [{ title: 'Recomendado para você', reason: state.recommendations.reason || '', results: state.recommendations.results }]
        : [];
    for (const sh of recShelves) {
      const visibleRecs = (sh.results || []).filter((it) => !isTitleHidden(it));
      if (!visibleRecs.length) continue;
      htmlBlocks.push(`
        <div class="online-row">
          <div class="online-row-head">
            <h3 class="online-row-title">${esc(sh.title || 'Recomendado para você')}</h3>
            ${sh.reason ? `<span class="muted small">${esc(sh.reason)}</span>` : ''}
          </div>
          <div class="online-row-wrap">
            <button type="button" class="row-nav-btn row-nav-left" data-row-scroll="-1" aria-label="Anterior">‹</button>
            <div class="online-row-scroll">
              ${visibleRecs.map((it) => renderCardHtml(it, state.renderedItems.push(it) - 1)).join('')}
            </div>
            <button type="button" class="row-nav-btn row-nav-right" data-row-scroll="1" aria-label="Próximo">›</button>
          </div>
        </div>`);
    }

    for (const r of loaded) {
      const visibleItems = r.items.filter((it) => !isTitleHidden(it));
      if (!visibleItems.length) continue;
      htmlBlocks.push(`
        <div class="online-row">
          <div class="online-row-head">
            <h3 class="online-row-title">${r.label}</h3>
            ${
              r.jump
                ? `<button type="button" class="row-see-all" data-jump-sec="${r.jump.section}" data-jump-sub="${r.jump.sub}">Ver todos →</button>`
                : ''
            }
          </div>
          <div class="online-row-wrap">
            <button type="button" class="row-nav-btn row-nav-left" data-row-scroll="-1" aria-label="Anterior">‹</button>
            <div class="online-row-scroll">
              ${visibleItems.map((it) => renderCardHtml(it, state.renderedItems.push(it) - 1)).join('')}
            </div>
            <button type="button" class="row-nav-btn row-nav-right" data-row-scroll="1" aria-label="Próximo">›</button>
          </div>
        </div>`);
    }

    rowsEl.innerHTML = htmlBlocks.length
      ? htmlBlocks.join('')
      : '<div class="empty-state"><p class="muted">Nenhum título carregado. Verifique sua conexão ou chave TMDB.</p></div>';
    bindCardClicks(rowsEl, state.renderedItems);

    rowsEl.querySelectorAll('[data-row-scroll]').forEach((btn) => {
      btn.onclick = () => {
        const scroller = btn.parentElement?.querySelector('.online-row-scroll');
        if (!scroller) return;
        const dir = Number(btn.dataset.rowScroll) || 1;
        scroller.scrollBy({ left: dir * Math.max(420, Math.round(scroller.clientWidth * 0.75)), behavior: 'smooth' });
      };
    });

    rowsEl.querySelectorAll('[data-jump-sec]').forEach((btn) => {
      btn.onclick = () => {
        closePlayer();
        setSection(btn.dataset.jumpSec, btn.dataset.jumpSub);
      };
    });
  }

  // ---------- Busca Avançada (Título, Ator/Diretor, Ano, "Exato", Archive & Links) ----------
  async function openPersonFilmography(personId, personName = '') {
    closePlayer();
    state.search.personId = personId;
    state.searchQuery = '';
    $('heroSection').classList.add('hidden');
    $('discoverSection').classList.add('hidden');
    $('acervoSection').classList.add('hidden');
    $('onlineRowsSection').classList.add('hidden');
    $('searchResultsSection').classList.remove('hidden');
    $('searchPeopleWrap').classList.add('hidden');
    $('searchArchiveWrap').classList.add('hidden');
    $('btnSearchLoadMore').classList.add('hidden');
    $('searchResultsHeading').textContent = `Filmografia · ${personName || 'Artista'}`;
    $('searchResultsSub').textContent = 'Carregando filmes e séries...';
    $('searchResultsGrid').innerHTML = '';
    $('personBanner').classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const data = await api(`/api/online/person?id=${personId}`);
      const p = data.person;
      $('searchResultsHeading').textContent = `Filmografia · ${p.name}`;
      $('searchResultsSub').textContent = `${data.results.length} obras encontradas`;
      const banner = $('personBanner');
      banner.classList.remove('hidden');
      banner.innerHTML = `
        ${p.photo ? `<img src="${esc(p.photo)}" alt="${esc(p.name)}" />` : ''}
        <div>
          <h3 style="margin:0 0 4px;">${esc(p.name)}</h3>
          <div class="muted small" style="margin-bottom:6px;">
            ${esc(p.department || '')} ${p.birthday ? `· Nasc.: ${esc(p.birthday)}` : ''} ${p.placeOfBirth ? `· ${esc(p.placeOfBirth)}` : ''}
          </div>
          ${p.biography ? `<p class="muted small" style="margin:0; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden;">${esc(p.biography)}</p>` : ''}
        </div>`;

      state.search.items = data.results || [];
      const grid = $('searchResultsGrid');
      grid.innerHTML = state.search.items.map((it, i) => renderCardHtml(it, i)).join('');
      bindCardClicks(grid, state.search.items);
    } catch (err) {
      $('searchResultsSub').textContent = `Erro: ${err.message}`;
    }
  }

  async function runCatalogSearch(query, reset = true) {
    const q = String(query ?? state.search.query ?? '').trim();
    const s = state.search;
    s.personId = null;
    $('personBanner').classList.add('hidden');

    if (!q && !s.year) {
      state.searchQuery = '';
      s.query = '';
      renderCurrentView();
      return;
    }

    if (!reset && (s.loading || s.page >= s.totalPages)) return;

    state.searchQuery = q;
    const myReqId = ++s.reqId;

    if (reset) {
      s.query = q;
      s.page = 0;
      s.totalPages = 1;
      s.totalResults = 0;
      s.items = [];
      s.archiveItems = [];
      s.seenKeys = new Set();
      $('heroSection').classList.add('hidden');
      $('discoverSection').classList.add('hidden');
      $('acervoSection').classList.add('hidden');
      $('onlineRowsSection').classList.add('hidden');
      $('searchResultsSection').classList.remove('hidden');
      $('searchResultsHeading').textContent = q ? `Resultados para ${q}` : `Resultados do ano ${s.year}`;
      $('searchResultsSub').textContent = 'Buscando...';
      $('searchResultsGrid').innerHTML = '';
      $('searchPeopleWrap').classList.add('hidden');
      $('searchArchiveWrap').classList.add('hidden');
      $('searchCorrectionNotice')?.classList.add('hidden');
      $('btnSearchLoadMore').classList.add('hidden');
    }

    s.loading = true;
    const nextPage = s.page + 1;
    try {
      const qs = new URLSearchParams({
        q,
        scope: s.scope,
        media: s.media,
        year: s.year,
        minRating: s.minRating,
        page: String(nextPage),
      });
      const data = await api(`/api/online/search?${qs.toString()}`);
      if (myReqId !== s.reqId) return;

      $('searchExactBadge').classList.toggle('hidden', !data.exactMode);

      const correctionEl = $('searchCorrectionNotice');
      if (reset && correctionEl) {
        if (data.fallbackUsed && data.correctedFrom && data.effectiveQuery) {
          correctionEl.innerHTML = `
            <span>Mostrando resultados aproximados para <strong>${esc(data.effectiveQuery)}</strong> (em vez de <em>${esc(data.correctedFrom)}</em>).</span>
            <button type="button" class="search-correction-link" data-search-exact="${esc(data.correctedFrom)}">Buscar exatamente por "${esc(data.correctedFrom)}"</button>
          `;
          correctionEl.classList.remove('hidden');
          const exactBtn = correctionEl.querySelector('[data-search-exact]');
          if (exactBtn) {
            exactBtn.onclick = () => {
              const rawExact = `"${exactBtn.dataset.searchExact}"`;
              $('searchInput').value = rawExact;
              runCatalogSearch(rawExact, true);
            };
          }
        } else {
          correctionEl.classList.add('hidden');
          correctionEl.innerHTML = '';
        }
      }

      if (reset && (data.people || []).length) {
        $('searchPeopleWrap').classList.remove('hidden');
        const pList = $('searchPeopleList');
        pList.innerHTML = data.people
          .map(
            (p) => `
            <button type="button" class="cast-card" data-search-person="${p.id}" data-search-pname="${esc(p.name)}">
              ${p.photo ? `<img class="cast-avatar" src="${esc(p.photo)}" loading="lazy" alt="${esc(p.name)}" />` : '<div class="cast-avatar">🎭</div>'}
              <span class="cast-name">${esc(p.name)}</span>
              ${p.department ? `<span class="cast-role">${esc(p.department)}</span>` : ''}
            </button>`
          )
          .join('');
        pList.querySelectorAll('[data-search-person]').forEach((b) => {
          b.onclick = () => openPersonFilmography(Number(b.dataset.searchPerson), b.dataset.searchPname);
        });
      }

      s.page = data.page || nextPage;
      s.totalPages = data.totalPages || 1;
      s.totalResults = data.totalResults || 0;

      const grid = $('searchResultsGrid');
      const addedHtml = [];
      for (const it of data.results || []) {
        const key = it.tmdbId ? `${it.type}:tmdb:${it.tmdbId}` : `${it.type}:${it.source || 'ext'}:${it.anilistId || it.title}`;
        if (s.seenKeys.has(key)) continue;
        s.seenKeys.add(key);
        const idx = s.items.push(it) - 1;
        addedHtml.push(renderCardHtml(it, idx));
      }
      if (addedHtml.length) {
        grid.insertAdjacentHTML('beforeend', addedHtml.join(''));
        bindCardClicks(grid, s.items);
      } else if (reset && !s.items.length) {
        grid.innerHTML = '<div class="muted small">Nenhum título no TMDB para esse filtro. Veja também os resultados do Internet Archive abaixo.</div>';
      }

      $('searchResultsSub').textContent = data.exactMode
        ? `${formatNumber(s.items.length)} correspondência(s) exata(s)`
        : data.fallbackUsed
          ? `${formatNumber(s.items.length)} resultado(s) aproximado(s)`
          : `${formatNumber(s.items.length)} exibidos de ${formatNumber(s.totalResults)} resultados`;

      const hasMore = !data.exactMode && s.page < s.totalPages;
      $('btnSearchLoadMore').classList.toggle('hidden', !hasMore);
      $('btnSearchLoadMore').textContent = `Carregar mais resultados (${s.page}/${s.totalPages})`;

      // Na página 1, busca em paralelo também em Meus Links + Internet Archive
      if (reset && q) {
        const cleanQuery = q.replace(/^["'“”]|["'“”]$/g, '').trim();
        const isExact = Boolean(data.exactMode);
        const archiveFallbackQ = !isExact && data.fallbackUsed && data.effectiveQuery ? String(data.effectiveQuery).trim() : '';
        Promise.all([
          api(`/api/custom/items?q=${encodeURIComponent(cleanQuery)}`).catch(() => []),
          api(`/api/archive/search?q=${encodeURIComponent(cleanQuery)}&page=1`).catch(() => ({ results: [] }))
            .then((res) => (!((res?.results || []).length) && archiveFallbackQ && archiveFallbackQ.toLowerCase() !== cleanQuery.toLowerCase()
              ? api(`/api/archive/search?q=${encodeURIComponent(archiveFallbackQ)}&page=1`).catch(() => ({ results: [] }))
              : res)),
        ]).then(([customs, arData]) => {
          if (myReqId !== s.reqId) return;
          const combined = [...(customs || []), ...(arData.results || []).slice(0, 12)].filter((it) =>
            !isExact || String(it.title || '').toLowerCase().includes(cleanQuery.toLowerCase())
          );
          if (!combined.length) return;
          s.archiveItems = combined;
          $('searchArchiveWrap').classList.remove('hidden');
          const arGrid = $('searchArchiveGrid');
          arGrid.innerHTML = combined.map((it, i) => renderCardHtml(it, i)).join('');
          bindCardClicks(arGrid, s.archiveItems);
        });
      }
    } catch (err) {
      if (myReqId === s.reqId && reset) {
        $('searchResultsSub').textContent = `Erro: ${err.message}`;
      }
    } finally {
      if (myReqId === s.reqId) s.loading = false;
    }
  }

  // ---------- Profiles (Master + PIN Obrigatório + Modo Infantil) ----------
  function promptPinModal(title, desc, onConfirm) {
    $('pinUnlockTitle').textContent = title || 'Digite o PIN';
    $('pinUnlockDesc').textContent = desc || 'Este perfil está protegido por PIN.';
    $('pinUnlockInput').value = '';
    $('pinUnlockError').textContent = '';
    openModal('pinUnlockModal');
    setTimeout(() => $('pinUnlockInput').focus(), 80);

    $('pinUnlockForm').onsubmit = async (e) => {
      e.preventDefault();
      const pin = $('pinUnlockInput').value.trim();
      const errMsg = await onConfirm(pin);
      if (errMsg) {
        $('pinUnlockError').textContent = errMsg;
        return;
      }
      closeModal('pinUnlockModal');
    };
  }

  function openProfileEditor(profileToEdit = null) {
    const master = state.profiles.find((p) => p.is_master) || state.profiles[0];
    const isCreating = !profileToEdit;
    const mustSetupMasterPin = isCreating && state.profiles.length >= 1 && master && !master.has_pin;

    $('editProfileId').value = profileToEdit ? String(profileToEdit.id) : '';
    $('profileModalTitle').textContent = isCreating ? 'Criar Novo Perfil' : `Editar: ${profileToEdit.name}`;
    $('profileNameInput').value = profileToEdit ? profileToEdit.name : '';
    $('profilePinInput').value = '';
    $('newMasterPinInput').value = '';
    $('profileIsKidsInput').checked = Boolean(profileToEdit?.is_kids);
    const savedMax = ['L', '10', '12'].includes(String(profileToEdit?.max_rating)) ? String(profileToEdit.max_rating) : '12';
    $('profileMaxRatingInput').value = savedMax;
    $('profileMaxRatingInput').disabled = !$('profileIsKidsInput').checked;
    $('profileIsKidsInput').onchange = () => {
      $('profileMaxRatingInput').disabled = !$('profileIsKidsInput').checked;
    };
    $('profileKidsSection').classList.toggle('hidden', Boolean(profileToEdit?.is_master));
    $('masterPinSetupBox').classList.toggle('hidden', !mustSetupMasterPin);
    $('newMasterPinInput').required = mustSetupMasterPin;
    $('profilePinLabel').textContent = profileToEdit?.is_master
      ? 'Novo PIN do Master (4–6 dígitos — deixe vazio para manter)'
      : 'PIN deste perfil (4–6 dígitos, opcional)';

    const targetAvatar = profileToEdit?.avatar || '🎬';
    const targetColor = profileToEdit?.color || '#8b5cf6';
    $('avatarPicker').querySelectorAll('.avatar-opt').forEach((x) => x.classList.toggle('active', x.dataset.avatar === targetAvatar));
    $('colorPicker').querySelectorAll('.color-opt').forEach((x) => x.classList.toggle('active', x.dataset.color === targetColor));

    openModal('newProfileModal');
  }

  async function requireMasterPinIfNeeded(action) {
    const master = state.profiles.find((p) => p.is_master) || state.profiles[0];
    if (!master || !master.has_pin || state.unlockedMasterPin) {
      return action(state.unlockedMasterPin);
    }
    promptPinModal('PIN do Perfil Master', 'Confirme o PIN Master para gerenciar os perfis da conta.', async (pin) => {
      try {
        await api(`/api/profiles/${master.id}/verify-pin`, { method: 'POST', body: { pin } });
        state.unlockedMasterPin = pin;
        setTimeout(() => action(pin), 60);
        return '';
      } catch (err) {
        return err.message || 'PIN incorreto.';
      }
    });
  }

  async function loadProfiles() {
    const [profs, switchPin] = await Promise.all([
      api('/api/profiles'),
      api('/api/profiles/switch-pin').catch(() => ({ required: false })),
    ]);
    state.profiles = profs;
    state.profileSwitchPinRequired = Boolean(switchPin?.required);
    const savedId = Number(localStorage.getItem('plasma_profile_id') || 0);
    const found = state.profiles.find((p) => p.id === savedId) || null;
    if (found) {
      await selectProfile(found, false); // volta direto pro perfil deste dispositivo, sem escolher de novo
    } else {
      showProfileGate();
    }
  }

  function showProfileGate() {
    const grid = $('profileGrid');
    grid.innerHTML = state.profiles
      .map(
        (p) => `
        <div class="profile-card" data-profile-id="${p.id}">
          ${p.is_master ? '<span class="profile-badge-master">MASTER</span>' : p.is_kids ? `<span class="profile-badge-kids">KIDS · ${esc(kidsLimitLabel(p))}</span>` : ''}
          ${p.has_pin ? '<span class="profile-pin-dot" title="Protegido por PIN">🔒</span>' : ''}
          <div class="profile-avatar-box" style="background:${esc(p.color || '#8b5cf6')}">${esc(p.avatar || '🎬')}</div>
          <span>${esc(p.name)}</span>
        </div>`
      )
      .join('');

    grid.querySelectorAll('.profile-card').forEach((card) => {
      card.onclick = () => {
        const prof = state.profiles.find((p) => p.id === Number(card.dataset.profileId));
        if (!prof) return;
        if (prof.has_pin && state.profileSwitchPinRequired) {
          promptPinModal(`Perfil: ${prof.name}`, 'Digite o PIN deste perfil para entrar.', async (pin) => {
            try {
              const res = await api(`/api/profiles/${prof.id}/verify-pin`, { method: 'POST', body: { pin } });
              if (prof.is_master) state.unlockedMasterPin = pin;
              await selectProfile(res.profile || prof, true);
              return '';
            } catch (err) {
              return err.message || 'PIN incorreto.';
            }
          });
        } else {
          selectProfile(prof, true);
        }
      };
    });

    $('profileGate').classList.remove('hidden');
  }

  async function selectProfile(profile, showToastMsg = false) {
    state.currentProfile = profile;
    state.rowCache.clear();
    state.heroItems = [];
    state.heroItem = null;
    localStorage.setItem('plasma_profile_id', String(profile.id));
    $('profileGate').classList.add('hidden');
    $('currentProfileAvatar').textContent = profile.avatar || '🎬';
    $('currentProfileAvatar').style.background = profile.color || '#8b5cf6';
    $('currentProfileName').textContent = profile.is_kids ? `${profile.name} (${kidsLimitLabel(profile)})` : profile.name;
    applyKidsCertSelectConstraints();
    if (showToastMsg) toast(`Perfil: ${profile.name}${profile.is_kids ? ` · Kids até ${kidsLimitLabel(profile)}` : ''}`, 'success');

    const [info, watchlist, history, flags, prefs, recs, favorites, waitlistItems, userRatings] = await Promise.all([
      api('/api/info'),
      api('/api/online/watchlist').catch(() => []),
      api('/api/online/history').catch(() => []),
      api('/api/online/flags').catch(() => ({ hidden: [], watched: [] })),
      api('/api/profile/prefs').catch(() => ({})),
      api('/api/online/recommendations').catch(() => ({ reason: '', results: [] })),
      api('/api/online/favorites').catch(() => []),
      api('/api/online/waitlist').catch(() => []),
      api('/api/online/ratings').catch(() => []),
    ]);
    state.info = info;
    state.watchlist = watchlist;
    state.history = history;
    state.flags = flags;
    state.recommendations = recs;
    state.favorites = favorites;
    state.waitlist = waitlistItems;
    state.userRatings = userRatings;
    loadNotifications();
    if (prefs?.subStyle) state.prefs.subStyle = { ...state.prefs.subStyle, ...prefs.subStyle };
    if (typeof prefs?.autoNextEp === 'boolean') state.prefs.autoNextEp = prefs.autoNextEp;
    updateSubPreviewUI();
    applySubStyleCSS();
    await renderCurrentView();
  }

  // ---------- Settings (com Perfis Master, Estilo de Legendas e Títulos Ocultos) ----------
  function renderSettingsProfiles() {
    const infoEl = $('settingsProfilesInfo');
    const listEl = $('settingsProfilesList');
    const addBtn = $('btnSettingsAddProfile');
    const switchTgl = $('profileSwitchPinToggle');
    if (switchTgl) {
      switchTgl.checked = Boolean(state.profileSwitchPinRequired);
      switchTgl.disabled = !(state.profiles || []).some((p) => p.is_master && p.has_pin);
      switchTgl.onchange = () => {
        const wanted = switchTgl.checked;
        switchTgl.checked = !wanted; // só confirma depois do pin/POST
        requireMasterPinIfNeeded(async () => {
          try {
            const r = await api('/api/profiles/switch-pin', { method: 'POST', body: { required: wanted, masterPin: state.unlockedMasterPin || '' } });
            state.profileSwitchPinRequired = Boolean(r?.required);
            switchTgl.checked = Boolean(r?.required);
            toast(r?.required ? 'PIN será pedido ao trocar de perfil.' : 'Troca de perfil livre (pin só para administrar).', 'success');
          } catch (err) {
            toast(err.message);
          }
        });
      };
    }
    const isMaster = Boolean(state.currentProfile?.is_master);

    if (!isMaster) {
      infoEl.textContent = 'Apenas o perfil Master pode criar, editar ou excluir perfis da conta.';
      listEl.innerHTML = '';
      addBtn.classList.add('hidden');
      return;
    }
    infoEl.textContent = 'Você está no perfil Master. Gerencie todos os perfis independentes da conta:';
    addBtn.classList.remove('hidden');
    listEl.innerHTML = state.profiles
      .map(
        (p) => `
        <div class="repo-row">
          <div style="display:flex; align-items:center; gap:10px;">
            <span style="width:28px;height:28px;border-radius:50%;background:${esc(p.color)};display:inline-flex;align-items:center;justify-content:center;">${esc(p.avatar)}</span>
            <div>
              <strong>${esc(p.name)}</strong> ${p.is_master ? '<span class="pill-tag pill-accent">Master</span>' : ''} ${p.is_kids ? `<span class="pill-tag">Kids · ${esc(kidsLimitLabel(p))}</span>` : ''} ${p.has_pin ? '🔒' : ''}
            </div>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-glass btn-sm" data-edit-prof="${p.id}">Editar</button>
            ${!p.is_master ? `<button type="button" class="btn btn-danger btn-sm" data-del-prof="${p.id}">Excluir</button>` : ''}
          </div>
        </div>`
      )
      .join('');

    listEl.querySelectorAll('[data-edit-prof]').forEach((b) => {
      b.onclick = () => {
        const p = state.profiles.find((x) => x.id === Number(b.dataset.editProf));
        if (p) requireMasterPinIfNeeded(() => openProfileEditor(p));
      };
    });
    listEl.querySelectorAll('[data-del-prof]').forEach((b) => {
      b.onclick = () => {
        const id = Number(b.dataset.delProf);
        if (!confirm('Excluir permanentemente este perfil e seu histórico?')) return;
        requireMasterPinIfNeeded(async (pin) => {
          try {
            await api(`/api/profiles/${id}`, {
              method: 'DELETE',
              headers: pin ? { 'x-master-pin': pin } : {},
            });
            state.profiles = await api('/api/profiles');
            renderSettingsProfiles();
            toast('Perfil excluído.');
          } catch (err) {
            toast(err.message);
          }
        });
      };
    });
  }

  function renderHiddenTitlesSettings() {
    const el = $('hiddenTitlesList');
    if (!state.flags.hidden.length) {
      el.innerHTML = '<div class="muted small">Nenhum título oculto neste perfil.</div>';
      return;
    }
    el.innerHTML = state.flags.hidden
      .map(
        (h) => `
        <div class="repo-row">
          <span>${esc(h.title || `#${h.tmdbId}`)}</span>
          <button type="button" class="btn btn-glass btn-sm" data-unhide-idx="${esc(h.type)}:${h.tmdbId}">Restaurar</button>
        </div>`
      )
      .join('');
    el.querySelectorAll('[data-unhide-idx]').forEach((b) => {
      b.onclick = async () => {
        const [type, idStr] = b.dataset.unhideIdx.split(':');
        await toggleTitleFlag({ tmdbId: Number(idStr), type }, 'hidden');
        renderHiddenTitlesSettings();
      };
    });
  }

  async function openSettingsModal() {
    state.info = await api('/api/info');
    state.profiles = await api('/api/profiles');
    $('tmdbStatusText').textContent = state.info.hasTmdbKey
      ? `Chave atual salva (${state.info.tmdbKeyHint}).`
      : 'Nenhuma chave salva ainda.';

    syncAllSubStyleInputs();
    $('prefAutoNextEp').checked = state.prefs.autoNextEp !== false;

    renderSettingsProfiles();
    renderHiddenTitlesSettings();
    await refreshAdblockStatus();
    openModal('settingsModal');
  }

  // ---------- Infinite Scroll ----------
  function setupInfiniteScroll() {
    if (typeof IntersectionObserver === 'undefined') return;
    const discoverObs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !state.searchQuery && !state.search.personId && DISCOVER_CONFIG[state.section]) {
          loadDiscoverCatalog(false);
        }
      },
      { rootMargin: '500px' }
    );
    discoverObs.observe($('discoverSentinel'));

    const searchObs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && state.searchQuery && !state.search.personId) {
          runCatalogSearch(state.searchQuery, false);
        }
      },
      { rootMargin: '500px' }
    );
    searchObs.observe($('searchSentinel'));
  }

  // ---------- Events ----------
  function bindEvents() {
    window.addEventListener('scroll', () => {
      $('navbar').classList.toggle('scrolled', window.scrollY > 12);
    });

    // QUALQUER ação na barra superior fecha/oculta o player
    $('brandBtn').onclick = () => {
      closePlayer();
      setSection('all');
    };

    document.querySelectorAll('.nav-link').forEach((btn) => {
      btn.onclick = () => {
        closePlayer();
        setSection(btn.dataset.section);
      };
    });

    let searchDebounce = null;
    $('searchInput').addEventListener('focus', () => {
      if (state.player.open) closePlayer();
    });
    $('searchInput').addEventListener('input', (e) => {
      if (state.player.open) closePlayer();
      clearTimeout(searchDebounce);
      const val = e.target.value;
      if (!val.trim() && !state.search.year) {
        runCatalogSearch('', true);
        return;
      }
      searchDebounce = setTimeout(() => runCatalogSearch(val, true), 420);
    });
    $('searchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.player.open) closePlayer();
        clearTimeout(searchDebounce);
        runCatalogSearch($('searchInput').value, true);
      }
    });
    $('btnClearSearch').onclick = () => {
      $('searchInput').value = '';
      $('searchYearInput').value = '';
      $('searchMediaSelect').value = 'all';
      $('searchMinRating').value = '0';
      state.search.year = '';
      state.search.media = 'all';
      state.search.minRating = '0';
      state.search.scope = 'all';
      state.search.personId = null;
      document.querySelectorAll('[data-search-scope]').forEach((b) => b.classList.toggle('active', b.dataset.searchScope === 'all'));
      document.querySelector('.nav-shell')?.classList.remove('search-open');
      runCatalogSearch('', true);
    };

    // Busca expansível no mobile
    const navShellEl = document.querySelector('.nav-shell');
    const mobileSearchOpenBtn = $('btnMobileSearchToggle');
    const mobileSearchCloseBtn = $('btnMobileSearchClose');
    if (mobileSearchOpenBtn && navShellEl) {
      mobileSearchOpenBtn.onclick = () => {
        if (state.player.open) closePlayer();
        navShellEl.classList.add('search-open');
        setTimeout(() => $('searchInput')?.focus(), 40);
      };
    }
    if (mobileSearchCloseBtn && navShellEl) {
      mobileSearchCloseBtn.onclick = () => {
        navShellEl.classList.remove('search-open');
        $('searchInput')?.blur();
      };
    }

    // Abas rápidas Filmes / Séries / Animes (mobile)
    document.querySelectorAll('.mobile-cat-tab').forEach((tab) => {
      tab.onclick = () => {
        closePlayer();
        setSection(tab.dataset.section);
      };
    });

    // Filtros recolhíveis no mobile (Catálogo e Busca)
    const toggleDiscoverFiltersBtn = $('btnToggleDiscoverFilters');
    const discoverSortWrap = $('discoverSortWrap');
    if (toggleDiscoverFiltersBtn && discoverSortWrap) {
      toggleDiscoverFiltersBtn.onclick = () => {
        const open = discoverSortWrap.classList.toggle('open');
        toggleDiscoverFiltersBtn.classList.toggle('active', open);
        toggleDiscoverFiltersBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
    }
    const toggleSearchFiltersBtn = $('btnToggleSearchFilters');
    const searchFiltersExtra = $('searchFiltersExtra');
    if (toggleSearchFiltersBtn && searchFiltersExtra) {
      toggleSearchFiltersBtn.onclick = () => {
        const open = searchFiltersExtra.classList.toggle('open');
        toggleSearchFiltersBtn.classList.toggle('active', open);
        toggleSearchFiltersBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
    }

    // Filtros de busca avançada
    document.querySelectorAll('[data-search-scope]').forEach((btn) => {
      btn.onclick = () => {
        state.search.scope = btn.dataset.searchScope;
        document.querySelectorAll('[data-search-scope]').forEach((b) => b.classList.toggle('active', b === btn));
        runCatalogSearch($('searchInput').value, true);
      };
    });
    $('searchMediaSelect').onchange = () => {
      state.search.media = $('searchMediaSelect').value;
      runCatalogSearch($('searchInput').value, true);
    };
    $('searchYearInput').onchange = () => {
      state.search.year = $('searchYearInput').value.trim();
      runCatalogSearch($('searchInput').value, true);
    };
    $('searchMinRating').onchange = () => {
      state.search.minRating = $('searchMinRating').value;
      runCatalogSearch($('searchInput').value, true);
    };

    // Discover
    $('discoverSortSelect').onchange = () => {
      state.discover.sort = $('discoverSortSelect').value;
      loadDiscoverCatalog(true);
    };
    $('discoverLangSelect').onchange = () => {
      state.discover.lang = $('discoverLangSelect').value;
      loadDiscoverCatalog(true);
    };
    $('discoverYearInput').onchange = () => {
      state.discover.year = $('discoverYearInput').value.trim();
      loadDiscoverCatalog(true);
    };
    $('discoverCertSelect').onchange = () => {
      state.discover.cert = $('discoverCertSelect').value;
      loadDiscoverCatalog(true);
    };
    $('btnDiscoverLoadMore').onclick = () => loadDiscoverCatalog(false);
    $('btnSearchLoadMore').onclick = () => runCatalogSearch(state.searchQuery, false);

    // Acervo (Internet Archive + Meus Links & Repositórios)
    document.querySelectorAll('[data-acervo-tab]').forEach((btn) => {
      btn.onclick = () => {
        state.acervo.tab = btn.dataset.acervoTab;
        renderAcervoView();
      };
    });
    $('archiveSearchForm').onsubmit = (e) => {
      e.preventDefault();
      state.acervo.query = $('archiveQueryInput').value.trim();
      loadArchiveCatalog(true);
    };
    document.querySelectorAll('[data-ar-col]').forEach((btn) => {
      btn.onclick = () => {
        state.acervo.collection = btn.dataset.arCol;
        document.querySelectorAll('[data-ar-col]').forEach((b) => b.classList.toggle('active', b === btn));
        loadArchiveCatalog(true);
      };
    });
    $('btnArchiveLoadMore').onclick = () => loadArchiveCatalog(false);

    $('ciType').onchange = () => {
      $('ciEpisodesWrap').classList.toggle('hidden', $('ciType').value !== 'tv');
    };
    $('addCustomItemForm').onsubmit = async (e) => {
      e.preventDefault();
      const rawEps = $('ciEpisodes').value
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line, i) => {
          const parts = line.split('|').map((s) => s.trim());
          if (parts.length >= 2) return { name: parts[0], url: parts[1] };
          return { name: `Episódio ${i + 1}`, url: parts[0] };
        });
      try {
        await api('/api/custom/items', {
          method: 'POST',
          body: {
            title: $('ciTitle').value.trim(),
            type: $('ciType').value,
            year: $('ciYear').value.trim(),
            url: $('ciUrl').value.trim(),
            poster: $('ciPoster').value.trim(),
            description: $('ciDesc').value.trim(),
            episodes: rawEps,
          },
        });
        $('addCustomItemForm').reset();
        $('ciEpisodesWrap').classList.add('hidden');
        toast('Mídia adicionada à sua biblioteca!', 'success');
        loadAcervoCustom();
      } catch (err) {
        toast(err.message);
      }
    };
    $('addCustomRepoForm').onsubmit = async (e) => {
      e.preventDefault();
      toast('Adicionando e sincronizando repositório...');
      try {
        const res = await api('/api/custom/repos', {
          method: 'POST',
          body: {
            name: $('crName').value.trim(),
            kind: $('crKind').value,
            url: $('crUrl').value.trim(),
          },
        });
        $('addCustomRepoForm').reset();
        toast(
          res.warning ? `Salvo com aviso: ${res.warning}` : `Repositório conectado! ${res.imported} itens importados.`,
          res.warning ? 'info' : 'success'
        );
        loadAcervoCustom();
      } catch (err) {
        toast(err.message);
      }
    };

    // Top bar settings & profile
    $('btnSettings').onclick = () => {
      closePlayer();
      openSettingsModal();
    };
    $('btnBannerSettings').onclick = openSettingsModal;
    $('btnProfileSwitch').onclick = () => {
      closePlayer();
      showProfileGate();
    };
    $('btnAddProfileOpen').onclick = () => requireMasterPinIfNeeded(() => openProfileEditor(null));
    $('btnManageProfilesGate').onclick = () => requireMasterPinIfNeeded(() => {
      showProfileGate();
      openSettingsModal();
    });
    $('btnSettingsAddProfile').onclick = () => requireMasterPinIfNeeded(() => openProfileEditor(null));

    // Atalhos rápidos no Player (-10s / +10s / Visto / Download)
    $('btnSeekBack10').onclick = () => seekActivePlayer(-10);
    $('btnSeekFwd10').onclick = () => seekActivePlayer(10);
    $('btnPlayerWatched').onclick = () => toggleTitleFlag(state.player.item, 'watched');
    $('btnPlayerDownload').onclick = async () => {
      const it = state.player.item;
      const url = state.player.currentUrl;
      if (!it || !url || !/^https?:\/\//i.test(url)) return toast('Download disponível apenas para Internet Archive ou links diretos.');
      try {
        await api('/api/downloads', {
          method: 'POST',
          body: { title: it.title, type: it.type, year: it.year, poster: it.poster, overview: it.overview, url },
        });
        toast('Download iniciado! Acompanhe em Acervo → Downloads Offline.', 'success');
      } catch (err) {
        toast(err.message);
      }
    };

    // Preview ao vivo e salvamento da personalização de legendas (Configurações E direto no Player CC!)
    let subStylePushTimer = null;
    let subStyleAutoSaveTimer = null;
    const pushStyleToEmbedIfActive = () => {
      if (!isElectron || state.player.kind !== 'embed' || !state.player.activeSubVtt) return;
      const wcId = getActiveWebviewId();
      if (!wcId) return;
      window.plasmaBridge.setPlayerSubtitleTrack(wcId, {
        mode: 'external',
        label: state.player.activeSubLabel,
        language: state.player.activeSubLang,
        vttText: state.player.activeSubVtt,
        delaySec: state.player.subDelay,
        cueStyle: state.prefs.subStyle,
      }).catch(() => {});
    };
    const applySubStyleChange = (fromPlayer = false) => {
      const p = fromPlayer ? 'pSub' : 'sub';
      const g = (suffix, fb) => ($(`${p}${suffix}`)?.value ?? fb);
      state.prefs.subStyle = {
        fontSize: Number(g('SizeRange', 1.05)),
        fontFamily: g('FontSelect', 'Inter, -apple-system, sans-serif'),
        color: g('ColorInput', '#ffffff'),
        textOpacity: Number(g('TextOpRange', 1)),
        bgColor: g('BgColorInput', '#000000'),
        bgOpacity: Number(g('BgOpRange', 0.72)),
        bottomPct: Math.max(0, Math.min(85, Number(g('BottomRange', 4)))),
      };
      syncAllSubStyleInputs();
      applySubStyleCSS();
      clearTimeout(subStylePushTimer);
      subStylePushTimer = setTimeout(pushStyleToEmbedIfActive, 160);
      clearTimeout(subStyleAutoSaveTimer);
      subStyleAutoSaveTimer = setTimeout(() => {
        api('/api/profile/prefs', { method: 'POST', body: state.prefs }).catch(() => {});
      }, 900);
    };
    const syncSubStyleFromInputs = () => applySubStyleChange(false);
    ['subSizeRange', 'subFontSelect', 'subColorInput', 'subTextOpRange', 'subBgColorInput', 'subBgOpRange', 'subBottomRange'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => applySubStyleChange(false));
      el.addEventListener('change', () => applySubStyleChange(false));
    });
    ['pSubSizeRange', 'pSubFontSelect', 'pSubColorInput', 'pSubTextOpRange', 'pSubBgColorInput', 'pSubBgOpRange', 'pSubBottomRange'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => applySubStyleChange(true));
      el.addEventListener('change', () => applySubStyleChange(true));
    });
    const setCapTab = (tab) => {
      const isStyle = tab === 'style';
      $('btnCapTabTracks')?.classList.toggle('active', !isStyle);
      $('btnCapTabStyle')?.classList.toggle('active', isStyle);
      $('capPaneTracks')?.classList.toggle('hidden', isStyle);
      $('capPaneStyle')?.classList.toggle('hidden', !isStyle);
      if (isStyle) syncAllSubStyleInputs();
    };
    $('btnCapTabTracks')?.addEventListener('click', () => setCapTab('tracks'));
    $('btnCapTabStyle')?.addEventListener('click', () => setCapTab('style'));
    $('btnPSubStyleReset')?.addEventListener('click', () => {
      state.prefs.subStyle = {
        fontSize: 1.05,
        fontFamily: 'Inter, -apple-system, sans-serif',
        color: '#ffffff',
        textOpacity: 1,
        bgColor: '#000000',
        bgOpacity: 0.72,
        bottomPct: 4,
      };
      syncAllSubStyleInputs();
      applySubStyleCSS();
      pushStyleToEmbedIfActive();
      api('/api/profile/prefs', { method: 'POST', body: state.prefs }).catch(() => {});
      toast('Estilo das legendas restaurado para o padrão.', 'info');
    });
    $('btnPSubStyleSave')?.addEventListener('click', async () => {
      applySubStyleChange(true);
      try {
        await api('/api/profile/prefs', { method: 'POST', body: state.prefs });
        toast('Estilo das legendas salvo neste perfil!', 'success');
      } catch (err) {
        toast(err.message);
      }
    });
    $('btnSaveSubPrefs').onclick = async () => {
      syncSubStyleFromInputs();
      state.prefs.autoNextEp = $('prefAutoNextEp').checked;
      try {
        await api('/api/profile/prefs', { method: 'POST', body: state.prefs });
        toast('Preferências de legenda salvas neste perfil!', 'success');
      } catch (err) {
        toast(err.message);
      }
    };

    // Track Popovers
    document.querySelectorAll('[data-close-popover]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        closeAllTrackPopovers();
      };
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.track-popover') && !e.target.closest('.modal-card')) closeAllTrackPopovers();
    });
    $('btnRefreshTracksAudio').onclick = () => {
      detectLiveTracks(false);
      toast('Verificando faixas de áudio e legendas no player...');
    };
    $('btnSubDelayMinus').onclick = () => {
      state.player.subDelay = Math.round((state.player.subDelay - 0.5) * 10) / 10;
      reapplyExternalSubDelay();
    };
    $('btnSubDelayPlus').onclick = () => {
      state.player.subDelay = Math.round((state.player.subDelay + 0.5) * 10) / 10;
      reapplyExternalSubDelay();
    };
    if ($('btnSubDelayReset')) {
      $('btnSubDelayReset').onclick = () => {
        state.player.subDelay = 0;
        reapplyExternalSubDelay();
      };
    }
    if ($('subDelayInput')) {
      const applyTypedDelay = () => {
        const raw = String($('subDelayInput').value || '').replace(',', '.').trim();
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) { syncSubDelayUI(); return; }
        state.player.subDelay = Math.round(parsed * 10) / 10;
        reapplyExternalSubDelay();
      };
      $('subDelayInput').addEventListener('change', applyTypedDelay);
      $('subDelayInput').addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { applyTypedDelay(); $('subDelayInput').blur(); }
      });
    }
    $('localSubFileInput').onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        let txt = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        if (!/^WEBVTT/i.test(txt.trimStart())) {
          txt = 'WEBVTT\n\n' + txt.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2 --> $3.$4');
        }
        state.player.activeSubKey = `ext:local:${file.name}`;
        state.player.activeSubLabel = file.name.replace(/\.(srt|vtt)$/i, '');
        state.player.activeSubVtt = txt;
        const wcId = getActiveWebviewId();
        if (isElectron && wcId) {
          await window.plasmaBridge.setPlayerSubtitleTrack(wcId, {
            mode: 'external',
            label: state.player.activeSubLabel,
            language: 'pt',
            vttText: txt,
            delaySec: state.player.subDelay,
            cueStyle: state.prefs.subStyle,
          });
        } else if (state.player.kind === 'native') {
          applyVttToNativeVideo(txt, state.player.activeSubLabel, 'pt');
        }
        renderCaptionsPopover();
        toast(`Legenda local carregada: ${state.player.activeSubLabel}`, 'success');
      } catch (err) {
        toast(err.message);
      }
      e.target.value = '';
    };

    $('btnPlayerClose').onclick = closePlayer;
    $('btnPlayerWatchlist').onclick = () => toggleWatchlist(state.player.item);
    $('btnToggleEpDrawer').onclick = () => {
      const grid = $('playerEpisodesList');
      const hidden = grid.classList.toggle('hidden');
      $('btnToggleEpDrawer').textContent = hidden ? 'Mostrar lista' : 'Ocultar lista';
    };

    // Modals & Settings
    document.querySelectorAll('[data-close]').forEach((el) => {
      el.onclick = () => closeModal(el.dataset.close);
    });
    document.querySelectorAll('[data-accent-val]').forEach((btn) => {
      btn.onclick = () => applyAccent(btn.dataset.accentVal);
    });
    $('btnSaveSubdl').onclick = async () => {
      try {
        const apiKey = $('subdlKeyInput').value.trim();
        await api('/api/settings/subdl', { method: 'POST', body: { apiKey } });
        $('subdlKeyInput').value = '';
        toast('Chave SubDL salva! Legendas por nome ativadas.', 'success');
      } catch (err) {
        toast(err.message);
      }
    };
    $('btnSaveTmdb').onclick = async () => {
      try {
        const apiKey = $('tmdbKeyInput').value.trim();
        await api('/api/settings/tmdb', { method: 'POST', body: { apiKey } });
        $('tmdbKeyInput').value = '';
        state.rowCache.clear();
        state.info = await api('/api/info');
        toast('Chave TMDB salva!', 'success');
        closeModal('settingsModal');
        await renderCurrentView();
      } catch (err) {
        toast(err.message);
      }
    };
    $('btnSettingsToggleAdblock').onclick = async () => {
      if (!isElectron) return;
      const next = await window.plasmaBridge.setAdblockEnabled(!state.adblock.enabled);
      state.adblock = { ...state.adblock, ...next };
      renderAdblockUI();
      toast(next.enabled ? 'uBlock ATIVADO!' : 'uBlock pausado.', next.enabled ? 'success' : 'info');
    };
    $('btnResetAdblockCount').onclick = async () => {
      if (!isElectron) return;
      const snap = await window.plasmaBridge.resetAdblockCount();
      state.adblock = { ...state.adblock, ...snap };
      renderAdblockUI();
      toast('Contadores zerados.');
    };
    $('btnClearPlayerCache').onclick = async () => {
      if (!isElectron) return;
      await window.plasmaBridge.clearPlayerCache();
      toast('Cache e cookies do player limpos!', 'success');
    };

    // New Profile Form
    $('avatarPicker').querySelectorAll('.avatar-opt').forEach((b) => {
      b.onclick = () => {
        $('avatarPicker').querySelectorAll('.avatar-opt').forEach((x) => x.classList.toggle('active', x === b));
      };
    });
    $('colorPicker').querySelectorAll('.color-opt').forEach((b) => {
      b.onclick = () => {
        $('colorPicker').querySelectorAll('.color-opt').forEach((x) => x.classList.toggle('active', x === b));
      };
    });
    $('newProfileForm').onsubmit = async (e) => {
      e.preventDefault();
      const editId = $('editProfileId').value.trim();
      const name = $('profileNameInput').value.trim();
      const isKids = $('profileIsKidsInput').checked;
      const maxRating = $('profileMaxRatingInput').value;
      const pin = $('profilePinInput').value.trim();
      const newMasterPin = $('newMasterPinInput').value.trim();
      const activeAvatar = $('avatarPicker').querySelector('.avatar-opt.active')?.dataset.avatar || '🎬';
      const activeColor = $('colorPicker').querySelector('.color-opt.active')?.dataset.color || '#8b5cf6';

      const payload = {
        name,
        avatar: activeAvatar,
        color: activeColor,
        is_kids: isKids,
        max_rating: maxRating,
        masterPin: state.unlockedMasterPin || '',
      };
      if (pin) payload.pin = pin;
      if (newMasterPin) payload.newMasterPin = newMasterPin;

      try {
        if (editId) {
          const updated = await api(`/api/profiles/${editId}`, { method: 'PUT', body: payload });
          if (pin && state.profiles.find((p) => String(p.id) === editId)?.is_master) {
            state.unlockedMasterPin = pin;
          }
          if (state.currentProfile && String(state.currentProfile.id) === editId) {
            state.currentProfile = { ...state.currentProfile, ...updated };
            state.rowCache.clear();
            state.heroItems = [];
            state.heroItem = null;
            $('currentProfileAvatar').textContent = state.currentProfile.avatar || '🎬';
            $('currentProfileAvatar').style.background = state.currentProfile.color || '#8b5cf6';
            $('currentProfileName').textContent = state.currentProfile.is_kids
              ? `${state.currentProfile.name} (${kidsLimitLabel(state.currentProfile)})`
              : state.currentProfile.name;
            applyKidsCertSelectConstraints();
            renderCurrentView();
          }
          toast('Perfil atualizado!', 'success');
        } else {
          const created = await api('/api/profiles', { method: 'POST', body: payload });
          if (newMasterPin) state.unlockedMasterPin = newMasterPin;
          state.profiles = await api('/api/profiles');
          closeModal('newProfileModal');
          renderSettingsProfiles();
          await selectProfile(created, true);
          return;
        }
        $('profileNameInput').value = '';
        state.profiles = await api('/api/profiles');
        closeModal('newProfileModal');
        renderSettingsProfiles();
        if (!$('profileGate').classList.contains('hidden')) showProfileGate();
      } catch (err) {
        toast(err.message);
      }
    };

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
      if (e.key === '/' && !inInput) {
        e.preventDefault();
        closePlayer();
        $('searchInput').focus();
      } else if (e.key === 'Escape') {
        const openPopovers = document.querySelectorAll('.track-popover:not(.hidden)');
        const openModals = document.querySelectorAll('.modal:not(.hidden)');
        const navShellEl = document.querySelector('.nav-shell');
        if (openPopovers.length) {
          closeAllTrackPopovers();
        } else if (openModals.length) {
          openModals.forEach((m) => closeModal(m.id));
        } else if (navShellEl?.classList.contains('search-open')) {
          navShellEl.classList.remove('search-open');
          $('searchInput')?.blur();
        } else if (state.player.fullScreen) {
          setPlayerFullScreen(false);
        } else if (state.player.open) {
          closePlayer();
        }
      } else if (e.key.toLowerCase() === 'f' && !inInput && state.player.open) {
        e.preventDefault();
        setPlayerFullScreen(!state.player.fullScreen);
      } else if (!inInput && state.player.open && (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j')) {
        e.preventDefault();
        if (state.player.kind === 'native' && state.player.nativeVideoEl) {
          const v = state.player.nativeVideoEl;
          v.currentTime = Math.max(0, (v.currentTime || 0) - 10);
          showPlayerOsd('-10s');
        } else if (isElectron) {
          const wcId = getActiveWebviewId();
          if (wcId) window.plasmaBridge.seekPlayerBy(wcId, -10).catch(() => {});
          showPlayerOsd('-10s');
        }
      } else if (!inInput && state.player.open && (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l')) {
        e.preventDefault();
        if (state.player.kind === 'native' && state.player.nativeVideoEl) {
          const v = state.player.nativeVideoEl;
          const dur = v.duration && Number.isFinite(v.duration) ? v.duration : Infinity;
          v.currentTime = Math.min(dur - 0.5, (v.currentTime || 0) + 10);
          showPlayerOsd('+10s');
        } else if (isElectron) {
          const wcId = getActiveWebviewId();
          if (wcId) window.plasmaBridge.seekPlayerBy(wcId, 10).catch(() => {});
          showPlayerOsd('+10s');
        }
      } else if (!inInput && state.player.open && e.key === 'ArrowUp' && state.player.kind === 'native' && state.player.nativeVideoEl) {
        e.preventDefault();
        const v = state.player.nativeVideoEl;
        v.muted = false;
        v.volume = Math.min(1, Number(((v.volume || 0) + 0.1).toFixed(2)));
        showPlayerOsd(`Volume ${Math.round(v.volume * 100)}%`);
      } else if (!inInput && state.player.open && e.key === 'ArrowDown' && state.player.kind === 'native' && state.player.nativeVideoEl) {
        e.preventDefault();
        const v = state.player.nativeVideoEl;
        v.volume = Math.max(0, Number(((v.volume || 0) - 0.1).toFixed(2)));
        v.muted = v.volume === 0;
        showPlayerOsd(v.muted ? 'Mudo' : `Volume ${Math.round(v.volume * 100)}%`);
      } else if ((e.key === ' ' || e.key.toLowerCase() === 'k') && !inInput && state.player.open && state.player.kind === 'native' && state.player.nativeVideoEl) {
        e.preventDefault();
        const v = state.player.nativeVideoEl;
        if (v.paused) { v.play().catch(() => {}); showPlayerOsd('Reproduzindo'); }
        else { v.pause(); showPlayerOsd('Pausado'); }
      } else if (e.key.toLowerCase() === 'm' && !inInput && state.player.open && state.player.kind === 'native' && state.player.nativeVideoEl) {
        e.preventDefault();
        const v = state.player.nativeVideoEl;
        v.muted = !v.muted;
        showPlayerOsd(v.muted ? 'Mudo' : `Volume ${Math.round((v.volume || 1) * 100)}%`);
      }
    });

    // Botão de login obrigatório
    $('authLoginForm').onsubmit = async (e) => {
      e.preventDefault();
      $('authError').textContent = '';
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: {
            username: $('authUsername').value.trim(),
            password: $('authPassword').value.trim(),
          },
        });
        setAuthToken(res.token);
        state.account = res.account;
        hideAuthGate();
        $('btnOpenAdmin').classList.toggle('hidden', res.account.role !== 'admin');
        await loadProfiles();
      } catch (err) {
        $('authError').textContent = err.message || 'Usuário ou senha inválidos.';
      }
    };

    $('btnLogout').onclick = async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
      setAuthToken('');
      state.account = null;
      closeModal('settingsModal');
      showAuthGate();
    };

    // Notificações (abre como modal centralizado — nunca corta no mobile)
    $('btnNotifications').onclick = (e) => {
      e.stopPropagation();
      openModal('notifPopover');
      loadNotifications();
    };
    $('btnMarkAllNotifRead').onclick = async () => {
      await api('/api/notifications/read-all', { method: 'POST' });
      loadNotifications();
    };

    // Notificação automática para APKs Android desatualizados (< v2.8.0)
    (function checkAndroidAppUpdate() {
      if (!isPlasmaAndroidApp) return;
      let installedVer = '2.6.0';
      try {
        if (window.PlasmaAndroidApp && typeof window.PlasmaAndroidApp.getVersion === 'function') {
          installedVer = String(window.PlasmaAndroidApp.getVersion() || '2.6.0');
        }
      } catch {}
      if (compareSemver(installedVer, LATEST_ANDROID_VERSION) < 0) {
        const banner = $('appUpdateBanner');
        const desc = $('appUpdateDesc');
        const dismiss = $('btnAppUpdateDismiss');
        if (desc) {
          desc.textContent = `Sua versão é v${installedVer}. Atualize para v${LATEST_ANDROID_VERSION} para ter o Player Próprio sem anúncios!`;
        }
        banner?.classList.remove('hidden');
        if (dismiss) dismiss.onclick = () => banner?.classList.add('hidden');
      }
    })();

    // Modo Colheita (player próprio com hls.js — Electron e APK Android v2.8.0+)
    renderHarvestChipUI();
    const harvestBtn = $('btnHarvestMode');
    if (harvestBtn) {
      harvestBtn.onclick = () => {
        if (!hasNativeHarvester()) return toast('Atualize o app para usar o Modo Próprio.');
        state.player.harvestMode = !state.player.harvestMode;
        renderHarvestChipUI();
        if (state.player.open && state.player.item?.tmdbId) {
          if (state.player.harvestMode) {
            state.player.harvestTried = new Set();
            const preferred = pickNextHarvestServerId();
            if (preferred) {
              state.player.serverId = preferred;
              paintPlayerServers(cachedExtraRepos);
            }
          }
          const target = buildEmbedUrl(state.player.serverId, state.player.item, state.player.season, state.player.episode);
          navigatePlayerTo(target);
        }
        toast(
          state.player.harvestMode
            ? 'Modo Próprio ativado — tentando servidores automaticamente (12s/servidor)'
            : 'Modo servidor (iframe) ativado',
          'success'
        );
      };
    }

    // Seletor de servidores, Áudio e Legendas (modais centralizados — funcionam no PC, Android e iPhone)
    $('btnServerMenu').onclick = (e) => {
      e.stopPropagation();
      closeAllTrackPopovers();
      renderPlayerServers();
      openModal('serverPopover');
    };
    $('btnPlayerAudio').onclick = (e) => {
      e.stopPropagation();
      closeAllTrackPopovers();
      detectLiveTracks(false);
      openModal('audioPopover');
    };
    const kidsNow = Boolean(state.currentProfile?.is_kids);
    $('btnPlayerTorrents').classList.toggle('hidden', kidsNow);
    $('btnPlayerTorrents').onclick = kidsNow ? () => toast('Torrent indisponível no perfil infantil.') : openTorrentsPopover;
    $('btnPlayerCaptions').onclick = (e) => {
      e.stopPropagation();
      closeAllTrackPopovers();
      detectLiveTracks(false);
      openModal('captionsPopover');
    };

    // Alterar senha de acesso (mín. 6 caracteres)
    $('changePasswordForm').onsubmit = async (e) => {
      e.preventDefault();
      const newPassword = $('newAccessPassInput').value.trim();
      if (newPassword.length < 6) {
        return toast('A nova senha deve ter pelo menos 6 caracteres.');
      }
      try {
        await api('/api/auth/change-password', { method: 'POST', body: { newPassword } });
        $('newAccessPassInput').value = '';
        toast('Senha de acesso alterada com sucesso!', 'success');
      } catch (err) {
        toast(err.message || 'Erro ao alterar senha.');
      }
    };

    // Sugestões para o Admin
    $('suggestionForm').onsubmit = async (e) => {
      e.preventDefault();
      const msg = $('suggestionInput').value.trim();
      if (!msg) return;
      try {
        await api('/api/suggestions', { method: 'POST', body: { message: msg } });
        $('suggestionInput').value = '';
        toast('Sugestão enviada para o administrador!', 'success');
      } catch (err) {
        toast(err.message);
      }
    };

    // Abas laterais de Configurações (desktop) / pílulas roláveis (mobile)
    document.querySelectorAll('[data-settings-tab]').forEach((tab) => {
      tab.onclick = () => {
        const target = tab.dataset.settingsTab;
        document.querySelectorAll('[data-settings-tab]').forEach((t) => t.classList.toggle('active', t === tab));
        document.querySelectorAll('[data-settings-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.settingsPane !== target));
      };
    });

    // Navegação inferior mobile nativa (Android / iPhone)
    document.querySelectorAll('.mnav-btn').forEach((btn) => {
      btn.onclick = () => {
        closePlayer();
        setSection(btn.dataset.section);
      };
    });

    // Helper de convite (copiar credenciais + link de acesso)
    function getPublicAccessUrl() {
      if (!isElectron && /^https?:\/\//i.test(location.origin) && !/localhost|127\.0\.0\.1/i.test(location.hostname)) {
        return location.origin + location.pathname;
      }
      return 'https://angelogcc.github.io/Plasma/';
    }

    function buildInviteMessage({ displayName, username, password }) {
      const lines = ['Seu acesso ao Plasma está pronto!', ''];
      if (displayName && displayName !== username) lines.push(`Nome / Perfil: ${displayName}`);
      lines.push(`Usuário (ID): ${username}`);
      lines.push(`Senha: ${password || '(a senha definida na criação)'}`);
      lines.push(`Acessar (Web ou baixar app): ${getPublicAccessUrl()}`);
      lines.push('', 'Você pode entrar usando o Usuário (10 dígitos) ou o Nome do perfil.');
      return lines.join('\n');
    }

    async function copyTextSafe(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      }
    }

    // Downloads multiplataforma (Android, Apple, Linux, Windows, Web)
    $('btnOpenDownloadsAuth').onclick = () => openModal('downloadAppsModal');
    $('btnOpenDownloadsSettings').onclick = () => openModal('downloadAppsModal');
    $('btnBrowserTipApps').onclick = () => openModal('downloadAppsModal');
    if (!isElectron && !isPlasmaAndroidApp) {
      $('browserShieldTip')?.classList.remove('hidden');
    }
    $('btnAppleInstallTip').onclick = () => {
      alert(
        'Instalar no iPhone / iPad / Mac:\n\n' +
          '1. Abra ' + getPublicAccessUrl() + ' no Safari.\n' +
          '2. No iPhone/iPad: toque no ícone Compartilhar (quadrado com seta) → "Adicionar à Tela de Início".\n' +
          '3. No Mac (Safari): Arquivo → "Adicionar ao Dock".\n\n' +
          'O app atualiza automaticamente sempre que sair uma nova versão!'
      );
    };

    // Painel Administrador
    async function loadAdminAccounts() {
      const rows = await api('/api/admin/accounts');
      $('adminAccountsList').innerHTML = rows
        .map(
          (a) => `
          <div class="repo-row">
            <div>
              <strong>${esc(a.displayName || a.username)}</strong>
              ${a.role === 'admin' ? '<span class="pill-tag pill-accent">Admin</span>' : ''}
              ${!a.active ? '<span class="pill-tag">Inativo</span>' : ''}
              <div class="muted small">User: <code>${esc(a.username)}</code> · Senha: <code>${esc(a.password || '••••••')}</code></div>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-glass btn-sm" data-adm-copy-user="${esc(a.username)}" data-adm-copy-name="${esc(a.displayName || '')}" data-adm-copy-pass="${esc(a.password || '')}">📋 Copiar</button>
              <button type="button" class="btn btn-glass btn-sm" data-adm-edit="${a.id}" data-adm-name="${esc(a.displayName || '')}">Editar</button>
              <button type="button" class="btn btn-glass btn-sm" data-adm-toggle="${a.id}" data-adm-active="${a.active ? '1' : '0'}">${a.active ? 'Desativar' : 'Ativar'}</button>
              ${a.role !== 'admin' ? `<button type="button" class="btn btn-danger btn-sm" data-adm-del="${a.id}">Excluir</button>` : ''}
            </div>
          </div>`
        )
        .join('');
      $('adminAccountsList').querySelectorAll('[data-adm-copy-user]').forEach((b) => {
        b.onclick = async () => {
          const msg = buildInviteMessage({
            displayName: b.dataset.admCopyName,
            username: b.dataset.admCopyUser,
            password: b.dataset.admCopyPass === '••••••' ? '' : b.dataset.admCopyPass,
          });
          await copyTextSafe(msg);
          toast('Informações + link copiados!', 'success');
        };
      });
      $('adminAccountsList').querySelectorAll('[data-adm-edit]').forEach((b) => {
        b.onclick = async () => {
          const newName = prompt('Nome de identificação da conta (deixe igual para manter):', b.dataset.admName || '');
          if (newName === null) return;
          const newPass = prompt('Nova senha (mín. 6 caracteres — deixe em branco para manter a senha atual):', '');
          if (newPass === null) return;
          const body = { displayName: newName.trim() };
          if (newPass.trim()) {
            if (newPass.trim().length < 6) return toast('A senha deve ter pelo menos 6 caracteres.');
            body.password = newPass.trim();
          }
          try {
            await api(`/api/admin/accounts/${b.dataset.admEdit}`, { method: 'PUT', body });
            toast('Conta atualizada!', 'success');
            loadAdminAccounts();
          } catch (err) {
            toast(err.message);
          }
        };
      });
      $('adminAccountsList').querySelectorAll('[data-adm-toggle]').forEach((b) => {
        b.onclick = async () => {
          const isActive = b.dataset.admActive === '1' || b.dataset.admActive === 'true';
          try {
            await api(`/api/admin/accounts/${b.dataset.admToggle}`, {
              method: 'PUT',
              body: { active: !isActive },
            });
            loadAdminAccounts();
          } catch (err) {
            toast(err.message);
          }
        };
      });
      $('adminAccountsList').querySelectorAll('[data-adm-del]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('Excluir esta conta permanentemente?')) return;
          await api(`/api/admin/accounts/${b.dataset.admDel}`, { method: 'DELETE' });
          toast('Conta excluída.');
          loadAdminAccounts();
        };
      });
    }

    async function loadAdminSuggestions() {
      const rows = await api('/api/admin/suggestions');
      $('adminSuggestionsList').innerHTML = rows.length
        ? rows
            .map(
              (s) => `
              <div class="repo-row">
                <div>
                  <strong>${esc(s.username)}</strong> ${s.status === 'done' ? '<span class="pill-tag">Lida</span>' : ''}
                  <div class="muted small">${esc(s.message)}</div>
                </div>
                ${s.status !== 'done' ? `<button type="button" class="btn btn-glass btn-sm" data-sug-done="${s.id}">Concluir</button>` : ''}
              </div>`
            )
            .join('')
        : '<div class="muted small">Nenhuma sugestão recebida.</div>';
      $('adminSuggestionsList').querySelectorAll('[data-sug-done]').forEach((b) => {
        b.onclick = async () => {
          await api(`/api/admin/suggestions/${b.dataset.sugDone}/done`, { method: 'POST' });
          loadAdminSuggestions();
        };
      });
    }

    async function loadAdminSubmissions() {
      const data = await api('/api/admin/submissions');
      const items = [
        ...(data.repos || []).map((r) => ({ kind: 'repo', id: r.id, title: `📚 Repositório: ${r.name}`, sub: r.url })),
        ...(data.items || []).map((i) => ({ kind: 'item', id: i.id, title: `🔗 Link: ${i.title}`, sub: i.stream_url || i.page_url })),
      ];
      $('adminSubmissionsList').innerHTML = items.length
        ? items
            .map(
              (x) => `
              <div class="repo-row">
                <div><strong>${esc(x.title)}</strong><div class="muted small">${esc(x.sub)}</div></div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-accent btn-sm" data-sub-kind="${x.kind}" data-sub-id="${x.id}" data-sub-dec="approve">Aprovar</button>
                  <button type="button" class="btn btn-danger btn-sm" data-sub-kind="${x.kind}" data-sub-id="${x.id}" data-sub-dec="reject">Recusar</button>
                </div>
              </div>`
            )
            .join('')
        : '<div class="muted small">Nenhum repositório/link pendente de aprovação.</div>';
      $('adminSubmissionsList').querySelectorAll('[data-sub-id]').forEach((b) => {
        b.onclick = async () => {
          await api(`/api/admin/submissions/${b.dataset.subKind}/${b.dataset.subId}`, {
            method: 'POST',
            body: { decision: b.dataset.subDec },
          });
          toast(b.dataset.subDec === 'approve' ? 'Publicado para todas as contas!' : 'Recusado.');
          loadAdminSubmissions();
        };
      });
    }

    async function generateRandomCreds() {
      const c = await api('/api/admin/accounts/generate');
      $('adminAccUser').value = c.username;
      $('adminAccPass').value = c.password;
    }

    $('btnOpenAdmin').onclick = async () => {
      openModal('adminModal');
      await generateRandomCreds();
      loadAdminAccounts();
    };
    $('btnGenCreds').onclick = generateRandomCreds;
    document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.onclick = () => {
        const t = btn.dataset.adminTab;
        document.querySelectorAll('[data-admin-tab]').forEach((b) => b.classList.toggle('active', b === btn));
        $('adminTabAccounts').classList.toggle('hidden', t !== 'accounts');
        $('adminTabSuggestions').classList.toggle('hidden', t !== 'suggestions');
        $('adminTabSubmissions').classList.toggle('hidden', t !== 'submissions');
        if (t === 'accounts') loadAdminAccounts();
        else if (t === 'suggestions') loadAdminSuggestions();
        else loadAdminSubmissions();
      };
    });
    let lastCreatedInviteText = '';
    $('btnCopyCreatedInvite').onclick = async () => {
      if (!lastCreatedInviteText) return;
      await copyTextSafe(lastCreatedInviteText);
      const btn = $('btnCopyCreatedInvite');
      btn.textContent = '✓ Copiado!';
      toast('Convite com usuário, senha e link copiado!', 'success');
      setTimeout(() => { btn.textContent = '📋 Copiar convite'; }, 2000);
    };

    $('adminCreateAccountForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const displayName = $('adminAccName').value.trim();
        const res = await api('/api/admin/accounts', {
          method: 'POST',
          body: {
            username: $('adminAccUser').value.trim(),
            password: $('adminAccPass').value.trim(),
            displayName,
            role: $('adminAccRole').value,
          },
        });
        lastCreatedInviteText = buildInviteMessage({
          displayName,
          username: res.username,
          password: res.password,
        });
        $('adminCreatedInviteText').textContent = lastCreatedInviteText;
        $('adminCreatedInviteBox').classList.remove('hidden');
        toast(`Conta criada! Clique em "Copiar convite" para enviar.`, 'success');
        $('adminAccName').value = '';
        await generateRandomCreds();
        loadAdminAccounts();
      } catch (err) {
        toast(err.message);
      }
    };

    // Electron IPC events
    if (isElectron) {
      window.plasmaBridge.onFullScreenChanged((isFull) => {
        applyFullScreenUI(isFull);
      });
      window.plasmaBridge.onPlayerBarAction((action) => {
        if (!state.player.open) return;
        if (action === 'toggle-captions') toggleTrackPopover('captionsPopover');
        else if (action === 'toggle-audio') toggleTrackPopover('audioPopover');
        else if (action === 'close-popovers') closeAllTrackPopovers();
      });
      window.plasmaBridge.onAdblockEvent((ev) => {
        state.adblock = { ...state.adblock, ...ev };
        renderAdblockUI();
      });
      setInterval(refreshAdblockStatus, 4000);
    }
  }

  // ===== Aviso de atualização (compara com a versão publicada no Pages) =====
  function ownAppVersion() {
    const src = document.querySelector('script[src*="app.js?v="]')?.getAttribute('src') || '';
    const m = src.match(/v=([\d.]+)/);
    return m ? m[1] : '0.0.0';
  }
  function cmpSemver(x, y) {
    const px = String(x || '0').split('.').map((n) => Number(n) || 0);
    const py = String(y || '0').split('.').map((n) => Number(n) || 0);
    for (let i = 0; i < 3; i++) { if ((px[i] || 0) > (py[i] || 0)) return 1; if ((px[i] || 0) < (py[i] || 0)) return -1; }
    return 0;
  }
  function showUpdateBanner(pubVer) {
    try {
      if (cmpSemver(String(localStorage.getItem('plasma_update_seen') || '0'), pubVer) >= 0) return;
      document.getElementById('plasmaUpdateBanner')?.remove();
      const b = document.createElement('div');
      b.id = 'plasmaUpdateBanner';
      b.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:9999;display:flex;gap:10px;align-items:center;padding:12px 16px;border-radius:14px;background:linear-gradient(135deg,#7c3aed,#4f46e5);color:#fff;box-shadow:0 12px 32px rgba(0,0,0,.45);font-family:Inter,sans-serif;font-size:14px;';
      b.innerHTML = `<span>🔄 <strong>Nova versão v${pubVer}</strong> disponível</span>`;
      const mk = (txt, act) => {
        const btn = document.createElement('button');
        btn.textContent = txt;
        btn.style.cssText = 'padding:7px 12px;border-radius:10px;border:none;cursor:pointer;font-weight:700;font-size:13px;' + (act === 'go' ? 'background:#fff;color:#4f46e5;' : 'background:rgba(255,255,255,.18);color:#fff;');
        btn.onclick = () => {
          localStorage.setItem('plasma_update_seen', String(pubVer));
          b.remove();
          if (act === 'go') location.href = 'download.html';
        };
        return btn;
      };
      b.appendChild(mk('Baixar', 'go'));
      b.appendChild(mk('Depois', 'later'));
      document.body.appendChild(b);
    } catch {}
  }
  function scheduleUpdateCheck(delaySec = 8) {
    setTimeout(async () => {
      try {
        const d = await (await fetch(`${getApiBase()}/api/app-version`, { signal: AbortSignal.timeout(9000) })).json();
        const pub = String(d.version || '0');
        const mine = ownAppVersion();
        if (cmpSemver(pub, mine) > 0) showUpdateBanner(pub);
      } catch {}
      scheduleUpdateCheck(1800);
    }, delaySec * 1000);
  }

  async function boot() {
    applyAccent(localStorage.getItem('plasma_accent') || 'plasma');
    if ('serviceWorker' in navigator && !isElectron) {
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {});
      let reloadedForSw = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloadedForSw) return;
        reloadedForSw = true;
        window.location.reload();
      });
    }
    bindEvents();
    setupInfiniteScroll();
    await refreshAdblockStatus();

    const tok = getAuthToken();
    if (!tok) {
      showAuthGate();
      return;
    }
    try {
      const me = await api('/api/auth/me');
      state.account = me.account;
      hideAuthGate();
      $('btnOpenAdmin').classList.toggle('hidden', me.account.role !== 'admin');
      await loadProfiles();
    } catch {
      showAuthGate();
    }
    scheduleUpdateCheck(8);

  }

  boot().catch((err) => {
    console.error(err);
    toast('Erro ao inicializar Plasma: ' + err.message);
  });
})();
