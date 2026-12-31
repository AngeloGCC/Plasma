'use strict';

// Adaptador Cloud Supabase + TMDB + Internet Archive + OpenSubtitles para o Plasma
const WYZIE_KEY = 'wyzie-ga9hm9hebfzjnr44opk7skefcmop8k2j'; // chave gratuita (sub.wyzie.io/redeem) — limite do tier free se aplica
// Funciona 100% no GitHub Pages, Android APK, iPhone PWA e Electron com sincronização real!
(() => {
  const SUPABASE_URL = 'https://uenapmeypsdyjwuiumbf.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_SNoeppfGHdNIJubeSR6Gbw_5ddcWhbQ';
  const TMDB_CACHE = new Map();
  const CACHE_TTL = 10 * 60 * 1000;

  let cachedTmdbKey = localStorage.getItem('plasma_tmdb_key_cache') || '';
  let currentAccount = null;

  function getSession() {
    try {
      return JSON.parse(localStorage.getItem('plasma_sb_session') || 'null');
    } catch {
      return null;
    }
  }

  function saveSession(sess) {
    if (sess && sess.access_token) {
      localStorage.setItem('plasma_sb_session', JSON.stringify(sess));
      localStorage.setItem('plasma_auth_token', sess.access_token);
    } else {
      localStorage.removeItem('plasma_sb_session');
      localStorage.removeItem('plasma_auth_token');
    }
  }

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function hashPin(pin) {
    const clean = String(pin || '').trim();
    if (!clean) return '';
    return sha256Hex(`plasma-pin-v1:${clean}`);
  }

  function randomDigits(len) {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => String(b % 10)).join('');
  }

  async function refreshSessionIfNeeded() {
    const sess = getSession();
    if (!sess) return null;
    if (sess.expires_at && Date.now() / 1000 < sess.expires_at - 60) return sess;
    if (!sess.refresh_token) return sess;
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: sess.refresh_token }),
      });
      if (!res.ok) return sess;
      const next = await res.json();
      if (next.access_token) {
        const merged = { ...sess, ...next, expires_at: Math.floor(Date.now() / 1000) + Number(next.expires_in || 3600) };
        saveSession(merged);
        return merged;
      }
    } catch {}
    return sess;
  }

  async function sbRest(tableAndQuery, { method = 'GET', body, prefer } = {}) {
    const sess = await refreshSessionIfNeeded();
    if (!sess?.access_token) {
      const err = new Error('Faça login para continuar.');
      err.status = 401;
      err.requireAuth = true;
      throw err;
    }
    const headers = {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${sess.access_token}`,
      'Content-Type': 'application/json',
    };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${tableAndQuery}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error_description || data.error)) || `Erro Supabase (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      if (res.status === 401) err.requireAuth = true;
      throw err;
    }
    return data;
  }

  async function sbFunction(fnName, { method = 'GET', body } = {}) {
    const sess = await refreshSessionIfNeeded();
    if (!sess?.access_token) throw new Error('Não autenticado.');
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
      method,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${sess.access_token}`,
        'Content-Type': 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || `Erro Edge Function (${res.status})`);
    return data;
  }

  async function getTmdbKeyCloud() {
    if (cachedTmdbKey) return cachedTmdbKey;
    try {
      const rows = await sbRest('app_settings?key=eq.tmdb_api_key&select=value');
      if (rows && rows[0]?.value) {
        cachedTmdbKey = String(rows[0].value).trim();
        localStorage.setItem('plasma_tmdb_key_cache', cachedTmdbKey);
      }
    } catch {}
    return cachedTmdbKey;
  }

  async function fetchTmdb(endpointPath, lang = 'pt-BR') {
    const key = await getTmdbKeyCloud();
    if (!key) throw new Error('NO_TMDB_KEY');
    const cacheKey = `${endpointPath}::${lang}::${key.slice(0, 6)}`;
    const c = TMDB_CACHE.get(cacheKey);
    if (c && Date.now() - c.ts < CACHE_TTL) return c.data;
    const sep = endpointPath.includes('?') ? '&' : '?';
    const res = await fetch(`https://api.themoviedb.org/3/${endpointPath}${sep}api_key=${encodeURIComponent(key)}&language=${encodeURIComponent(lang)}`);
    if (!res.ok) throw new Error(`TMDB HTTP ${res.status}`);
    const data = await res.json();
    TMDB_CACHE.set(cacheKey, { ts: Date.now(), data });
    return data;
  }

  // ---------- Normalização & Fallback Rápido de Busca (Zero Dependências) ----------
  const SEARCH_STOPWORDS = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'e', 'em', 'no', 'na', 'the', 'an', 'of', 'in', 'to', 'and']);

  function normalizeSearchText(str = '') {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['’`´]/g, '')
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function damerauDistance(a, b) {
    const la = a.length;
    const lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    const dp = Array.from({ length: la + 1 }, () => new Uint16Array(lb + 1));
    for (let i = 0; i <= la; i++) dp[i][0] = i;
    for (let j = 0; j <= lb; j++) dp[0][j] = j;
    for (let i = 1; i <= la; i++) {
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = val;
      }
    }
    return dp[la][lb];
  }

  function tokenPairSimilarity(qTok, tTok) {
    if (!qTok || !tTok) return 0;
    if (qTok === tTok) return 1;
    if (tTok.startsWith(qTok) && qTok.length >= 3) return 0.92;
    const maxLen = Math.max(qTok.length, tTok.length);
    if (maxLen > 24 || Math.abs(qTok.length - tTok.length) > Math.ceil(maxLen * 0.5)) return 0;
    return 1 - damerauDistance(qTok, tTok) / maxLen;
  }

  function fuzzySimilarity(queryNorm, targetNorm) {
    if (!queryNorm || !targetNorm) return 0;
    if (queryNorm === targetNorm) return 1;

    const qCompact = queryNorm.replace(/\s+/g, '');
    const tCompact = targetNorm.replace(/\s+/g, '');
    if (qCompact === tCompact) return 0.99;

    let best = 0;
    if (targetNorm.includes(queryNorm)) {
      best = 0.88 + 0.1 * (queryNorm.length / Math.max(queryNorm.length, targetNorm.length));
    } else if (qCompact.length >= 4 && tCompact.includes(qCompact)) {
      best = 0.84 + 0.1 * (qCompact.length / Math.max(qCompact.length, tCompact.length));
    }

    const maxLen = Math.max(queryNorm.length, targetNorm.length);
    if (maxLen <= 48) {
      best = Math.max(best, 1 - damerauDistance(queryNorm, targetNorm) / maxLen);
    }
    const maxCLen = Math.max(qCompact.length, tCompact.length);
    if (maxCLen <= 48 && Math.abs(qCompact.length - tCompact.length) <= 4) {
      best = Math.max(best, 1 - damerauDistance(qCompact, tCompact) / maxCLen);
    }

    const qTokens = queryNorm.split(' ').filter((w) => w.length >= 2 && !SEARCH_STOPWORDS.has(w));
    const tTokens = targetNorm.split(' ').filter((w) => w.length >= 2 && !SEARCH_STOPWORDS.has(w));
    if (qTokens.length && tTokens.length) {
      let sum = 0;
      for (const qt of qTokens) {
        let tokBest = 0;
        for (const tt of tTokens) {
          const s = tokenPairSimilarity(qt, tt);
          if (s > tokBest) tokBest = s;
        }
        sum += tokBest;
      }
      const tokenScore = sum / qTokens.length;
      const lenPenalty = qTokens.length === 1 && tTokens.length > 4 ? 0.94 : 1;
      best = Math.max(best, tokenScore * lenPenalty);
    }
    return best;
  }

  function scoreTmdbCandidate(queryNorm, item) {
    const s1 = fuzzySimilarity(queryNorm, normalizeSearchText(item.title || ''));
    const s2 = fuzzySimilarity(queryNorm, normalizeSearchText(item.originalTitle || ''));
    return Math.max(s1, s2);
  }

  function buildFallbackSearchAttempts(cleanQ) {
    const norm = normalizeSearchText(cleanQ);
    const attempts = [];
    const seen = new Set();
    const add = (q, lang = 'pt-BR') => {
      const trimmed = String(q || '').trim();
      if (!trimmed || trimmed.length < 3) return;
      const key = `${lang}::${trimmed.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      attempts.push({ q: trimmed, lang });
    };

    if (norm && norm !== cleanQ.toLowerCase()) add(norm, 'pt-BR');
    add(cleanQ, 'en-US');
    if (norm && norm !== cleanQ.toLowerCase()) add(norm, 'en-US');

    const words = norm.split(' ').filter(Boolean);
    const meaningful = words.filter((w) => w.length >= 3 && !SEARCH_STOPWORDS.has(w));
    const noLeading = words.length > 1 && SEARCH_STOPWORDS.has(words[0]) ? words.slice(1).join(' ') : '';
    if (noLeading && noLeading !== norm) {
      add(noLeading, 'pt-BR');
    }

    if (meaningful.length >= 2) {
      const longest = [...meaningful].sort((a, b) => b.length - a.length);
      add(longest[0], 'pt-BR');
      if (longest[1]) add(longest[1], 'pt-BR');
      if (meaningful.length >= 3) {
        add(longest.slice(0, 2).join(' '), 'pt-BR');
      }
      const w0 = longest[0];
      if (w0.length >= 5) {
        add(w0.slice(0, Math.max(4, Math.min(5, Math.floor(w0.length * 0.55)))), 'pt-BR');
      }
    } else if (meaningful.length === 1) {
      const w = meaningful[0];
      if (w.length >= 5) {
        add(w.slice(0, Math.max(4, w.length - 2)), 'pt-BR');
        const mid = Math.max(4, Math.min(5, Math.floor(w.length * 0.55)));
        add(w.slice(0, mid), 'pt-BR');
        add(w.slice(0, mid), 'en-US');
      }
      if (w.length >= 6) {
        add(w.slice(Math.floor(w.length * 0.35)), 'pt-BR');
      }
    }

    return attempts.slice(0, 8);
  }

  function minFallbackScore(queryNorm) {
    const len = queryNorm.replace(/\s+/g, '').length;
    if (len <= 4) return 0.68;
    if (len <= 6) return 0.60;
    return 0.55;
  }

  const ADULT_CONTENT_RE = /\b(porn|porno|pornografia|xxx|hentai|xvideos|xnxx|pornhub|xhamster|redtube|youporn|brazzers|bangbros|onlyfans|chaturbate|stripchat|bongacams|livejasmin|camsoda|rule34|nhentai|hanime|erotica|nsfw|milf|bukkake|gangbang|bdsm|camgirl|escort|sex\s*tape|hardcore\s*sex|jav\s*uncensored)\b/i;

  function isAdultText(text = '') {
    return ADULT_CONTENT_RE.test(String(text || ''));
  }

  function mapTmdbItem(r, fallbackType = 'movie') {
    const type = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : r.title ? 'movie' : fallbackType;
    const genreIds = Array.isArray(r.genre_ids) ? r.genre_ids.map(Number) : [];
    const origLang = String(r.original_language || '').toLowerCase();
    const isAnime = genreIds.includes(16) && ['ja', 'zh', 'ko'].includes(origLang);
    return {
      tmdbId: Number(r.id),
      type,
      title: r.title || r.name || '',
      originalTitle: r.original_title || r.original_name || '',
      year: r.release_date || r.first_air_date || '',
      poster: r.poster_path ? `https://image.tmdb.org/t/p/w500${r.poster_path}` : '',
      backdrop: r.backdrop_path ? `https://image.tmdb.org/t/p/w1280${r.backdrop_path}` : '',
      overview: r.overview || '',
      rating: Number(r.vote_average || 0),
      originalLanguage: origLang,
      genreIds,
      isAnime,
    };
  }

  // ---------- Cliente GraphQL AniList (gratuita, sem chave, CORS aberto) ----------
  const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
  const anilistCache = new Map();
  const ANILIST_COUNTRY_LABELS = {
    JP: 'Japão',
    CN: 'China · Donghua',
    KR: 'Coreia · Aeni',
    TW: 'Taiwan',
  };

  function mapAniListItem(m) {
    const title = m.title?.english || m.title?.romaji || m.title?.native || '';
    const originalTitle = m.title?.romaji || m.title?.native || '';
    const year = m.seasonYear ? String(m.seasonYear) : m.startDate?.year ? String(m.startDate.year) : '';
    const isMovie = m.format === 'MOVIE';
    const rawDesc = String(m.description || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').trim();
    const countryCode = String(m.countryOfOrigin || '').toUpperCase();
    const nextEpNum = m.nextAiringEpisode?.episode ? Number(m.nextAiringEpisode.episode) - 1 : 0;
    return {
      source: 'anilist',
      anilistId: Number(m.id),
      tmdbId: 0,
      type: isMovie ? 'movie' : 'tv',
      title,
      originalTitle,
      year,
      poster: m.coverImage?.extraLarge || m.coverImage?.large || '',
      backdrop: m.bannerImage || m.coverImage?.extraLarge || '',
      overview: rawDesc,
      rating: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : 0,
      country: ANILIST_COUNTRY_LABELS[countryCode] || countryCode,
      countryCode,
      format: m.format || '',
      latestEpisode: nextEpNum > 0 ? nextEpNum : 0,
    };
  }

  async function fetchAniListPage(filters = {}, page = 1, perPage = 24) {
    const cleanVars = { page: Math.max(1, Number(page) || 1), perPage: Math.min(50, Number(perPage) || 24), ...filters };
    const cacheKey = JSON.stringify(cleanVars);
    const cached = anilistCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 180000) return cached.data;

    const query = `query (
      $page: Int,
      $perPage: Int,
      $sort: [MediaSort],
      $status: MediaStatus,
      $format: MediaFormat,
      $countryOfOrigin: CountryCode,
      $seasonYear: Int,
      $genre_in: [String],
      $genre_not_in: [String],
      $tag_in: [String],
      $tag_not_in: [String],
      $averageScore_greater: Int,
      $popularity_greater: Int
    ) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total currentPage lastPage hasNextPage }
        media(
          type: ANIME,
          isAdult: false,
          sort: $sort,
          status: $status,
          format: $format,
          countryOfOrigin: $countryOfOrigin,
          seasonYear: $seasonYear,
          genre_in: $genre_in,
          genre_not_in: $genre_not_in,
          tag_in: $tag_in,
          tag_not_in: $tag_not_in,
          averageScore_greater: $averageScore_greater,
          popularity_greater: $popularity_greater
        ) {
          id
          format
          status
          countryOfOrigin
          seasonYear
          startDate { year }
          averageScore
          popularity
          title { romaji english native }
          description(asHtml: false)
          coverImage { extraLarge large }
          bannerImage
          nextAiringEpisode { episode airingAt }
        }
      }
    }`;

    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: cleanVars }),
    });
    if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
    const json = await res.json();
    const pg = json?.data?.Page;
    const rawList = Array.isArray(pg?.media) ? pg.media : [];
    const results = rawList
      .filter((m) => m && !isAdultText(`${m.title?.english || ''} ${m.title?.romaji || ''}`) && (m.coverImage?.extraLarge || m.coverImage?.large))
      .map(mapAniListItem);

    const out = {
      results,
      page: Number(pg?.pageInfo?.currentPage || page),
      totalPages: Math.min(200, Number(pg?.pageInfo?.lastPage || 1)),
      totalResults: Number(pg?.pageInfo?.total || results.length),
    };
    if (anilistCache.size > 40) anilistCache.clear();
    anilistCache.set(cacheKey, { at: Date.now(), data: out });
    return out;
  }

  async function fetchAniListMedia(filters = {}, page = 1, perPage = 20) {
    const res = await fetchAniListPage(filters, page, perPage);
    return res.results;
  }

  function formatProfile(r) {
    return {
      id: Number(r.id),
      name: r.name,
      color: r.color || '#8b5cf6',
      avatar: r.avatar || '🎬',
      is_kids: Boolean(r.is_kids),
      is_master: Boolean(r.is_master),
      has_pin: Boolean(r.pin_hash),
      max_rating: r.is_kids ? (['L', '10', '12'].includes(String(r.max_rating)) ? String(r.max_rating) : '12') : '',
      prefs: r.prefs_json || {},
    };
  }

  async function ensureAccountLoaded() {
    if (currentAccount) return currentAccount;
    const sess = await refreshSessionIfNeeded();
    if (!sess?.user?.id) return null;
    const rows = await sbRest(`accounts?id=eq.${sess.user.id}&select=*`);
    if (!rows || !rows[0]) return null;
    currentAccount = {
      id: rows[0].id,
      username: rows[0].user_id,
      displayName: rows[0].display_name || rows[0].user_id,
      role: rows[0].role,
      active: rows[0].active,
    };
    return currentAccount;
  }

  async function notifyAdminsCloud(type, title, body) {
    try {
      const admins = await sbRest('accounts?role=eq.admin&active=eq.true&select=id');
      for (const a of admins || []) {
        await sbRest('notifications', { method: 'POST', body: { account_id: a.id, type, title, body } });
      }
    } catch {}
  }

  async function handleCloudApi(rawUrl, opts = {}) {
    const u = new URL(rawUrl, location.origin);
    const pathname = u.pathname;
    const method = String(opts.method || 'GET').toUpperCase();
    const headers = opts.headers || {};
    const profileId = Number(headers['x-profile-id'] || localStorage.getItem('plasma_profile_id') || 0);
    const body = typeof opts.body === 'string' ? JSON.parse(opts.body || '{}') : opts.body || {};

    // Downloads locais ainda não usam auth Supabase no server.js local
    if (pathname.startsWith('/api/downloads')) {
      return [];
    }

    // ---------- AUTH ----------
    if (pathname === '/api/auth/login' && method === 'POST') {
      const username = String(body.username || '').trim();
      const password = String(body.password || '').trim();
      let email = '';
      if (username.includes('@')) {
        email = username;
      } else if (/^\d{10}$/.test(username)) {
        email = `${username}@plasma.local`;
      } else {
        // Resolve nome do perfil (ou display_name) -> user_id@plasma.local via RPC segura
        try {
          const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/resolve_login_email`, {
            method: 'POST',
            headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({ login_input: username }),
          });
          if (rpcRes.ok) {
            const resolved = await rpcRes.json();
            if (resolved && typeof resolved === 'string') email = resolved;
          }
        } catch {}
        if (!email) {
          throw new Error('Usuário ou senha inválidos.');
        }
      }
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) {
        if (data.error_code === 'email_not_confirmed') {
          throw new Error('Conta ainda não confirmada no Supabase.');
        }
        if (res.status === 429) {
          throw new Error('Muitas tentativas. Aguarde alguns segundos e tente novamente.');
        }
        throw new Error('Usuário ou senha inválidos.');
      }
      saveSession({ ...data, expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600) });
      currentAccount = null;
      const acc = await ensureAccountLoaded();
      if (!acc || !acc.active) {
        saveSession(null);
        throw new Error('Conta inativa ou não registrada.');
      }
      // Se o usuário informou um nome inicial para o Master no login
      if (body.masterName && String(body.masterName).trim()) {
        const profs = await sbRest(`profiles?account_id=eq.${acc.id}&is_master=eq.true&select=id`);
        if (profs && profs[0]) {
          await sbRest(`profiles?id=eq.${profs[0].id}`, {
            method: 'PATCH',
            body: { name: String(body.masterName).trim().slice(0, 24) },
          });
        }
      }
      return { token: data.access_token, account: acc };
    }

    if (pathname === '/api/auth/change-password' && method === 'POST') {
      const newPassword = String(body.newPassword || '').trim();
      if (newPassword.length < 6) {
        throw new Error('A nova senha deve ter pelo menos 6 caracteres.');
      }
      const sess = await refreshSessionIfNeeded();
      if (!sess?.access_token) throw new Error('Sessão expirada. Faça login novamente.');
      const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${sess.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.msg || data.error_description || data.error || 'Erro ao alterar senha.');
      if (currentAccount?.role === 'admin') {
        await sbRest(`accounts?id=eq.${currentAccount.id}`, {
          method: 'PATCH',
          body: { password_hint: newPassword },
        }).catch(() => {});
      }
      return { ok: true };
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      saveSession(null);
      currentAccount = null;
      return { ok: true };
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const acc = await ensureAccountLoaded();
      if (!acc) {
        const err = new Error('Sessão inválida.');
        err.status = 401;
        err.requireAuth = true;
        throw err;
      }
      const notifs = await sbRest(`notifications?account_id=eq.${acc.id}&is_read=eq.false&select=id`).catch(() => []);
      return { account: acc, unreadNotifications: (notifs || []).length };
    }

    const acc = await ensureAccountLoaded();
    if (!acc) {
      const err = new Error('Faça login para continuar.');
      err.status = 401;
      err.requireAuth = true;
      throw err;
    }

    // ---------- INFO & SETTINGS ----------
    if (pathname === '/api/info' && method === 'GET') {
      const key = await getTmdbKeyCloud();
      return {
        name: 'Plasma',
        version: '2.5.0-cloud',
        hasTmdbKey: Boolean(key),
        tmdbKeyHint: key ? `${key.slice(0, 4)}...${key.slice(-4)}` : '',
      };
    }

    if (pathname === '/api/settings/tmdb' && method === 'POST') {
      const apiKey = String(body.apiKey || '').trim();
      cachedTmdbKey = apiKey;
      localStorage.setItem('plasma_tmdb_key_cache', apiKey);
      if (acc.role === 'admin') {
        await sbRest('app_settings', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates',
          body: { key: 'tmdb_api_key', value: apiKey, updated_at: new Date().toISOString() },
        }).catch(() => {});
      }
      TMDB_CACHE.clear();
      return { ok: true, hasTmdbKey: Boolean(apiKey) };
    }

    // ---------- PROFILES (Master + PIN obrigatório ao criar 2º perfil) ----------
    if (pathname === '/api/profiles' && method === 'GET') {
      let rows = await sbRest(`profiles?account_id=eq.${acc.id}&order=is_master.desc,id.asc`);
      if (!rows || !rows.length) {
        rows = await sbRest('profiles', {
          method: 'POST',
          prefer: 'return=representation',
          body: { account_id: acc.id, name: acc.displayName || 'Principal', avatar: '🎬', color: '#8b5cf6', is_master: true },
        });
      }
      return (rows || []).map(formatProfile);
    }

    if (pathname === '/api/profiles/switch-pin' && method === 'GET') {
      return { required: false };
    }

    if (pathname === '/api/profiles' && method === 'POST') {
      const name = String(body.name || '').trim().slice(0, 24);
      if (!name) throw new Error('Informe o nome do perfil.');
      const existing = await sbRest(`profiles?account_id=eq.${acc.id}&order=is_master.desc,id.asc`);
      const master = existing.find((p) => p.is_master) || existing[0];

      if (existing.length >= 1 && master && !master.pin_hash) {
        const newMasterPin = String(body.newMasterPin || '').trim();
        if (!/^\d{4,6}$/.test(newMasterPin)) {
          throw new Error('Crie um PIN de 4 a 6 dígitos para o seu perfil Master antes de criar outro perfil.');
        }
        await sbRest(`profiles?id=eq.${master.id}`, {
          method: 'PATCH',
          body: { pin_hash: await hashPin(newMasterPin) },
        });
      } else if (master && master.pin_hash) {
        const supplied = String(body.masterPin || headers['x-master-pin'] || '').trim();
        if (!supplied || (await hashPin(supplied)) !== master.pin_hash) {
          throw new Error('PIN do perfil Master inválido.');
        }
      }

      const childPin = String(body.pin || '').trim();
      const created = await sbRest('profiles', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          account_id: acc.id,
          name,
          avatar: String(body.avatar || '🎬').slice(0, 8),
          color: String(body.color || '#8b5cf6').slice(0, 20),
          is_master: false,
          is_kids: Boolean(body.is_kids),
          max_rating: body.is_kids ? (['L', '10', '12'].includes(String(body.max_rating)) ? String(body.max_rating) : '12') : '',
          pin_hash: childPin ? await hashPin(childPin) : '',
        },
      });
      return formatProfile(created[0]);
    }

    const verifyPinM = pathname.match(/^\/api\/profiles\/(\d+)\/verify-pin$/);
    if (verifyPinM && method === 'POST') {
      const rows = await sbRest(`profiles?id=eq.${verifyPinM[1]}&account_id=eq.${acc.id}`);
      const p = rows[0];
      if (!p) throw new Error('Perfil não encontrado.');
      if (!p.pin_hash) return { ok: true, profile: formatProfile(p) };
      if ((await hashPin(body.pin || '')) !== p.pin_hash) throw new Error('PIN incorreto.');
      return { ok: true, profile: formatProfile(p) };
    }

    const profIdM = pathname.match(/^\/api\/profiles\/(\d+)$/);
    if (profIdM && method === 'PUT') {
      const id = Number(profIdM[1]);
      const all = await sbRest(`profiles?account_id=eq.${acc.id}`);
      const target = all.find((x) => Number(x.id) === id);
      const master = all.find((x) => x.is_master) || all[0];
      if (!target) throw new Error('Perfil não encontrado.');
      if (master && master.pin_hash) {
        const supplied = String(body.masterPin || headers['x-master-pin'] || '').trim();
        if (!supplied || (await hashPin(supplied)) !== master.pin_hash) throw new Error('PIN do perfil Master inválido.');
      }
      const patch = {
        name: body.name !== undefined ? String(body.name).trim().slice(0, 24) : target.name,
        avatar: body.avatar !== undefined ? String(body.avatar).slice(0, 8) : target.avatar,
        color: body.color !== undefined ? String(body.color).slice(0, 20) : target.color,
        is_kids: target.is_master ? false : Boolean(body.is_kids ?? target.is_kids),
        max_rating: target.is_master ? '' : body.is_kids ? (['L', '10', '12'].includes(String(body.max_rating)) ? String(body.max_rating) : '12') : '',
      };
      if (body.pin && /^\d{4,6}$/.test(String(body.pin).trim())) {
        patch.pin_hash = await hashPin(body.pin);
      }
      const updated = await sbRest(`profiles?id=eq.${id}`, { method: 'PATCH', prefer: 'return=representation', body: patch });
      return formatProfile(updated[0]);
    }

    if (profIdM && method === 'DELETE') {
      const id = Number(profIdM[1]);
      const all = await sbRest(`profiles?account_id=eq.${acc.id}`);
      const target = all.find((x) => Number(x.id) === id);
      const master = all.find((x) => x.is_master) || all[0];
      if (!target) throw new Error('Perfil não encontrado.');
      if (target.is_master) throw new Error('O perfil Master não pode ser excluído.');
      if (master && master.pin_hash) {
        const supplied = String(body.masterPin || headers['x-master-pin'] || '').trim();
        if (!supplied || (await hashPin(supplied)) !== master.pin_hash) throw new Error('PIN do perfil Master inválido.');
      }
      await sbRest(`profiles?id=eq.${id}`, { method: 'DELETE' });
      return { ok: true };
    }

    if (pathname === '/api/profile/prefs') {
      if (method === 'GET') {
        const rows = await sbRest(`profiles?id=eq.${profileId}&select=prefs_json`);
        return rows[0]?.prefs_json || {};
      }
      const rows = await sbRest(`profiles?id=eq.${profileId}&select=prefs_json`);
      const merged = { ...(rows[0]?.prefs_json || {}), ...body };
      await sbRest(`profiles?id=eq.${profileId}`, { method: 'PATCH', body: { prefs_json: merged } });
      return { ok: true, prefs: merged };
    }

    // ---------- ADMIN PANEL ----------
    if (pathname === '/api/admin/accounts/generate' && method === 'GET') {
      return { username: randomDigits(10), password: randomDigits(6) };
    }
    if (pathname === '/api/admin/accounts') {
      return sbFunction('admin-accounts', { method, body: method === 'POST' ? body : undefined });
    }
    const admAccM = pathname.match(/^\/api\/admin\/accounts\/([^/]+)$/);
    if (admAccM) {
      return sbFunction('admin-accounts', { method, body: { ...body, id: admAccM[1] } });
    }
    if (pathname === '/api/admin/suggestions' && method === 'GET') {
      const rows = await sbRest('suggestions?order=id.desc');
      return (rows || []).map((r) => ({ id: r.id, username: r.user_id, message: r.message, status: r.status }));
    }
    const sugDoneM = pathname.match(/^\/api\/admin\/suggestions\/(\d+)\/done$/);
    if (sugDoneM && method === 'POST') {
      await sbRest(`suggestions?id=eq.${sugDoneM[1]}`, { method: 'PATCH', body: { status: 'done' } });
      return { ok: true };
    }
    if (pathname === '/api/admin/submissions' && method === 'GET') {
      const [repos, items] = await Promise.all([
        sbRest('custom_repos?status=eq.pending&order=id.desc'),
        sbRest('custom_items?status=eq.pending&repo_id=is.null&order=id.desc'),
      ]);
      return { repos: repos || [], items: items || [] };
    }
    const subDecM = pathname.match(/^\/api\/admin\/submissions\/(repo|item)\/(\d+)$/);
    if (subDecM && method === 'POST') {
      const [, kind, id] = subDecM;
      const decision = body.decision === 'reject' ? 'rejected' : 'approved';
      const table = kind === 'repo' ? 'custom_repos' : 'custom_items';
      const rows = await sbRest(`${table}?id=eq.${id}&select=*`);
      await sbRest(`${table}?id=eq.${id}`, { method: 'PATCH', body: { status: decision } });
      if (kind === 'repo') {
        await sbRest(`custom_items?repo_id=eq.${id}`, { method: 'PATCH', body: { status: decision } });
      }
      if (rows[0]?.owner_account_id) {
        await sbRest('notifications', {
          method: 'POST',
          body: {
            account_id: rows[0].owner_account_id,
            type: 'approval',
            title: decision === 'approved' ? `Aprovado: ${rows[0].name || rows[0].title}` : `Recusado: ${rows[0].name || rows[0].title}`,
            body: decision === 'approved' ? 'Publicado para todas as contas!' : 'Mantido apenas na sua conta.',
          },
        }).catch(() => {});
      }
      return { ok: true, status: decision };
    }

    // ---------- SUGGESTIONS & NOTIFICATIONS ----------
    if (pathname === '/api/suggestions' && method === 'POST') {
      const message = String(body.message || '').trim().slice(0, 1000);
      if (!message) throw new Error('Escreva sua sugestão.');
      await sbRest('suggestions', {
        method: 'POST',
        body: { account_id: acc.id, user_id: acc.username, message },
      });
      await notifyAdminsCloud('suggestion', `Nova sugestão de ${acc.displayName}`, message.slice(0, 140));
      return { ok: true };
    }
    if (pathname === '/api/notifications' && method === 'GET') {
      // Verifica lançamentos da Lista de Espera e gera notificação automaticamente
      try {
        const today = new Date().toISOString().slice(0, 10);
        const profs = await sbRest(`profiles?account_id=eq.${acc.id}&select=id`);
        const pids = (profs || []).map((p) => p.id);
        if (pids.length) {
          const due = await sbRest(`waitlist?profile_id=in.(${pids.join(',')})&notified=eq.false&select=*`);
          for (const w of due || []) {
            const rd = String(w.release_date || '').trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(rd) && rd <= today) {
              await sbRest(`waitlist?profile_id=eq.${w.profile_id}&media_type=eq.${w.media_type}&tmdb_id=eq.${w.tmdb_id}`, {
                method: 'PATCH',
                body: { notified: true },
              }).catch(() => {});
              await sbRest('notifications', {
                method: 'POST',
                body: {
                  account_id: acc.id,
                  type: 'waitlist',
                  title: `Lançamento disponível: ${w.title}`,
                  body: `O título da sua Lista de Espera chegou (${rd})!`,
                },
              }).catch(() => {});
            }
          }
        }
      } catch {}
      const items = await sbRest(`notifications?account_id=eq.${acc.id}&order=id.desc&limit=40`);
      const mapped = (items || []).map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        isRead: n.is_read,
        createdAt: n.created_at,
      }));
      return { unread: mapped.filter((n) => !n.isRead).length, items: mapped };
    }
    if (pathname === '/api/notifications/read-all' && method === 'POST') {
      await sbRest(`notifications?account_id=eq.${acc.id}&is_read=eq.false`, { method: 'PATCH', body: { is_read: true } });
      return { ok: true };
    }

    // ---------- WATCHLIST, FAVORITES, WAITLIST, RATINGS, FLAGS, HISTORY ----------
    const toggleListTable = async (table, extra = {}) => {
      const tmdbId = Number(body.tmdbId || 0);
      const type = body.type === 'tv' ? 'tv' : 'movie';
      const ex = await sbRest(`${table}?profile_id=eq.${profileId}&media_type=eq.${type}&tmdb_id=eq.${tmdbId}&select=tmdb_id`);
      if (ex && ex.length) {
        await sbRest(`${table}?profile_id=eq.${profileId}&media_type=eq.${type}&tmdb_id=eq.${tmdbId}`, { method: 'DELETE' });
        return { active: false, inList: false };
      }
      await sbRest(table, {
        method: 'POST',
        body: {
          profile_id: profileId,
          tmdb_id: tmdbId,
          media_type: type,
          title: String(body.title || ''),
          year: String(body.year || ''),
          poster: String(body.poster || ''),
          backdrop: String(body.backdrop || ''),
          overview: String(body.overview || ''),
          rating: Number(body.rating || 0),
          ...extra,
        },
      });
      return { active: true, inList: true };
    };

    const mapMediaRow = (r) => ({
      tmdbId: Number(r.tmdb_id),
      type: r.media_type,
      title: r.title,
      year: r.year || '',
      releaseDate: r.release_date || '',
      poster: r.poster || '',
      backdrop: r.backdrop || '',
      overview: r.overview || '',
      rating: Number(r.rating || 0),
      season: r.season || 1,
      episode: r.episode || 1,
      serverId: r.server_id || 'vidsrc',
      positionSec: Number(r.position_sec || 0),
      durationSec: Number(r.duration_sec || 0),
    });

    if (pathname === '/api/online/watchlist' && method === 'GET') {
      return (await sbRest(`online_watchlist?profile_id=eq.${profileId}&order=created_at.desc`)).map(mapMediaRow);
    }
    if (pathname === '/api/online/watchlist/toggle' && method === 'POST') return toggleListTable('online_watchlist');

    if (pathname === '/api/online/favorites' && method === 'GET') {
      return (await sbRest(`favorites?profile_id=eq.${profileId}&order=created_at.desc`)).map(mapMediaRow);
    }
    if (pathname === '/api/online/favorites/toggle' && method === 'POST') return toggleListTable('favorites');

    if (pathname === '/api/online/waitlist' && method === 'GET') {
      return (await sbRest(`waitlist?profile_id=eq.${profileId}&order=created_at.desc`)).map(mapMediaRow);
    }
    if (pathname === '/api/online/waitlist/toggle' && method === 'POST') {
      return toggleListTable('waitlist', { release_date: String(body.releaseDate || body.year || '') });
    }

    if (pathname === '/api/online/ratings' && method === 'GET') {
      const rows = await sbRest(`user_ratings?profile_id=eq.${profileId}`);
      return (rows || []).map((r) => ({ tmdbId: Number(r.tmdb_id), type: r.media_type, score: Number(r.score) }));
    }
    if (pathname === '/api/online/ratings' && method === 'POST') {
      const score = Math.round(Math.max(0, Math.min(5, Number(body.score || 0))) * 10) / 10;
      await sbRest('user_ratings', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates',
        body: {
          profile_id: profileId,
          tmdb_id: Number(body.tmdbId),
          media_type: body.type === 'tv' ? 'tv' : 'movie',
          score,
          updated_at: new Date().toISOString(),
        },
      });
      return { ok: true, score };
    }

    if (pathname === '/api/online/flags' && method === 'GET') {
      const rows = await sbRest(`profile_title_flags?profile_id=eq.${profileId}&order=created_at.desc`);
      const m = (rows || []).map((r) => ({ tmdbId: Number(r.tmdb_id), type: r.media_type, flag: r.flag, title: r.title, poster: r.poster }));
      return { hidden: m.filter((x) => x.flag === 'hidden'), watched: m.filter((x) => x.flag === 'watched') };
    }
    if (pathname === '/api/online/flags/toggle' && method === 'POST') {
      const tmdbId = Number(body.tmdbId || 0);
      const type = body.type === 'tv' ? 'tv' : 'movie';
      const flag = body.flag === 'watched' ? 'watched' : 'hidden';
      const ex = await sbRest(`profile_title_flags?profile_id=eq.${profileId}&media_type=eq.${type}&tmdb_id=eq.${tmdbId}&flag=eq.${flag}&select=tmdb_id`);
      if (ex && ex.length) {
        await sbRest(`profile_title_flags?profile_id=eq.${profileId}&media_type=eq.${type}&tmdb_id=eq.${tmdbId}&flag=eq.${flag}`, { method: 'DELETE' });
        return { active: false, flag };
      }
      await sbRest('profile_title_flags', {
        method: 'POST',
        body: { profile_id: profileId, tmdb_id: tmdbId, media_type: type, flag, title: String(body.title || ''), poster: String(body.poster || '') },
      });
      return { active: true, flag };
    }

    if (pathname === '/api/online/history' && method === 'GET') {
      return (await sbRest(`online_history?profile_id=eq.${profileId}&order=updated_at.desc&limit=20`)).map(mapMediaRow);
    }
    if (pathname === '/api/online/history' && method === 'POST') {
      await sbRest('online_history', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates',
        body: {
          profile_id: profileId,
          tmdb_id: Number(body.tmdbId),
          media_type: body.type === 'tv' ? 'tv' : 'movie',
          title: String(body.title || ''),
          year: String(body.year || ''),
          poster: String(body.poster || ''),
          backdrop: String(body.backdrop || ''),
          overview: String(body.overview || ''),
          rating: Number(body.rating || 0),
          season: Math.max(1, Number(body.season || 1)),
          episode: Math.max(1, Number(body.episode || 1)),
          server_id: String(body.serverId || 'vidsrc'),
          updated_at: new Date().toISOString(),
        },
      });
      return { ok: true };
    }

    if (pathname === '/api/online/history/progress' && method === 'POST') {
      const tmdbId = Number(body.tmdbId || 0);
      const type = body.type === 'tv' ? 'tv' : 'movie';
      const pos = Math.max(0, Number(body.positionSec || 0));
      const dur = Math.max(0, Number(body.durationSec || 0));
      const watched = dur > 0 && pos / dur >= 0.9;
      await sbRest(`online_history?profile_id=eq.${profileId}&media_type=eq.${type}&tmdb_id=eq.${tmdbId}`, {
        method: 'PATCH',
        body: {
          position_sec: pos,
          duration_sec: dur,
          watched,
          updated_at: new Date().toISOString(),
        },
      }).catch(() => {});
      return { ok: true, positionSec: pos, durationSec: dur, watched };
    }

    // ---------- REPOS & CUSTOM ITEMS ----------
    if (pathname === '/api/player/sources' && method === 'GET') {
      const repos = await sbRest('custom_repos?order=id.asc');
      return { repos: (repos || []).map((r) => ({ id: r.id, name: r.name, kind: r.kind, status: r.status })) };
    }
    if (pathname === '/api/custom/items' && method === 'GET') {
      const q = String(u.searchParams.get('q') || '').trim().toLowerCase();
      const repoId = Number(u.searchParams.get('repoId') || 0);
      let rows = await sbRest(`custom_items?order=id.desc${repoId ? `&repo_id=eq.${repoId}` : ''}`);
      rows = (rows || []).map((r) => ({
        id: r.id,
        source: 'custom',
        title: r.title,
        type: r.media_type === 'tv' ? 'tv' : 'movie',
        category: r.category || 'Filmes',
        year: r.year || '',
        poster: r.poster || '',
        overview: r.description || '',
        streamUrl: r.stream_url || '',
        pageUrl: r.page_url || '',
        episodes: Array.isArray(r.episodes_json) ? r.episodes_json : [],
        repoId: r.repo_id,
        status: r.status,
      }));
      const qNorm = normalizeSearchText(q);
      return qNorm
        ? rows
            .map((r) => {
              const hay = normalizeSearchText(`${r.title} ${r.overview} ${r.category}`);
              const subHit = hay.includes(qNorm);
              const titleScore = fuzzySimilarity(qNorm, normalizeSearchText(r.title));
              const score = subHit ? Math.max(0.95, titleScore) : titleScore;
              return { r, score };
            })
            .filter((x) => x.score >= (qNorm.length <= 4 ? 0.68 : 0.6))
            .sort((a, b) => b.score - a.score)
            .map((x) => x.r)
        : rows;
    }
    if (pathname === '/api/custom/items' && method === 'POST') {
      const rawUrl = String(body.url || '').trim();
      const isDirect = /\.(mp4|webm|ogv|m4v|m3u8)(\?.*)?$/i.test(rawUrl);
      const status = acc.role === 'admin' ? 'approved' : 'pending';
      const res = await sbRest('custom_items', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          owner_account_id: acc.id,
          title: String(body.title || '').trim(),
          media_type: body.type === 'tv' || (body.episodes || []).length > 1 ? 'tv' : 'movie',
          year: String(body.year || ''),
          poster: String(body.poster || ''),
          description: String(body.description || ''),
          stream_url: isDirect ? rawUrl : '',
          page_url: isDirect ? '' : rawUrl,
          episodes_json: Array.isArray(body.episodes) ? body.episodes : [],
          status,
        },
      });
      if (status === 'pending') await notifyAdminsCloud('submission', `Novo link pendente: ${body.title}`, `Enviado por ${acc.displayName}`);
      return { ok: true, id: res[0]?.id, status };
    }
    const delCiM = pathname.match(/^\/api\/custom\/items\/(\d+)$/);
    if (delCiM && method === 'DELETE') {
      await sbRest(`custom_items?id=eq.${delCiM[1]}`, { method: 'DELETE' });
      return { ok: true };
    }
    if (pathname === '/api/custom/repos' && method === 'GET') {
      return sbRest('custom_repos?order=id.desc');
    }
    async function syncCustomRepoCloud(repo) {
      const importedItems = [];
      try {
        if (repo.kind === 'archive_collection') {
          let col = String(repo.url || '').trim();
          const m = col.match(/archive\.org\/details\/([^/?#]+)/i);
          if (m) col = decodeURIComponent(m[1]);
          const q = `mediatype:(movies) AND collection:(${col.replace(/["()]/g, '')})`;
          const res = await fetch(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=description&sort[]=downloads+desc&rows=40&output=json`);
          const data = await res.json();
          for (const d of data.response?.docs || []) {
            importedItems.push({
              owner_account_id: acc.id,
              repo_id: repo.id,
              title: String(d.title || d.identifier),
              media_type: 'movie',
              category: repo.name || 'Archive',
              year: String(d.year || '').slice(0, 4),
              poster: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
              description: (Array.isArray(d.description) ? d.description.join(' ') : String(d.description || '')).replace(/<[^>]+>/g, ' ').slice(0, 500),
              stream_url: '',
              page_url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
              episodes_json: [],
              status: repo.status || 'pending',
            });
          }
        } else if (repo.kind === 'json_url') {
          const data = await (await fetch(repo.url)).json();
          const list = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];
          for (const it of list.slice(0, 100)) {
            if (!it?.title) continue;
            importedItems.push({
              owner_account_id: acc.id,
              repo_id: repo.id,
              title: String(it.title).slice(0, 140),
              media_type: it.type === 'tv' || (Array.isArray(it.episodes) && it.episodes.length > 1) ? 'tv' : 'movie',
              category: String(it.category || repo.name || 'Filmes'),
              year: String(it.year || '').slice(0, 10),
              poster: String(it.poster || ''),
              description: String(it.description || it.overview || '').slice(0, 500),
              stream_url: String(it.streamUrl || it.stream_url || it.url || ''),
              page_url: String(it.pageUrl || it.page_url || ''),
              episodes_json: Array.isArray(it.episodes) ? it.episodes : [],
              status: repo.status || 'pending',
            });
          }
        } else if (repo.kind === 'm3u_url') {
          const txt = await (await fetch(repo.url)).text();
          const lines = txt.split(/\r?\n/);
          let curTitle = '';
          let curPoster = '';
          for (const line of lines) {
            const s = line.trim();
            if (!s) continue;
            if (s.startsWith('#EXTINF')) {
              const logoM = s.match(/tvg-logo="([^"]+)"/i);
              curPoster = logoM ? logoM[1] : '';
              const comma = s.indexOf(',');
              curTitle = comma >= 0 ? s.slice(comma + 1).trim() : 'Vídeo';
            } else if (/^https?:\/\//i.test(s)) {
              importedItems.push({
                owner_account_id: acc.id,
                repo_id: repo.id,
                title: (curTitle || s.split('/').pop() || 'Vídeo').slice(0, 140),
                media_type: 'movie',
                category: repo.name || 'M3U',
                year: '',
                poster: curPoster,
                description: '',
                stream_url: s,
                page_url: '',
                episodes_json: [],
                status: repo.status || 'pending',
              });
              curTitle = '';
              curPoster = '';
              if (importedItems.length >= 100) break;
            }
          }
        }
        if (importedItems.length) {
          await sbRest(`custom_items?repo_id=eq.${repo.id}`, { method: 'DELETE' }).catch(() => {});
          await sbRest('custom_items', { method: 'POST', body: importedItems });
          await sbRest(`custom_repos?id=eq.${repo.id}`, { method: 'PATCH', body: { last_synced_at: new Date().toISOString() } }).catch(() => {});
        }
      } catch {}
      return importedItems.length;
    }

    if (pathname === '/api/custom/repos' && method === 'POST') {
      const status = acc.role === 'admin' ? 'approved' : 'pending';
      const created = await sbRest('custom_repos', {
        method: 'POST',
        prefer: 'return=representation',
        body: { owner_account_id: acc.id, name: String(body.name || '').trim(), kind: body.kind || 'archive_collection', url: String(body.url || '').trim(), status },
      });
      const repo = created[0];
      const imported = repo ? await syncCustomRepoCloud(repo) : 0;
      if (status === 'pending') await notifyAdminsCloud('submission', `Novo repositório pendente: ${body.name}`, `Enviado por ${acc.displayName}`);
      return { ok: true, id: repo?.id, imported, status };
    }
    const syncRepoM = pathname.match(/^\/api\/custom\/repos\/(\d+)\/sync$/);
    if (syncRepoM && method === 'POST') {
      const rows = await sbRest(`custom_repos?id=eq.${syncRepoM[1]}`);
      if (!rows || !rows[0]) throw new Error('Repositório não encontrado.');
      const imported = await syncCustomRepoCloud(rows[0]);
      return { ok: true, imported };
    }
    const delRepoM = pathname.match(/^\/api\/custom\/repos\/(\d+)$/);
    if (delRepoM && method === 'DELETE') {
      await sbRest(`custom_repos?id=eq.${delRepoM[1]}`, { method: 'DELETE' });
      return { ok: true };
    }

    // ---------- Recomendações Inteligentes Multi-Semente (Supabase + TMDB) ----------
    if (pathname === '/api/online/recommendations' && method === 'GET') {
      try {
        const [kids, histRows, favRows, ratingRows, watchRows, flagRows] = await Promise.all([
          getActiveKidsPolicy(),
          sbRest(`online_history?profile_id=eq.${profileId}&order=updated_at.desc&limit=20&select=tmdb_id,media_type,title,updated_at`).catch(() => []),
          sbRest(`favorites?profile_id=eq.${profileId}&order=created_at.desc&limit=12&select=tmdb_id,media_type,title,created_at`).catch(() => []),
          sbRest(`user_ratings?profile_id=eq.${profileId}&order=score.desc,updated_at.desc&limit=20&select=tmdb_id,media_type,score,updated_at`).catch(() => []),
          sbRest(`online_watchlist?profile_id=eq.${profileId}&order=created_at.desc&limit=10&select=tmdb_id,media_type,title,created_at`).catch(() => []),
          sbRest(`profile_title_flags?profile_id=eq.${profileId}&select=tmdb_id,media_type,flag`).catch(() => []),
        ]);
        const hiddenSet = new Set((flagRows || []).filter((r) => r.flag === 'hidden').map((r) => `${r.media_type}:${r.tmdb_id}`));
        const watchedSet = new Set((flagRows || []).filter((r) => r.flag === 'watched').map((r) => `${r.media_type}:${r.tmdb_id}`));
        const lowRatedSet = new Set((ratingRows || []).filter((r) => Number(r.score) > 0 && Number(r.score) <= 2.0).map((r) => `${r.media_type}:${r.tmdb_id}`));
        const historySet = new Set((histRows || []).map((r) => `${r.media_type}:${r.tmdb_id}`));
        const titleLookup = new Map();
        [...(histRows || []), ...(favRows || []), ...(watchRows || [])].forEach((r) => {
          if (r.title) titleLookup.set(`${r.media_type}:${r.tmdb_id}`, r.title);
        });
        const daysAgo = (iso) => {
          const t = Date.parse(String(iso || ''));
          return Number.isFinite(t) ? Math.max(0, (Date.now() - t) / 86400000) : 14;
        };
        const seedMap = new Map();
        const addSeed = (mtRaw, tmdbId, weight, sourceTag, title = '') => {
          const id = Number(tmdbId);
          if (!id) return;
          const mt = mtRaw === 'tv' ? 'tv' : 'movie';
          const k = `${mt}:${id}`;
          if (lowRatedSet.has(k) || hiddenSet.has(k)) return;
          const label = title || titleLookup.get(k) || '';
          const cur = seedMap.get(k);
          if (cur) {
            cur.weight = Math.max(cur.weight, weight) + Math.min(cur.weight, weight) * 0.35;
            if (!cur.title && label) cur.title = label;
            if (sourceTag === 'rating' || (sourceTag === 'fav' && cur.sourceTag !== 'rating')) cur.sourceTag = sourceTag;
          } else {
            seedMap.set(k, { key: k, type: mt, tmdbId: id, weight, sourceTag, title: label });
          }
        };
        (ratingRows || []).forEach((r) => {
          const s = Number(r.score || 0);
          if (s >= 4.0) addSeed(r.media_type, r.tmdb_id, s >= 4.5 ? 3.8 : 3.0, 'rating');
        });
        (favRows || []).forEach((r) => addSeed(r.media_type, r.tmdb_id, 3.2, 'fav', r.title));
        (histRows || []).slice(0, 8).forEach((r) => addSeed(r.media_type, r.tmdb_id, 2.0 / (1 + daysAgo(r.updated_at) / 28), 'history', r.title));
        (watchRows || []).slice(0, 6).forEach((r) => addSeed(r.media_type, r.tmdb_id, 1.2, 'watchlist', r.title));

        const seeds = [...seedMap.values()].sort((a, b) => b.weight - a.weight).slice(0, 6);
        if (!seeds.length) return { reason: '', results: [], shelves: [] };

        const excludeKeys = new Set([...hiddenSet, ...watchedSet, ...historySet, ...lowRatedSet, ...seeds.map((s) => s.key)]);
        const isAllowed = (r, mType) =>
          Boolean(r && r.id && !r.adult && (r.poster_path || r.backdrop_path) && !excludeKeys.has(`${mType}:${r.id}`) && passesKidsItemFilter(r, mType, kids) && !isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`));

        const fetches = await Promise.all(
          seeds.map((s) => fetchTmdb(`${s.type}/${s.tmdbId}/recommendations?page=1`).then((d) => ({ seed: s, list: d.results || [] })).catch(() => ({ seed: s, list: [] })))
        );
        const genreCounts = new Map();
        const langCounts = new Map();
        for (const { seed, list } of fetches) {
          for (const r of list.slice(0, 10)) {
            (r.genre_ids || []).forEach((g) => genreCounts.set(Number(g), (genreCounts.get(Number(g)) || 0) + seed.weight));
            const lg = String(r.original_language || '').toLowerCase();
            if (lg) langCounts.set(lg, (langCounts.get(lg) || 0) + seed.weight);
          }
        }
        const topGenres = new Set([...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]));
        const topLang = [...langCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        const thisYear = new Date().getFullYear();

        const candMap = new Map();
        for (const { seed, list } of fetches) {
          list.forEach((r, idx) => {
            const mType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : seed.type;
            if (!isAllowed(r, mType)) return;
            const k = `${mType}:${r.id}`;
            const contrib = seed.weight * Math.max(0.4, 1 - idx * 0.03);
            const cur = candMap.get(k);
            if (cur) { cur.seedScore += contrib; cur.hits += 1; }
            else {
              const gMatch = (r.genre_ids || []).filter((g) => topGenres.has(Number(g))).length;
              const lMatch = topLang && String(r.original_language || '').toLowerCase() === topLang ? 0.45 : 0;
              const yr = Number(String(r.release_date || r.first_air_date || '').slice(0, 4)) || 0;
              const qual = (Number(r.vote_average || 0) / 10) * Math.min(2.2, Math.log10((Number(r.vote_count || 0) || 1) + 1) * 0.65);
              candMap.set(k, {
                key: k, item: mapTmdbItem(r, mType), seedScore: contrib, hits: 1,
                baseBonus: gMatch * 0.45 + lMatch + (yr >= thisYear - 5 ? 0.25 : 0) + qual,
                prefix: String(r.title || r.name || '').toLowerCase().replace(/[:\-–—(].*$/, '').trim().slice(0, 14),
              });
            }
          });
        }
        const sorted = [...candMap.values()].sort((a, b) => (b.seedScore + b.baseBonus + (b.hits - 1) * 1.4) - (a.seedScore + a.baseBonus + (a.hits - 1) * 1.4));
        const prefixCount = new Map();
        const mainResults = [];
        const mainKeys = new Set();
        for (const c of sorted) {
          if (mainResults.length >= 18) break;
          const p = c.prefix || c.key;
          if (p.length >= 4 && (prefixCount.get(p) || 0) >= 2) continue;
          prefixCount.set(p, (prefixCount.get(p) || 0) + 1);
          mainResults.push(c.item);
          mainKeys.add(c.key);
        }
        const mainReason = seeds.length > 1 ? `Baseado em ${seeds.length} títulos do seu perfil` : seeds[0].title ? `Porque você assistiu "${seeds[0].title}"` : 'Baseado no seu histórico';
        const shelves = [];
        if (mainResults.length) shelves.push({ title: 'Recomendado para você', reason: mainReason, results: mainResults });
        const shelfLabel = (s) =>
          s.sourceTag === 'rating' ? `Porque você avaliou bem "${s.title}"`
            : s.sourceTag === 'fav' ? `Porque você favoritou "${s.title}"`
              : s.sourceTag === 'watchlist' ? `Na vibe de "${s.title}" (Minha Lista)`
                : `Porque você assistiu "${s.title}"`;
        for (const { seed, list } of fetches) {
          if (shelves.length >= 3) break;
          if (!seed.title) continue;
          const shelfItems = [];
          for (const r of list) {
            const mType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : seed.type;
            const k = `${mType}:${r.id}`;
            if (!isAllowed(r, mType) || mainKeys.has(k)) continue;
            shelfItems.push(mapTmdbItem(r, mType));
            mainKeys.add(k);
            if (shelfItems.length >= 14) break;
          }
          if (shelfItems.length >= 5) shelves.push({ title: shelfLabel(seed), reason: '', results: shelfItems });
        }
        return { reason: mainReason, results: mainResults, shelves };
      } catch {
        return { reason: '', results: [], shelves: [] };
      }
    }

    // Helper unificado de restrição Infantil (Home + Discover + AniList)
    async function getActiveKidsPolicy() {
      if (!profileId) return { isKids: false, maxRating: '' };
      try {
        const pr = await sbRest(`profiles?id=eq.${profileId}&select=is_kids,max_rating`);
        const prof = pr?.[0];
        if (!prof || !prof.is_kids) return { isKids: false, maxRating: '' };
        const allowed = ['L', '10', '12'];
        const mr = String(prof.max_rating || '12');
        return { isKids: true, maxRating: allowed.includes(mr) ? mr : '12' };
      } catch {
        return { isKids: false, maxRating: '' };
      }
    }

    function applyAniListKidsFilter(vars, kids) {
      if (!kids?.isKids) return vars;
      vars.genre_not_in = ['Horror', 'Psychological', 'Thriller', 'Ecchi', 'Drama'];
      vars.tag_not_in = [
        'Gore', 'Graphic Violence', 'Extreme Violence', 'Violence', 'Blood',
        'Sexual Content', 'Nudity', 'Explicit Sex', 'Rape', 'Torture', 'Fanservice',
        'Drugs', 'Suicide', 'Self-Harm', 'Murder', 'Seinen', 'Yaoi', 'Yuri',
        'Shounen Ai', 'Shoujo Ai', 'Age Gap', 'Incest', 'BDSM',
      ];
      if (kids.maxRating === 'L' || kids.maxRating === '10') {
        vars.genre_not_in.push('Mystery', 'Romance');
      }
      return vars;
    }

    // Filtro de segurança estrito (allowlist para TV/Animações em perfil Kids: evita novelas/dramas como Ambitions!)
    function passesKidsItemFilter(r, mediaKind, kids) {
      if (!kids?.isKids) return true;
      const gids = Array.isArray(r.genre_ids) ? r.genre_ids : [];
      const hardBan = [27, 53, 80, 10752, 10768, 10766, 10767, 10763, 10764];
      if (gids.some((id) => hardBan.includes(id))) return false;
      if (mediaKind === 'tv') {
        // Exige que o TMDB classifique explicitamente como Família (10751) ou Infantil (10762), e veta Drama (18)
        if (gids.includes(18)) return false;
        if (!gids.includes(10751) && !gids.includes(10762)) return false;
      } else {
        if ((kids.maxRating === 'L' || kids.maxRating === '10') && gids.includes(10749)) return false;
      }
      return true;
    }

    function mergeWithoutGenres(p, csvIds) {
      const set = new Set(String(p.get('without_genres') || '').split(',').map((s) => s.trim()).filter(Boolean));
      String(csvIds || '').split(',').map((s) => s.trim()).filter(Boolean).forEach((id) => set.add(id));
      if (set.size) p.set('without_genres', Array.from(set).join(','));
    }

    if (pathname === '/api/online/row' && method === 'GET') {
      const kind = u.searchParams.get('kind') || 'trending';
      const page = Number(u.searchParams.get('page') || 1);
      const today = new Date().toISOString().slice(0, 10);
      const daysAgo = (n) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const WESTERN_COUNTRIES = 'US|CA|GB|FR|BR|ES|DE|IT|AU|IE|MX|AR';
      const kids = await getActiveKidsPolicy();
      const kidsMovieSuffix = kids.isKids ? `&certification_country=BR&certification.lte=${kids.maxRating}&without_genres=27,53,80,10752${kids.maxRating !== '12' ? ',10749' : ''}` : '';
      const kidsTvQuery = kids.isKids ? '&with_genres=10751|10762&without_genres=16,18,27,53,80,9648,10752,10768,10766,10767,10763,10764' : '&without_genres=16,10767,10763,10766,10764';
      const kidsAnimQuery = kids.isKids ? '&with_genres=16,10751|10762&without_genres=18,27,53,80,9648,10752,10768,10766,10767,10763,10764' : '&with_genres=16';
      const kidsTvBan = kids.isKids ? ',18,27,53,80,9648,10752,10768,10766,10767,10763,10764' : '';

      // Fileiras alimentadas diretamente pela API pública GraphQL da AniList (sem chave, CORS aberto)
      if (kind.startsWith('anilist_')) {
        try {
          const aniOpts =
            kind === 'anilist_airing'
              ? { status: 'RELEASING', sort: ['TRENDING_DESC', 'POPULARITY_DESC'] }
              : kind === 'anilist_crowd'
                ? { sort: ['POPULARITY_DESC'], averageScore_greater: 60 }
                : kind === 'anilist_critics'
                  ? { sort: ['SCORE_DESC'], popularity_greater: 15000 }
                  : { sort: ['TRENDING_DESC'] };
          applyAniListKidsFilter(aniOpts, kids);
          const items = await fetchAniListMedia(aniOpts, page, 20);
          if (items.length) return { results: items, hasKey: true, source: 'anilist' };
        } catch {}
        // Fallback automático para TMDB caso AniList fique indisponível
      }

      const map = {
        trending: kids.isKids
          ? [`discover/movie?sort_by=popularity.desc&primary_release_date.lte=${today}&vote_count.gte=40${kidsMovieSuffix}&page=${page}`, 'movie']
          : [`trending/all/week?page=${page}`, 'movie'],
        movies: [`discover/movie?sort_by=popularity.desc&primary_release_date.lte=${today}&vote_count.gte=40${kidsMovieSuffix}&page=${page}`, 'movie'],
        movies_recent: [`discover/movie?sort_by=primary_release_date.desc&primary_release_date.gte=${daysAgo(90)}&primary_release_date.lte=${today}&vote_count.gte=25${kidsMovieSuffix}&page=${page}`, 'movie'],
        movies_crowd: [`discover/movie?sort_by=popularity.desc&primary_release_date.lte=${today}&vote_count.gte=1200&vote_average.gte=5.6&vote_average.lte=7.5${kidsMovieSuffix}&page=${page}`, 'movie'],
        movies_critics: [`discover/movie?sort_by=vote_average.desc&primary_release_date.lte=${today}&vote_count.gte=500${kidsMovieSuffix}&page=${page}`, 'movie'],
        series: [`discover/tv?sort_by=popularity.desc&first_air_date.lte=${today}${kidsTvQuery}&vote_count.gte=40&page=${page}`, 'tv'],
        // Séries recentes: últimos 2 anos de estreia + episódio exibido nos últimos 14 dias (evita Kamen Rider 1971 e Running Man 2010!)
        series_recent: [`discover/tv?sort_by=popularity.desc&first_air_date.gte=${daysAgo(730)}&air_date.gte=${daysAgo(14)}&air_date.lte=${today}${kidsTvQuery}&vote_count.gte=15&page=${page}`, 'tv'],
        series_crowd: [`discover/tv?sort_by=popularity.desc&first_air_date.lte=${today}${kidsTvQuery}&vote_count.gte=${kids.isKids ? '80' : '500'}&vote_average.gte=5.8&vote_average.lte=7.7&page=${page}`, 'tv'],
        series_critics: [`discover/tv?sort_by=vote_average.desc&first_air_date.lte=${today}${kidsTvQuery}&vote_count.gte=${kids.isKids ? '60' : '250'}&page=${page}`, 'tv'],
        animations: [`discover/tv?${kidsAnimQuery.slice(1)}&with_origin_country=${WESTERN_COUNTRIES}&first_air_date.lte=${today}&sort_by=popularity.desc&vote_count.gte=30&page=${page}`, 'tv'],
        animations_recent: [`discover/tv?${kidsAnimQuery.slice(1)}&with_origin_country=${WESTERN_COUNTRIES}&first_air_date.gte=${daysAgo(1095)}&air_date.gte=${daysAgo(45)}&air_date.lte=${today}&sort_by=popularity.desc&vote_count.gte=10&page=${page}`, 'tv'],
        animations_crowd: [`discover/tv?${kidsAnimQuery.slice(1)}&with_origin_country=${WESTERN_COUNTRIES}&first_air_date.lte=${today}&sort_by=popularity.desc&vote_count.gte=${kids.isKids ? '80' : '200'}&vote_average.gte=5.8&vote_average.lte=7.6&page=${page}`, 'tv'],
        animations_critics: [`discover/tv?${kidsAnimQuery.slice(1)}&with_origin_country=${WESTERN_COUNTRIES}&first_air_date.lte=${today}&sort_by=vote_average.desc&vote_count.gte=${kids.isKids ? '60' : '120'}&page=${page}`, 'tv'],
        anilist_airing: [`discover/tv?with_genres=16&with_original_language=ja&first_air_date.gte=${daysAgo(730)}&air_date.gte=${daysAgo(30)}&air_date.lte=${today}${kidsTvBan ? `&without_genres=${kidsTvBan.slice(1)}` : ''}&sort_by=popularity.desc&page=${page}`, 'tv'],
        anilist_crowd: [`discover/tv?with_genres=16&with_original_language=ja&first_air_date.lte=${today}${kidsTvBan ? `&without_genres=${kidsTvBan.slice(1)}` : ''}&sort_by=popularity.desc&vote_count.gte=200&page=${page}`, 'tv'],
        anilist_critics: [`discover/tv?with_genres=16&with_original_language=ja&first_air_date.lte=${today}${kidsTvBan ? `&without_genres=${kidsTvBan.slice(1)}` : ''}&sort_by=vote_average.desc&vote_count.gte=180&page=${page}`, 'tv'],
        anime: [`discover/tv?with_genres=16&with_original_language=ja&first_air_date.lte=${today}${kidsTvBan ? `&without_genres=${kidsTvBan.slice(1)}` : ''}&sort_by=popularity.desc&page=${page}`, 'tv'],
        airing: [`discover/tv?with_genres=16&with_original_language=ja&first_air_date.gte=${daysAgo(730)}&air_date.lte=${today}${kidsTvBan ? `&without_genres=${kidsTvBan.slice(1)}` : ''}&sort_by=popularity.desc&page=${page}`, 'tv'],
        toprated: [`movie/top_rated?page=${page}`, 'movie'],
        action: [`discover/movie?with_genres=28&primary_release_date.lte=${today}&vote_count.gte=40${kidsMovieSuffix}&sort_by=popularity.desc&page=${page}`, 'movie'],
        scifi: [`discover/movie?with_genres=878&primary_release_date.lte=${today}&vote_count.gte=40${kidsMovieSuffix}&sort_by=popularity.desc&page=${page}`, 'movie'],
      };
      const [ep, fb] = map[kind] || map.trending;
      const d = await fetchTmdb(ep);
      return {
        results: (d.results || [])
          .filter((r) => {
            if (r.adult || r.media_type === 'person' || (!r.poster_path && !r.backdrop_path)) return false;
            if (isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`)) return false;
            const gids = Array.isArray(r.genre_ids) ? r.genre_ids : [];
            if (gids.includes(10767) || gids.includes(10763) || gids.includes(10764)) return false;
            const resolvedType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : r.title ? 'movie' : fb;
            if (!passesKidsItemFilter(r, resolvedType, kids)) return false;
            const rd = String(r.release_date || r.first_air_date || '');
            if (rd && rd > today) return false;
            return true;
          })
          .slice(0, 20)
          .map((r) => mapTmdbItem(r, fb)),
        hasKey: true,
      };
    }

    if (pathname === '/api/online/discover' && method === 'GET') {
      const category = u.searchParams.get('category') || 'movies';
      const sub = u.searchParams.get('sub') || 'all';
      const sortReq = u.searchParams.get('sort') || 'popularity.desc';
      const langFilter = String(u.searchParams.get('lang') || '').trim();
      const yearFilter = String(u.searchParams.get('year') || '').trim();
      let certFilter = String(u.searchParams.get('cert') || '').trim();
      const page = Math.max(1, Math.min(500, Number(u.searchParams.get('page') || 1)));
      const WESTERN_COUNTRIES = 'US|CA|GB|FR|BR|ES|DE|IT|AU|IE|MX|AR';

      // Modo Infantil rigoroso do perfil ativo (aplicado em Filmes, Séries, Animações E Animes/AniList)
      const kids = await getActiveKidsPolicy();
      if (kids.isKids) {
        const allowed = ['L', '10', '12'];
        if (!certFilter || !allowed.includes(certFilter) || allowed.indexOf(certFilter) > allowed.indexOf(kids.maxRating)) {
          certFilter = kids.maxRating;
        }
      }

      // Feed "Animes" (Animações Orientais) alimentado pela AniList GraphQL
      if (category === 'anime') {
        try {
          const aniSortMap = {
            'popularity.desc': ['POPULARITY_DESC'],
            'vote_average.desc': ['SCORE_DESC'],
            'date.desc': ['START_DATE_DESC'],
            'vote_count.desc': ['FAVOURITES_DESC'],
          };
          const vars = { sort: aniSortMap[sortReq] || ['TRENDING_DESC', 'POPULARITY_DESC'] };
          if (yearFilter && /^\d{4}$/.test(yearFilter)) vars.seasonYear = Number(yearFilter);
          if (langFilter === 'ja') vars.countryOfOrigin = 'JP';
          else if (langFilter === 'zh') vars.countryOfOrigin = 'CN';
          else if (langFilter === 'ko') vars.countryOfOrigin = 'KR';

          if (sub === 'airing') { vars.status = 'RELEASING'; vars.sort = ['TRENDING_DESC', 'POPULARITY_DESC']; }
          else if (sub === 'upcoming') { vars.status = 'NOT_YET_RELEASED'; vars.sort = ['POPULARITY_DESC']; }
          else if (sub === 'crowd_favorites') { vars.sort = ['POPULARITY_DESC']; vars.averageScore_greater = 60; }
          else if (sub === 'critics_love') { vars.sort = ['SCORE_DESC']; vars.popularity_greater = 15000; }
          else if (sub === 'top_rated') { vars.sort = ['SCORE_DESC']; vars.popularity_greater = 5000; }
          else if (sub === 'jp') { vars.countryOfOrigin = 'JP'; }
          else if (sub === 'cn') { vars.countryOfOrigin = 'CN'; }
          else if (sub === 'kr') { vars.countryOfOrigin = 'KR'; }
          else if (sub === 'tw') { vars.countryOfOrigin = 'TW'; }
          else if (sub === 'anime_movies') { vars.format = 'MOVIE'; }
          else if (sub === 'shonen') { vars.tag_in = ['Shounen']; }
          else if (sub === 'seinen') { vars.tag_in = ['Seinen']; }
          else if (sub === 'shojo') { vars.tag_in = ['Shoujo']; }
          else if (sub === 'isekai') { vars.tag_in = ['Isekai']; }
          else if (sub === 'mecha') { vars.genre_in = ['Mecha']; }
          else if (sub === 'slice_of_life') { vars.genre_in = ['Slice of Life']; }
          else if (sub === 'psychological') { vars.genre_in = ['Psychological']; }
          else if (sub === 'sports') { vars.genre_in = ['Sports']; }
          else if (sub === 'action') { vars.genre_in = ['Action']; }
          else if (sub === 'adventure') { vars.genre_in = ['Adventure']; }
          else if (sub === 'comedy') { vars.genre_in = ['Comedy']; }
          else if (sub === 'drama') { vars.genre_in = ['Drama']; }
          else if (sub === 'fantasy') { vars.genre_in = ['Fantasy']; }
          else if (sub === 'mystery') { vars.genre_in = ['Mystery']; }
          else if (sub === 'romance') { vars.genre_in = ['Romance']; }
          else if (sub === 'scifi') { vars.genre_in = ['Sci-Fi']; }
          else if (sub === 'horror') { vars.genre_in = ['Horror']; }

          applyAniListKidsFilter(vars, kids);
          // Em perfil infantil, evita retornar terror/psicológico mesmo se clicar na subcategoria
          if (kids.isKids && ['horror', 'psychological', 'seinen'].includes(sub)) {
            return { results: [], hasKey: true, source: 'anilist', page: 1, totalPages: 1, totalResults: 0 };
          }

          const aniRes = await fetchAniListPage(vars, page, 24);
          if (aniRes.results.length) {
            return {
              results: aniRes.results,
              hasKey: true,
              source: 'anilist',
              page: aniRes.page,
              totalPages: aniRes.totalPages,
              totalResults: aniRes.totalResults,
            };
          }
        } catch (err) {
          console.warn('[Plasma AniList] Fallback para TMDB:', err?.message || err);
        }
      }

      const today = new Date().toISOString().slice(0, 10);
      const sixMonthsAgo = new Date(Date.now() - 180 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const twoYearsAgo = new Date(Date.now() - 730 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const isMovie =
        category === 'movies' ||
        (category === 'animations' && sub === 'anim_movies') ||
        (category === 'anime' && sub === 'anime_movies');
      const mediaEp = isMovie ? 'discover/movie' : 'discover/tv';
      const sortMap = {
        'popularity.desc': 'popularity.desc',
        'vote_average.desc': 'vote_average.desc',
        'date.desc': isMovie ? 'primary_release_date.desc' : 'first_air_date.desc',
        'vote_count.desc': 'vote_count.desc',
      };
      const sortBy = sortMap[sortReq] || 'popularity.desc';
      const p = new URLSearchParams({ include_adult: 'false', page: String(page), sort_by: sortBy });
      if (langFilter && /^[a-z]{2}$/.test(langFilter)) p.set('with_original_language', langFilter);
      if (yearFilter && /^\d{4}$/.test(yearFilter)) p.set(isMovie ? 'primary_release_year' : 'first_air_date_year', yearFilter);
      if (certFilter && isMovie) { p.set('certification_country', 'BR'); p.set('certification.lte', certFilter); }
      if (kids.isKids) {
        mergeWithoutGenres(p, '18,27,53,80,9648,10752,10768,10766,10767,10763,10764');
        if (!isMovie && !p.has('with_genres')) p.set('with_genres', '10751|10762');
      }
      if (sortBy === 'vote_average.desc') p.set('vote_count.gte', category === 'anime' ? '80' : '200');
      if (sortBy.includes('date.desc')) { p.set(isMovie ? 'primary_release_date.lte' : 'first_air_date.lte', today); p.set('vote_count.gte', '15'); }

      let endpoint = `${mediaEp}?${p.toString()}`;
      if (category === 'movies') {
        const MG = { action: '28', adventure: '12', animation: '16', comedy: '35', crime: '80', documentary: '99', drama: '18', family: '10751', fantasy: '14', history: '36', horror: '27', music: '10402', mystery: '9648', romance: '10749', scifi: '878', thriller: '53', war: '10752', western: '37' };
        if (sub === 'upcoming') {
          p.set('primary_release_date.gte', today);
          p.set('sort_by', 'popularity.desc');
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'trending') {
          endpoint = `trending/movie/week?page=${page}`;
        } else if (sub === 'now_playing') {
          p.set('primary_release_date.gte', sixMonthsAgo);
          p.set('primary_release_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'crowd_favorites') {
          p.set('primary_release_date.lte', today);
          p.set('sort_by', 'popularity.desc');
          p.set('vote_count.gte', '1200');
          p.set('vote_average.gte', '5.6');
          p.set('vote_average.lte', '7.5');
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'critics_love' || sub === 'top_rated') {
          p.set('primary_release_date.lte', today);
          p.set('sort_by', 'vote_average.desc');
          p.set('vote_count.gte', '450');
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'classic') {
          p.set('primary_release_date.lte', '1999-12-31');
          p.set('vote_count.gte', '200');
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'live_action') {
          p.set('without_genres', '16');
          p.set('primary_release_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'br') {
          p.set('with_origin_country', 'BR');
          p.set('primary_release_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'us') {
          p.set('with_origin_country', 'US');
          p.set('primary_release_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'europe') {
          p.set('with_origin_country', 'GB|FR|DE|IT|ES');
          p.set('primary_release_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'asia') {
          p.set('with_origin_country', 'JP|KR|CN|IN|TH|HK');
          p.set('primary_release_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'latam') {
          p.set('with_origin_country', 'BR|AR|MX|CL|CO');
          p.set('primary_release_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else {
          p.set('primary_release_date.lte', today);
          if (MG[sub]) p.set('with_genres', MG[sub]);
          endpoint = `${mediaEp}?${p.toString()}`;
        }
      } else if (category === 'series') {
        const TG = { action_adventure: '10759', comedy: '35', crime: '80', documentary: '99', drama: '18', family: '10751', kids: '10762', mystery: '9648', reality: '10764', scifi_fantasy: '10765', war_politics: '10768', western: '37' };
        // Mantém Séries focado em live-action e mescla sem perder filtros do Modo Infantil
        if (sub !== 'reality') mergeWithoutGenres(p, '16,10767,10763,10766,10764');
        if (kids.isKids) p.set('with_genres', '10751|10762');
        if (sub === 'upcoming') {
          p.set('first_air_date.gte', today);
          p.set('sort_by', 'popularity.desc');
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'trending') {
          endpoint = kids.isKids ? `${mediaEp}?${p.toString()}` : `trending/tv/week?page=${page}`;
        } else if (sub === 'on_the_air') {
          p.set('first_air_date.gte', twoYearsAgo);
          p.set('air_date.gte', sixMonthsAgo);
          p.set('air_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'crowd_favorites') {
          p.set('first_air_date.lte', today);
          p.set('sort_by', 'popularity.desc');
          p.set('vote_count.gte', '500');
          p.set('vote_average.gte', '5.8');
          p.set('vote_average.lte', '7.7');
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'critics_love' || sub === 'top_rated') {
          p.set('first_air_date.lte', today);
          p.set('sort_by', 'vote_average.desc');
          p.set('vote_count.gte', '250');
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'kdrama') {
          p.set('with_origin_country', 'KR');
          p.set('without_genres', '16,10767,10763');
          p.set('first_air_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'jdrama') {
          p.set('with_origin_country', 'JP');
          p.set('without_genres', '16,10767,10763');
          p.set('first_air_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'uk') {
          p.set('with_origin_country', 'GB');
          p.set('first_air_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else if (sub === 'br') {
          p.set('with_origin_country', 'BR');
          p.set('first_air_date.lte', today);
          endpoint = `${mediaEp}?${p.toString()}`;
        } else {
          p.set('first_air_date.lte', today);
          if (TG[sub]) p.set('with_genres', TG[sub]);
          endpoint = `${mediaEp}?${p.toString()}`;
        }
      } else if (category === 'animations') {
        // Animações Ocidentais (EUA, Canadá, França, Brasil, Europa, América Latina)
        p.set('with_origin_country', WESTERN_COUNTRIES);
        const WG = { action_adventure: '16,10759', comedy: '16,35', scifi_fantasy: '16,10765', family: '16,10751', kids: '16,10762', mystery: '16,9648', drama: '16,18' };
        if (sub === 'anim_movies') {
          p.set('with_genres', '16');
          p.set('primary_release_date.lte', today);
        } else if (sub === 'airing') {
          p.set('with_genres', '16');
          p.set('air_date.gte', sixMonthsAgo);
          p.set('air_date.lte', today);
        } else if (sub === 'crowd_favorites') {
          p.set('with_genres', '16');
          p.set('first_air_date.lte', today);
          p.set('sort_by', 'popularity.desc');
          p.set('vote_count.gte', '200');
          p.set('vote_average.gte', '5.8');
          p.set('vote_average.lte', '7.6');
        } else if (sub === 'critics_love' || sub === 'top_rated') {
          p.set('with_genres', '16');
          p.set('first_air_date.lte', today);
          p.set('sort_by', 'vote_average.desc');
          p.set('vote_count.gte', '120');
        } else if (sub === 'classic') {
          p.set('with_genres', '16');
          p.set('first_air_date.lte', '1999-12-31');
          p.set('vote_count.gte', '40');
        } else if (sub === 'br') {
          p.set('with_origin_country', 'BR');
          p.set('with_genres', '16');
          p.set('first_air_date.lte', today);
        } else if (sub === 'us') {
          p.set('with_origin_country', 'US');
          p.set('with_genres', '16');
          p.set('first_air_date.lte', today);
        } else if (sub === 'fr') {
          p.set('with_origin_country', 'FR');
          p.set('with_genres', '16');
          p.set('first_air_date.lte', today);
        } else if (sub === 'adult') {
          p.set('with_genres', '16,35');
          p.set('without_genres', '10762');
          p.set('first_air_date.lte', today);
        } else if (WG[sub]) {
          p.set('with_genres', WG[sub]);
          p.set('first_air_date.lte', today);
        } else {
          p.set('with_genres', '16');
          p.set('first_air_date.lte', today);
        }
        endpoint = `${mediaEp}?${p.toString()}`;
      } else if (category === 'anime') {
        // Fallback TMDB caso AniList não responda
        const origLang = sub === 'cn' ? 'zh' : sub === 'kr' ? 'ko' : 'ja';
        p.set('with_original_language', origLang);
        p.set('with_genres', '16');
        if (sub === 'airing') { p.set('air_date.gte', sixMonthsAgo); p.set('air_date.lte', today); }
        else if (sub === 'critics_love' || sub === 'top_rated') { p.set('sort_by', 'vote_average.desc'); p.set('vote_count.gte', '120'); }
        endpoint = `${mediaEp}?${p.toString()}`;
      }

      const d = await fetchTmdb(endpoint);
      return {
        results: (d.results || [])
          .filter((r) => {
            if (r.adult || r.media_type === 'person' || (!r.poster_path && !r.backdrop_path)) return false;
            if (isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`)) return false;
            if (!passesKidsItemFilter(r, isMovie ? 'movie' : 'tv', kids)) return false;
            return true;
          })
          .map((r) => mapTmdbItem(r, isMovie ? 'movie' : 'tv')),
        hasKey: true,
        page: d.page || page,
        totalPages: Math.min(500, d.total_pages || 1),
        totalResults: d.total_results || 0,
      };
    }

    if (pathname === '/api/online/search' && method === 'GET') {
      const rawQ = String(u.searchParams.get('q') || '').trim();
      const scope = String(u.searchParams.get('scope') || 'all');
      const mediaFilter = String(u.searchParams.get('media') || 'all');
      const yearParam = String(u.searchParams.get('year') || '').trim();
      const minRating = Number(u.searchParams.get('minRating') || 0);
      const page = Number(u.searchParams.get('page') || 1);
      const qMatch = rawQ.match(/^["'“”](.+)["'“”]$/);
      const exactMode = Boolean(qMatch);
      const cleanQ = (qMatch ? qMatch[1] : rawQ).trim();
      if (isAdultText(cleanQ)) {
        return { results: [], people: [], exactMode, hasKey: true, page: 1, totalPages: 1, totalResults: 0, fallbackUsed: false, correctedFrom: null, effectiveQuery: null };
      }
      const isPureYear = !exactMode && /^\d{4}$/.test(cleanQ) && Number(cleanQ) >= 1888 && Number(cleanQ) <= 2035;
      const effectiveYear = yearParam || (isPureYear ? cleanQ : '');
      if (!cleanQ && !effectiveYear) return { results: [], people: [], exactMode, hasKey: true, page: 1, totalPages: 1, totalResults: 0, fallbackUsed: false, correctedFrom: null, effectiveQuery: null };

      const kids = await getActiveKidsPolicy();
      const needle = cleanQ.toLowerCase();
      const queryNorm = normalizeSearchText(cleanQ);
      let people = [];
      let rawItems = [];
      let totalPages = 1;
      let totalResults = 0;
      let fallbackUsed = false;
      let correctedFrom = null;
      let effectiveQuery = null;

      const filterAndMap = (items) => {
        const seen = new Set();
        const out = [];
        for (const r of items) {
          if (!r || r.adult || (!r.poster_path && !r.backdrop_path)) continue;
          if (mediaFilter === 'anime' && !((r.genre_ids || []).includes(16) || r.original_language === 'ja')) continue;
          const resolvedType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : r.title ? 'movie' : 'tv';
          if (!passesKidsItemFilter(r, resolvedType, kids)) continue;
          const it = mapTmdbItem(r);
          if (isAdultText(`${it.title} ${it.originalTitle} ${it.overview}`)) continue;
          if (effectiveYear && !String(it.year || '').startsWith(effectiveYear)) continue;
          if (minRating > 0 && it.rating < minRating) continue;
          if (exactMode && !it.title.toLowerCase().includes(needle) && !it.originalTitle.toLowerCase().includes(needle)) continue;
          const k = `${it.type}:${it.tmdbId}`;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push(it);
        }
        return out;
      };

      if (effectiveYear && (!cleanQ || isPureYear)) {
        const isTv = mediaFilter === 'tv' || mediaFilter === 'anime';
        const ep = isTv
          ? `discover/tv?first_air_date_year=${effectiveYear}&sort_by=popularity.desc&page=${page}${mediaFilter === 'anime' ? '&with_genres=16&with_original_language=ja' : ''}`
          : `discover/movie?primary_release_year=${effectiveYear}&sort_by=popularity.desc&page=${page}`;
        const d = await fetchTmdb(ep);
        rawItems = (d.results || []).map((r) => ({ ...r, media_type: isTv ? 'tv' : 'movie' }));
        totalPages = Math.min(100, d.total_pages || 1);
        totalResults = d.total_results || rawItems.length;
      } else if (scope === 'person') {
        const dp = await fetchTmdb(`search/person?include_adult=false&page=${page}&query=${encodeURIComponent(cleanQ)}`);
        let personRows = dp.results || [];
        if (exactMode) personRows = personRows.filter((p) => String(p.name || '').toLowerCase().includes(needle));
        people = personRows.slice(0, 12).map((p) => ({
          id: p.id, name: p.name, department: p.known_for_department || '', photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
        }));
        if (page === 1 && !exactMode && queryNorm.length >= 3 && people.length === 0) {
          const attempts = buildFallbackSearchAttempts(cleanQ);
          const candidateMap = new Map();
          for (let i = 0; i < attempts.length; i += 3) {
            const batch = attempts.slice(i, i + 3);
            const responses = await Promise.all(
              batch.map((a) => fetchTmdb(`search/person?include_adult=false&page=1&query=${encodeURIComponent(a.q)}`, a.lang).catch(() => ({ results: [] })))
            );
            for (const resp of responses) {
              for (const p of resp.results || []) {
                if (!p || !p.id || candidateMap.has(p.id)) continue;
                const score = fuzzySimilarity(queryNorm, normalizeSearchText(p.name || ''));
                if (score >= minFallbackScore(queryNorm)) candidateMap.set(p.id, { p, score });
              }
            }
            const best = [...candidateMap.values()].sort((a, b) => b.score - a.score)[0];
            if (best && best.score >= 0.72) break;
          }
          const ranked = [...candidateMap.values()].sort((a, b) => b.score - a.score || Number(b.p.popularity || 0) - Number(a.p.popularity || 0));
          if (ranked.length) {
            personRows = ranked.map((x) => x.p);
            people = personRows.slice(0, 12).map((p) => ({
              id: p.id, name: p.name, department: p.known_for_department || '', photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
            }));
            fallbackUsed = true;
            correctedFrom = cleanQ;
            effectiveQuery = people[0].name;
            totalPages = 1;
          }
        }
        for (const p of personRows.slice(0, 6)) {
          for (const kf of p.known_for || []) rawItems.push(kf);
        }
        if (!fallbackUsed) totalPages = Math.min(20, dp.total_pages || 1);
        totalResults = rawItems.length;
      } else {
        const makeSearchEp = (qVal) => (mediaFilter === 'movie'
          ? `search/movie?include_adult=false&page=${page}&query=${encodeURIComponent(qVal)}${effectiveYear ? `&primary_release_year=${effectiveYear}` : ''}`
          : mediaFilter === 'tv' || mediaFilter === 'anime'
            ? `search/tv?include_adult=false&page=${page}&query=${encodeURIComponent(qVal)}${effectiveYear ? `&first_air_date_year=${effectiveYear}` : ''}`
            : `search/multi?include_adult=false&page=${page}&query=${encodeURIComponent(qVal)}`);
        const d = await fetchTmdb(makeSearchEp(cleanQ));
        if (scope === 'all') {
          people = (d.results || []).filter((r) => r.media_type === 'person' && (!exactMode || String(r.name || '').toLowerCase().includes(needle))).slice(0, 10).map((p) => ({
            id: p.id, name: p.name, department: p.known_for_department || '', photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
          }));
        }
        rawItems = (d.results || []).filter((r) => r.media_type !== 'person').map((r) => ({
          ...r,
          media_type: r.media_type || (mediaFilter === 'movie' ? 'movie' : 'tv'),
        }));
        totalPages = Math.min(100, d.total_pages || 1);
        totalResults = d.total_results || rawItems.length;
      }

      let results = filterAndMap(rawItems);

      // Fallback rápido no modo nuvem/Android (normalização, en-US, prefixo/tokens + re-ranking fuzzy)
      if (scope !== 'person' && !(effectiveYear && (!cleanQ || isPureYear)) && page === 1 && !exactMode && queryNorm.length >= 3 && people.length === 0) {
        const primaryBestScore = results.reduce((mx, it) => Math.max(mx, scoreTmdbCandidate(queryNorm, it)), 0);
        if (results.length === 0 || primaryBestScore < 0.52) {
          const threshold = minFallbackScore(queryNorm);
          const attempts = buildFallbackSearchAttempts(cleanQ);
          const fallbackItems = new Map();
          const fallbackPeople = new Map();
          const primaryItemsByKey = new Map(results.map((it) => [`${it.type}:${it.tmdbId}`, { item: it, score: scoreTmdbCandidate(queryNorm, it) }]));
          const makeFbEp = (qVal) => (mediaFilter === 'movie'
            ? `search/movie?include_adult=false&page=1&query=${encodeURIComponent(qVal)}${effectiveYear ? `&primary_release_year=${effectiveYear}` : ''}`
            : mediaFilter === 'tv' || mediaFilter === 'anime'
              ? `search/tv?include_adult=false&page=1&query=${encodeURIComponent(qVal)}${effectiveYear ? `&first_air_date_year=${effectiveYear}` : ''}`
              : `search/multi?include_adult=false&page=1&query=${encodeURIComponent(qVal)}`);

          for (let i = 0; i < attempts.length; i += 3) {
            const batch = attempts.slice(i, i + 3);
            const responses = await Promise.all(
              batch.map((a) => fetchTmdb(makeFbEp(a.q), a.lang).then((d) => ({ d, lang: a.lang })).catch(() => ({ d: { results: [] }, lang: a.lang })))
            );
            for (const { d, lang } of responses) {
              for (const r of d.results || []) {
                if (!r || r.adult) continue;
                if (r.media_type === 'person') {
                  if (scope === 'all') {
                    const score = fuzzySimilarity(queryNorm, normalizeSearchText(r.name || ''));
                    if (score >= threshold && !fallbackPeople.has(r.id)) fallbackPeople.set(r.id, { p: r, score });
                  }
                  continue;
                }
                const mapped = filterAndMap([{ ...r, media_type: r.media_type || (mediaFilter === 'movie' ? 'movie' : 'tv') }]);
                for (const item of mapped) {
                  const key = `${item.type}:${item.tmdbId}`;
                  const score = scoreTmdbCandidate(queryNorm, item);
                  if (score < threshold) continue;
                  const prev = fallbackItems.get(key);
                  const pop = Number(r.popularity || 0);
                  if (!prev || score > prev.score || (score === prev.score && lang === 'pt-BR' && prev.lang !== 'pt-BR')) {
                    fallbackItems.set(key, { item, score, lang, pop });
                  }
                }
              }
            }
            const topItem = [...fallbackItems.values()].sort((a, b) => b.score - a.score)[0];
            const topPerson = [...fallbackPeople.values()].sort((a, b) => b.score - a.score)[0];
            if ((topItem && topItem.score >= 0.72) || (topPerson && topPerson.score >= 0.78)) break;
          }

          if (fallbackItems.size > 0 || fallbackPeople.size > 0) {
            for (const [k, v] of primaryItemsByKey) {
              if (!fallbackItems.has(k) && v.score >= threshold) fallbackItems.set(k, { ...v, lang: 'pt-BR', pop: 0 });
            }
            const rankedItems = [...fallbackItems.values()].sort((a, b) => (b.score - a.score) || (b.pop - a.pop) || (Number(b.item.rating || 0) - Number(a.item.rating || 0)));
            const rankedPeople = [...fallbackPeople.values()].sort((a, b) => (b.score - a.score) || (Number(b.p.popularity || 0) - Number(a.p.popularity || 0)));
            const bestItemScore = rankedItems[0]?.score || 0;
            const bestPersonScore = rankedPeople[0]?.score || 0;
            if (bestItemScore > primaryBestScore || bestPersonScore >= threshold) {
              results = rankedItems.map((x) => x.item);
              if (rankedPeople.length && (bestPersonScore >= 0.72 || bestPersonScore >= bestItemScore - 0.15)) {
                people = rankedPeople.slice(0, 10).map(({ p }) => ({
                  id: p.id, name: p.name, department: p.known_for_department || '', photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '',
                }));
              }
              fallbackUsed = true;
              correctedFrom = cleanQ;
              effectiveQuery = bestPersonScore > bestItemScore && people[0] ? people[0].name : (results[0]?.title || people[0]?.name || null);
              totalPages = 1;
              totalResults = results.length;
            }
          }
        }
      }

      return { results, people, exactMode, hasKey: true, page, totalPages, totalResults: exactMode ? results.length : totalResults, fallbackUsed, correctedFrom, effectiveQuery };
    }

    if (pathname === '/api/online/subtitles' && method === 'GET') {
      const type = u.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
      const tmdbId = u.searchParams.get('tmdbId');
      const season = Math.max(1, Number(u.searchParams.get('season') || 1));
      const episode = Math.max(1, Number(u.searchParams.get('episode') || 1));
      const LANG_NAMES = {
        pob: { code: 'pt-BR', label: 'Português (Brasil)', rank: 1 },
        'pt-br': { code: 'pt-BR', label: 'Português (Brasil)', rank: 1 },
        pb: { code: 'pt-BR', label: 'Português (Brasil)', rank: 1 },
        por: { code: 'pt', label: 'Português', rank: 2 },
        pt: { code: 'pt', label: 'Português', rank: 2 },
        eng: { code: 'en', label: 'English', rank: 3 },
        en: { code: 'en', label: 'English', rank: 3 },
        spa: { code: 'es', label: 'Spanish', rank: 4 },
        spl: { code: 'es-419', label: 'Spanish (Latin America)', rank: 4 },
        fre: { code: 'fr', label: 'French', rank: 5 },
        fra: { code: 'fr', label: 'French', rank: 5 },
        ger: { code: 'de', label: 'German', rank: 6 },
        deu: { code: 'de', label: 'German', rank: 6 },
        ita: { code: 'it', label: 'Italian', rank: 7 },
        ara: { code: 'ar', label: 'Arabic', rank: 9 }, ind: { code: 'id', label: 'Indonesian', rank: 9 },
        rus: { code: 'ru', label: 'Russian', rank: 9 }, tha: { code: 'th', label: 'Thai', rank: 9 },
        jpn: { code: 'ja', label: 'Japanese', rank: 8 },
        kor: { code: 'ko', label: 'Korean', rank: 9 }, hin: { code: 'hi', label: 'Hindi', rank: 9 },
        chi: { code: 'zh', label: 'Chinese', rank: 9 }, zho: { code: 'zh', label: 'Chinese', rank: 9 },
        dut: { code: 'nl', label: 'Dutch', rank: 9 }, pol: { code: 'pl', label: 'Polish', rank: 9 },
        tur: { code: 'tr', label: 'Turkish', rank: 9 },
      };
      try {
        const ext = await fetchTmdb(`${type}/${tmdbId}/external_ids`);
        const imdbId = String(ext.imdb_id || '').trim();
        if (!imdbId) return { imdbId: '', subtitles: [] };
        const fetchOs = async (url) => {
          try {
            const r = await fetch(url);
            if (!r.ok) return [];
            const j = await r.json();
            return Array.isArray(j?.subtitles) ? j.subtitles : [];
          } catch {
            return [];
          }
        };
        const osUrl = type === 'movie'
          ? `https://opensubtitles-v3.strem.io/subtitles/movie/${encodeURIComponent(imdbId)}.json`
          : `https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(imdbId)}:${season}:${episode}.json`;
        let rawSubs = await fetchOs(osUrl);
        if (!rawSubs.length && type === 'tv' && season !== 1) {
          rawSubs = await fetchOs(`https://opensubtitles-v3.strem.io/subtitles/series/${encodeURIComponent(imdbId)}:1:${episode}.json`);
        }
        const perLang = new Map();
        const subtitles = [];
        for (const s of rawSubs) {
          if (!s?.url) continue;
          const m = LANG_NAMES[String(s.lang || '').toLowerCase()];
          if (!m) continue;
          const maxPer = m.rank <= 3 ? 5 : 2;
          const cnt = (perLang.get(m.label) || 0) + 1;
          if (cnt > maxPer) continue;
          perLang.set(m.label, cnt);
          subtitles.push({
            id: String(s.id || `${s.lang}-${cnt}`),
            code: m.code,
            baseLabel: m.label,
            label: cnt > 1 ? `${m.label} (${cnt})` : m.label,
            url: String(s.url),
            _rank: m.rank,
          });
        }
        // --- Wyzie (fonte extra: ~140 idiomas, inclui traduções automáticas) ---
        try {
          const wy = await fetch(`https://sub.wyzie.ru/search?id=${encodeURIComponent(imdbId)}${type === 'tv' ? `&season=${season}&episode=${episode}` : ''}&key=${WYZIE_KEY}`);
          if (wy.ok) {
            const warr = await wy.json();
            for (const w of (Array.isArray(warr) ? warr : [])) {
              if (!w?.url || !w?.language) continue;
              const langRaw = String(w.language).toLowerCase();
              const m = LANG_NAMES[langRaw] || LANG_NAMES[langRaw.split('-')[0]];
              if (!m) continue;
              const maxPer = m.rank <= 3 ? 5 : 2;
              const cnt = (perLang.get(m.label) || 0) + 1;
              if (cnt > maxPer) continue;
              perLang.set(m.label, cnt);
              subtitles.push({
                id: String(w.id || `wyzie-${langRaw}-${cnt}`),
                code: m.code,
                baseLabel: m.label,
                label: cnt > 1 ? `${m.label} (Wyzie ${cnt})` : `${m.label} · Wyzie`,
                url: String(w.url),
                format: String(w.format || 'srt'),
                _rank: m.rank + 0.5,
              });
            }
          }
        } catch {}

        subtitles.sort((a, b) => (a._rank - b._rank) || a.label.localeCompare(b.label));
        return { imdbId, subtitles: subtitles.map(({ _rank, ...rest }) => rest) };
      } catch {
        return { imdbId: '', subtitles: [] };
      }
    }

    if (pathname === '/api/online/details' && method === 'GET') {
      const type = u.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
      const tmdbId = u.searchParams.get('tmdbId');
      const [d, kids, flagRows] = await Promise.all([
        fetchTmdb(`${type}/${tmdbId}?append_to_response=credits,recommendations,similar,keywords,translations,alternative_titles`),
        getActiveKidsPolicy(),
        profileId ? sbRest(`profile_title_flags?profile_id=eq.${profileId}&flag=eq.hidden&select=tmdb_id,media_type`).catch(() => []) : Promise.resolve([]),
      ]);
      const directors = type === 'movie'
        ? (d.credits?.crew || []).filter((c) => c.job === 'Director').map((c) => ({ id: c.id, name: c.name }))
        : (d.created_by || []).map((c) => ({ id: c.id, name: c.name }));
      const hiddenKeys = new Set((flagRows || []).map((r) => `${r.media_type}:${r.tmdb_id}`));
      const selfKey = `${type}:${d.id}`;
      const baseGenreIds = new Set((d.genres || []).map((g) => Number(g.id)).filter(Boolean));
      const baseLang = String(d.original_language || '').toLowerCase();
      const rawKw = type === 'movie' ? d.keywords?.keywords : d.keywords?.results;
      const keywords = (Array.isArray(rawKw) ? rawKw : []).slice(0, 8).map((k) => ({ id: Number(k.id), name: k.name || '' })).filter((k) => k.id && k.name);

      const relMap = new Map();
      const addRel = (r, fbType, baseScore, reasonTag) => {
        if (!r || !r.id || r.adult || (!r.poster_path && !r.backdrop_path)) return;
        const mType = r.media_type === 'movie' || r.media_type === 'tv' ? r.media_type : fbType;
        const k = `${mType}:${r.id}`;
        if (k === selfKey || hiddenKeys.has(k) || !passesKidsItemFilter(r, mType, kids) || isAdultText(`${r.title || r.name || ''} ${r.original_title || r.original_name || ''}`)) return;
        const gOverlap = (r.genre_ids || []).filter((gid) => baseGenreIds.has(Number(gid))).length;
        const langMatch = baseLang && String(r.original_language || '').toLowerCase() === baseLang ? 0.8 : 0;
        const qual = (Number(r.vote_average || 0) / 10) * Math.min(2.0, Math.log10((Number(r.vote_count || 0) || 1) + 1) * 0.6);
        const prev = relMap.get(k);
        if (prev) {
          prev.score += baseScore * 0.9;
          if (reasonTag === 'Franquia' || prev.reasonTag === 'Franquia') prev.reasonTag = 'Franquia';
          else if ((prev.source === 'rec' && reasonTag === 'Similar') || (prev.source === 'sim' && reasonTag === 'Recomendado')) prev.reasonTag = 'Alta afinidade';
        } else {
          relMap.set(k, { item: mapTmdbItem(r, mType), score: baseScore + gOverlap * 0.55 + langMatch + qual, source: reasonTag === 'Recomendado' ? 'rec' : reasonTag === 'Similar' ? 'sim' : 'other', reasonTag });
        }
      };

      let collection = null;
      if (type === 'movie' && d.belongs_to_collection?.id) {
        try {
          const col = await fetchTmdb(`collection/${d.belongs_to_collection.id}`);
          collection = { id: Number(col.id), name: col.name || '' };
          (col.parts || []).forEach((p) => addRel(p, 'movie', 12, 'Franquia'));
        } catch {}
      }
      (d.recommendations?.results || []).slice(0, 20).forEach((r, idx) => addRel(r, type, 4.0 - idx * 0.08, 'Recomendado'));
      (d.similar?.results || []).slice(0, 20).forEach((r, idx) => addRel(r, type, 2.8 - idx * 0.06, 'Similar'));
      if (relMap.size < 8) {
        try {
          const qp = new URLSearchParams({ sort_by: 'popularity.desc', 'vote_count.gte': '40', include_adult: 'false', page: '1' });
          if (keywords.length >= 1) qp.set('with_keywords', keywords.slice(0, 2).map((k) => k.id).join('|'));
          if (baseGenreIds.size) qp.set('with_genres', [...baseGenreIds].slice(0, 2).join(','));
          if (baseLang && baseLang !== 'en') qp.set('with_original_language', baseLang);
          if (kids?.isKids) qp.set('without_genres', '27,80,53');
          const dna = await fetchTmdb(`discover/${type}?${qp.toString()}`);
          (dna.results || []).slice(0, 14).forEach((r, idx) => addRel(r, type, 2.0 - idx * 0.05, 'DNA parecido'));
        } catch {}
      }
      const related = [...relMap.values()].sort((a, b) => b.score - a.score).slice(0, 18).map((e) => ({ ...e.item, relatedReason: e.reasonTag }));

      const trList = Array.isArray(d.translations?.translations) ? d.translations.translations : [];
      const enTr = trList.find((t) => t.iso_639_1 === 'en' && (t.data?.name || t.data?.title));
      const englishTitle = String(enTr?.data?.name || enTr?.data?.title || '').trim();
      const rawAltList = Array.isArray(d.alternative_titles?.results)
        ? d.alternative_titles.results
        : (Array.isArray(d.alternative_titles?.titles) ? d.alternative_titles.titles : []);
      const altTitles = [...new Set(
        rawAltList
          .filter((x) => ['JP', 'US', 'GB', 'EN'].includes(String(x.iso_3166_1 || '').toUpperCase()))
          .map((x) => String(x.title || x.name || '').trim())
          .filter(Boolean)
      )].slice(0, 8);
      return {
        tmdbId: Number(d.id), type, title: d.title || d.name || '', originalTitle: d.original_title || d.original_name || '',
        englishTitle, altTitles,
        tagline: d.tagline || '', overview: d.overview || '', rating: Number(d.vote_average || 0), voteCount: Number(d.vote_count || 0),
        year: String(d.release_date || d.first_air_date || '').slice(0, 4), runtime: Number(d.runtime || d.episode_run_time?.[0] || 0),
        seasonsCount: Number(d.number_of_seasons || 0), episodesCount: Number(d.number_of_episodes || 0),
        genres: (d.genres || []).map((g) => g.name), genreIds: [...baseGenreIds],
        originalLanguage: baseLang, keywords: keywords.map((k) => k.name), collection,
        directors: directors.slice(0, 3),
        poster: d.poster_path ? `https://image.tmdb.org/t/p/w342${d.poster_path}` : '',
        cast: (d.credits?.cast || []).slice(0, 14).map((p) => ({ id: p.id, name: p.name, character: p.character || '', photo: p.profile_path ? `https://image.tmdb.org/t/p/w185${p.profile_path}` : '' })),
        related,
      };
    }

    if (pathname === '/api/online/tv' && method === 'GET') {
      const d = await fetchTmdb(`tv/${u.searchParams.get('tmdbId')}`);
      return { name: d.name || '', seasons: (d.seasons || []).filter((s) => s.season_number > 0).map((s) => ({ season: s.season_number, name: s.name, episodes: s.episode_count || 1 })) };
    }
    if (pathname === '/api/online/tv/season' && method === 'GET') {
      const s = Number(u.searchParams.get('season') || 1);
      const d = await fetchTmdb(`tv/${u.searchParams.get('tmdbId')}/season/${s}`);
      return { season: s, episodes: (d.episodes || []).map((e) => ({ episode: e.episode_number, name: e.name || `Episódio ${e.episode_number}` })) };
    }
    if (pathname === '/api/online/person' && method === 'GET') {
      const id = u.searchParams.get('id');
      const [p, cr] = await Promise.all([fetchTmdb(`person/${id}`), fetchTmdb(`person/${id}/combined_credits`)]);
      const seen = new Set();
      const results = [];
      for (const w of [...(cr.cast || []), ...(cr.crew || [])].sort((a, b) => (b.popularity || 0) - (a.popularity || 0))) {
        if ((w.media_type !== 'movie' && w.media_type !== 'tv') || (!w.poster_path && !w.backdrop_path)) continue;
        const k = `${w.media_type}:${w.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        results.push(mapTmdbItem(w));
      }
      return { person: { id: p.id, name: p.name, department: p.known_for_department || '', biography: p.biography || '', photo: p.profile_path ? `https://image.tmdb.org/t/p/w300${p.profile_path}` : '' }, results };
    }

    const ARCHIVE_JUNK_RE = /\b(trailer|teaser|preview|promo|review|reaction|podcast|soundtrack|ost|gameplay|speedrun|walkthrough|playthrough|let'?s play|making of|behind the scenes|interview|commercial|tv spot|audiobook|audio book|radio drama|radio show|music video|karaoke|unboxing|lecture|sermon|homily|book report|stock video|stock footage)\b/i;
    const arNorm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’`´]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const arStripArt = (s) => String(s || '').replace(/^(the|a|an|o|os|as|um|uma|le|la|les|el|il|der|die|das)\s+/i, '').trim();
    const arCleanTitle = (s) => String(s || '').replace(/\s*\(\s*(?:18|19|20)\d{2}[^)]*\)/g, ' ').replace(/\s*\[[^\]]*\]/g, ' ').replace(/\s*\|\s*.*$/g, ' ').replace(/\b(1080p|720p|480p|bluray|blu-ray|dvdrip|webrip|web-dl|full movie|hd|remastered|restored|eng|english|subtitled|subtitles|documentary|cliffhanger serial|serial)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const arDurSec = (val) => {
      const s = String(val || '').trim();
      if (!s) return 0;
      if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s) || 0;
      const p = s.split(':').map(Number);
      if (p.some((n) => !Number.isFinite(n))) return 0;
      return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0;
    };
    const arYears = (txt) => [...new Set([...String(txt || '').matchAll(/\b(189\d|19\d{2}|20[0-2]\d)\b/g)].map((m) => Number(m[1])))];
    const arExtractFiles = (id, files) => {
      const list = Array.isArray(files) ? files : [];
      const rawVids = list.filter((f) => {
        const name = String(f.name || '');
        if (!/\.(mp4|m4v|webm|ogv)$/i.test(name) || /(_thumb|sample)/i.test(name)) return false;
        if (/\.ia\.mp4$/i.test(name) && list.some((x) => x.name && x.name.toLowerCase() === name.toLowerCase().replace(/\.ia\.mp4$/i, '.mp4'))) return false;
        return true;
      });
      const mp4Bases = new Set(rawVids.filter((f) => /\.mp4$/i.test(f.name || '')).map((f) => String(f.name).replace(/\.mp4$/i, '').toLowerCase()));
      const dedup = rawVids.filter((f) => {
        const name = String(f.name || '');
        if (/\.mp4$/i.test(name)) return true;
        return !mp4Bases.has(name.replace(/\.[^.]+$/, '').toLowerCase());
      });
      const videos = dedup
        .map((f) => {
          const name = String(f.name);
          const ext = (name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
          return {
            name: name.replace(/\.[^.]+$/, '').replace(/_/g, ' '),
            fileName: name,
            size: Number(f.size || 0),
            length: String(f.length || ''),
            durationSec: arDurSec(f.length),
            ext,
            url: `https://archive.org/download/${encodeURIComponent(id)}/${name.split('/').map(encodeURIComponent).join('/')}`,
          };
        })
        .sort((a, b) => {
          const d = (b.ext === '.mp4' ? 1 : 0) - (a.ext === '.mp4' ? 1 : 0);
          if (d !== 0 && dedup.length < 15) return d;
          return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
        });
      const subtitles = list
        .filter((f) => /\.(srt|vtt)$/i.test(String(f.name || '')))
        .map((f) => ({
          label: String(f.name).split('/').pop(),
          url: `https://archive.org/download/${encodeURIComponent(id)}/${String(f.name).split('/').map(encodeURIComponent).join('/')}`,
        }));
      return { videos, subtitles, totalDurationSec: videos.reduce((s, v) => s + (v.durationSec || 0), 0) };
    };

    if (pathname === '/api/archive/match' && method === 'GET') {
      const title = String(u.searchParams.get('title') || '').trim();
      const originalTitle = String(u.searchParams.get('originalTitle') || '').trim();
      const altTitles = String(u.searchParams.get('altTitles') || '').split('||').map((x) => x.trim()).filter(Boolean).slice(0, 6);
      const isTv = u.searchParams.get('type') === 'tv';
      const year = String(u.searchParams.get('year') || '').trim();
      const runtime = Number(u.searchParams.get('runtime') || 0);
      const rawTargets = [];
      const pushT = (t) => {
        const clean = String(t || '').replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim();
        if (clean && !rawTargets.some((x) => x.toLowerCase() === clean.toLowerCase())) rawTargets.push(clean);
      };
      pushT(originalTitle);
      pushT(title);
      for (const at of altTitles.sort((a, b) => b.length - a.length)) {
        if (rawTargets.length >= 6) break;
        pushT(at);
      }
      const targetYear = /^\d{4}/.test(year) ? Number(year.slice(0, 4)) : 0;
      const SEQUEL_SUB_RE = /\b(part|parte|chapter|cap[ií]tulo|vol|volume|episode|epis[oó]dio|book|livro|\d+|ii|iii|iv|v|vi|returns|reloaded|revolutions|resurrection|forever|begins|rises|revenge|awakens|strikes)\b/i;
      for (const b of [...rawTargets]) {
        const noArt = b.replace(/^(the|a|an)\s+/i, '').trim();
        if (noArt && noArt.length >= 3) pushT(noArt);
        if (b.includes(':')) {
          const [hd, tl] = b.split(/:(.*)/s).map((s) => String(s || '').trim());
          if (hd.length >= 5 && (!targetYear || targetYear <= 1985) && !SEQUEL_SUB_RE.test(tl)) pushT(hd);
        }
      }
      if (!rawTargets.length || rawTargets.some((t) => isAdultText(t))) return { best: null, candidates: [] };
      const normTargets = [...new Set(rawTargets.map(arNorm).filter(Boolean))];
      const strippedTargets = [...new Set(normTargets.map(arStripArt).filter(Boolean))];
      const baseParts = [
        'mediatype:(movies)',
        'NOT collection:(adult* OR erotica* OR xxx* OR porn* OR nsfw* OR stag_films)',
        'NOT subject:(porn* OR erotica OR xxx OR nsfw OR hentai)',
      ];
      const titleClause = `(${rawTargets.slice(0, 6).map((t) => `title:("${t.replace(/"/g, ' ')}")`).join(' OR ')})`;
      const runQ = async (extra, rows = 16) => {
        try {
          const r = await fetch(`https://archive.org/advancedsearch.php?q=${encodeURIComponent([...baseParts, ...extra].join(' AND '))}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=creator&fl[]=description&fl[]=downloads&sort[]=downloads+desc&rows=${rows}&page=1&output=json`);
          const j = await r.json();
          return Array.isArray(j.response?.docs) ? j.response.docs : [];
        } catch { return []; }
      };
      const docMap = new Map();
      const addDocs = (arr) => { for (const d of arr || []) if (d?.identifier && !docMap.has(d.identifier)) docMap.set(d.identifier, d); };
      if (targetYear > 0) addDocs(await runQ([titleClause, `(year:[${targetYear - 1} TO ${targetYear + 1}] OR title:(${targetYear}) OR description:(${targetYear}))`], 16));
      if (docMap.size < 4) addDocs(await runQ([titleClause], 16));
      if (docMap.size < 2) {
        const noApos = [...new Set(rawTargets.map((t) => t.replace(/['’]/g, '')).filter((t) => t.length >= 3))].slice(0, 3);
        if (noApos.length) {
          const altClause = `(${noApos.map((t) => `title:("${t.replace(/"/g, ' ')}")`).join(' OR ')})`;
          if (targetYear > 0) addDocs(await runQ([altClause, `(year:[${targetYear - 1} TO ${targetYear + 1}] OR title:(${targetYear}) OR description:(${targetYear}))`], 12));
          if (docMap.size < 2) addDocs(await runQ([altClause], 12));
        }
      }
      const scored = [];
      for (const d of docMap.values()) {
        const id = String(d.identifier || '');
        const docTitle = Array.isArray(d.title) ? d.title.join(' ') : String(d.title || id);
        const cleanDesc = (Array.isArray(d.description) ? d.description.join(' ') : String(d.description || '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (isAdultText(`${docTitle} ${cleanDesc}`) || ARCHIVE_JUNK_RE.test(`${docTitle} ${id}`)) continue;
        const normFull = arNorm(docTitle);
        const normClean = arNorm(arCleanTitle(docTitle));
        const stripFull = arStripArt(normFull);
        const stripClean = arStripArt(normClean);
        const pipeSegs = docTitle.includes('|') ? docTitle.split('|').map((s) => arNorm(arCleanTitle(s))).filter(Boolean) : [];
        const pipeStrip = pipeSegs.map((s) => arStripArt(s));
        let titleScore = 0;
        let exactTitle = false;
        for (const nt of normTargets) {
          const st = arStripArt(nt);
          if (!st) continue;
          if (normClean === nt || normFull === nt || stripClean === st || stripFull === st || pipeSegs.includes(nt) || pipeStrip.includes(st)) { titleScore = Math.max(titleScore, 65); exactTitle = true; }
          else if (st.length >= 4 && (` ${normFull} `.includes(` ${st} `) || ` ${normClean} `.includes(` ${st} `))) {
            const extraLen = Math.max(0, normClean.length - st.length);
            titleScore = Math.max(titleScore, extraLen <= 28 ? 48 : extraLen <= 60 ? 34 : 20);
          } else {
            const tw = st.split(' ').filter((w) => w.length >= 2);
            const dw = new Set(stripFull.split(' ').filter(Boolean));
            if (tw.length >= 2 && tw.filter((w) => dw.has(w)).length / tw.length >= 0.85) titleScore = Math.max(titleScore, 36);
          }
        }
        if (titleScore < 30) continue;
        if (Math.min(...strippedTargets.map((s) => s.length)) <= 2 && !exactTitle && titleScore < 48) continue;
        const docYearNum = /^\d{4}/.test(String(d.year || '')) ? Number(String(d.year).slice(0, 4)) : 0;
        const titleYrs = arYears(`${docTitle} ${id.replace(/[_-]+/g, ' ')}`);
        const strongYrs = [...new Set([...(docYearNum ? [docYearNum] : []), ...titleYrs])];
        const descYrs = arYears(cleanDesc.slice(0, 600));
        let yearScore = 0;
        let yearMatched = false;
        if (targetYear > 0) {
          if (titleYrs.length > 0 && !titleYrs.some((y) => Math.abs(y - targetYear) <= 1)) continue;
          if (strongYrs.some((y) => Math.abs(y - targetYear) <= 1)) { yearScore = 45; yearMatched = true; }
          else if (descYrs.some((y) => Math.abs(y - targetYear) <= 1)) { yearScore = 22; yearMatched = true; }
          else if (strongYrs.length > 0) continue;
        }
        if (targetYear > 1985 && !yearMatched) continue;
        scored.push({
          identifier: id, title: docTitle, year: docYearNum ? String(docYearNum) : (titleYrs[0] ? String(titleYrs[0]) : ''),
          creator: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || ''),
          overview: cleanDesc.slice(0, 600),
          poster: `https://archive.org/services/img/${encodeURIComponent(id)}`,
          embedUrl: `https://archive.org/embed/${encodeURIComponent(id)}`,
          pageUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
          downloads: Number(d.downloads || 0),
          preScore: titleScore + yearScore + Math.min(10, Math.log10((Number(d.downloads) || 0) + 1) * 2.2),
          exactTitle, yearMatched,
        });
      }
      scored.sort((a, b) => b.preScore - a.preScore);
      const minDurSec = targetYear > 0 && targetYear < 1930 ? 300 : 1500;
      const expectedSec = runtime > 0 ? runtime * 60 : 0;
      const verified = (await Promise.all(scored.slice(0, 8).map(async (cand) => {
        try {
          const meta = await (await fetch(`https://archive.org/metadata/${encodeURIComponent(cand.identifier)}`)).json();
          const { videos, subtitles, totalDurationSec } = arExtractFiles(cand.identifier, meta.files);
          if (!videos.length) return null;
          if (totalDurationSec > 0 && totalDurationSec < minDurSec) return null;
          if (isTv && videos.length === 1 && expectedSec > 0 && expectedSec <= 2400 && totalDurationSec > expectedSec * 2.2) return null;
          const totalBytes = videos.reduce((s, v) => s + (v.size || 0), 0);
          if (totalBytes > 0 && totalBytes < 15 * 1024 * 1024 && totalDurationSec < minDurSec) return null;
          let bonus = (videos.some((v) => v.ext === '.mp4') ? 8 : 0) + (totalDurationSec >= 2700 ? 14 : 0) + (isTv && videos.length >= 2 ? 25 : (!isTv && videos.length === 1 ? 4 : 0));
          if (expectedSec > 0 && totalDurationSec > 0 && totalDurationSec / expectedSec >= 0.65 && totalDurationSec / expectedSec <= 1.4) bonus += 14;
          return { ...cand, source: 'archive', videos, subtitles, totalDurationSec: Math.round(totalDurationSec), score: Math.round(cand.preScore + bonus) };
        } catch { return null; }
      }))).filter(Boolean).sort((a, b) => b.score - a.score);
      const minBest = targetYear > 1985 ? 90 : 75;
      return { best: verified.length && verified[0].score >= minBest ? verified[0] : null, candidates: verified };
    }

    if (pathname === '/api/archive/search' && method === 'GET') {
      const q = String(u.searchParams.get('q') || '').trim();
      const col = String(u.searchParams.get('collection') || '').trim();
      const page = Number(u.searchParams.get('page') || 1);
      if (isAdultText(q)) return { results: [], page, totalResults: 0 };
      const parts = [
        'mediatype:(movies)',
        'NOT collection:(adult* OR erotica* OR xxx* OR porn* OR nsfw* OR stag_films)',
        'NOT subject:(porn* OR erotica OR xxx OR nsfw OR hentai)',
      ];
      if (col) parts.push(`collection:(${col})`);
      if (q) {
        const cleanQ = q.replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim();
        const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'de', 'do', 'da', 'dos', 'das', 'o', 'os', 'as', 'e', 'em', 'um', 'uma']);
        const sigTokens = cleanQ.split(' ').filter((w) => w.length >= 2 && !STOP.has(w.toLowerCase()));
        const tokenExpr = sigTokens.length ? sigTokens.join(' AND ') : cleanQ;
        if (cleanQ) parts.push(`(title:("${cleanQ}")^20 OR title:(${tokenExpr})^6 OR creator:("${cleanQ}")^3 OR description:("${cleanQ}"))`);
      }
      const sortParam = q ? '' : '&sort[]=downloads+desc';
      const res = await fetch(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(parts.join(' AND '))}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=creator&fl[]=description&fl[]=downloads${sortParam}&rows=24&page=${page}&output=json`);
      const data = await res.json();
      const normQ = arNorm(q);
      const stripQ = arStripArt(normQ);
      const results = (data.response?.docs || [])
        .map((d) => ({
          source: 'archive', identifier: d.identifier, title: String(d.title || d.identifier), year: String(d.year || '').slice(0, 4),
          creator: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || ''),
          overview: (Array.isArray(d.description) ? d.description.join(' ') : String(d.description || '')).replace(/<[^>]+>/g, ' ').slice(0, 500),
          poster: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
          pageUrl: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
          downloads: Number(d.downloads || 0),
        }))
        .filter((it) => !isAdultText(`${it.title} ${it.overview}`));
      if (stripQ) {
        results.sort((a, b) => {
          const rankOf = (it) => {
            const nt = arNorm(it.title);
            const st = arStripArt(nt);
            let sc = Math.min(8, Math.log10((it.downloads || 0) + 1) * 1.8);
            if (st === stripQ || nt === normQ) sc += 50;
            else if (nt.includes(stripQ)) sc += 30;
            if (ARCHIVE_JUNK_RE.test(it.title)) sc -= 25;
            return sc;
          };
          return rankOf(b) - rankOf(a);
        });
      }
      return {
        results,
        page,
        totalResults: Number(data.response?.numFound || 0),
      };
    }

    if (pathname === '/api/archive/item' && method === 'GET') {
      let id = String(u.searchParams.get('id') || '').trim();
      const m = id.match(/archive\.org\/(?:details|embed|download)\/([^/?#]+)/i);
      if (m) id = decodeURIComponent(m[1]);
      const meta = await (await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`)).json();
      const { videos, subtitles, totalDurationSec } = arExtractFiles(id, meta.files);
      return {
        identifier: id,
        title: Array.isArray(meta.metadata?.title) ? meta.metadata.title[0] : meta.metadata?.title || id,
        year: String(meta.metadata?.year || '').slice(0, 4),
        overview: String(meta.metadata?.description || '').replace(/<[^>]+>/g, ' '),
        poster: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        embedUrl: `https://archive.org/embed/${encodeURIComponent(id)}`,
        totalDurationSec: Math.round(totalDurationSec),
        videos,
        subtitles,
      };
    }

    if (pathname === '/api/downloads') return [];
    return null;
  }

  async function fetchSubtitleVtt(subUrl) {
    const res = await fetch(subUrl);
    if (!res.ok) throw new Error('Falha ao baixar legenda.');
    let txt = (await res.text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (!/^WEBVTT/i.test(txt.trimStart())) {
      txt = 'WEBVTT\n\n' + txt.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2 --> $3.$4');
    }
    return txt;
  }

  window.plasmaCloud = {
    enabled: true,
    supabaseUrl: SUPABASE_URL,
    handleApi: handleCloudApi,
    fetchSubtitleVtt,
  };
})();
