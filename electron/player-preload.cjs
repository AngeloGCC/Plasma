'use strict';

// Proteção leve e segura injetada no webview do player:
// Bloqueia popups (window.open / target="_blank") e redirecionamentos de anúncios
// SEM interferir em nenhum controle ou camada de clique do player de vídeo!
const AD_HOST_RE = /(popads|popcash|propeller|monetag|adsterra|hilltopads|adskeeper|bidgear|ad-maven|exoclick|exosrv|juicyads|trafficjunky|doubleclick|googlesyndication|googletagservices|onclickalgo|onclickperformance|onclckpprtnty|onclickmega|clickfuse|histats|taboola|outbrain|mgid|revcontent|criteo|bet365|1xbet|blaze\.com|casino|tigrinho|acscdn|wpadmngr|pushwelcome|notifpush|pussl\d+|realsrv|tsyndicate|magsrv|adtng|adf\.ly|ouo\.io|shorte\.st|linkvertise)/i;

function installSafePlayerGuards() {
  try {
    Object.defineProperty(window, 'open', {
      configurable: true,
      writable: true,
      value: () => null,
    });
  } catch {
    try {
      window.open = () => null;
    } catch {}
  }

  // Bloqueia cliques apenas em links externos/popups de anúncios — nunca toca nos controles de vídeo
  document.addEventListener(
    'click',
    (e) => {
      try {
        const target = e.target;
        const anchor = target && target.closest ? target.closest('a[href]') : null;
        if (anchor) {
          const href = String(anchor.getAttribute('href') || '');
          const tgt = String(anchor.getAttribute('target') || '').toLowerCase();
          if (tgt === '_blank' || AD_HOST_RE.test(href)) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
          }
        }
      } catch {}
    },
    true
  );

  // Garante que todos os iframes aninhados tenham permissão de fullscreen e autoplay
  const enableIframeFullscreen = () => {
    try {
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
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', enableIframeFullscreen, { once: true });
  } else {
    enableIframeFullscreen();
  }
  setTimeout(enableIframeFullscreen, 1200);
}

installSafePlayerGuards();
