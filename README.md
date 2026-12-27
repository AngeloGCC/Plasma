# Plasma — Streaming Desktop (Electron + Adblock)

Aplicativo desktop em **Electron** para explorar e assistir filmes, séries e animes online com **motor de busca integrado** e **Adblock nativo anti-redirecionamento** (`@ghostery/adblocker-electron` com listas uBlock / EasyList).

## Como iniciar

```bash
cd /home/angelo/Plasma
./abrir-plasma.sh
```

Ou via npm:

```bash
cd /home/angelo/Plasma
npm start
```

## Recursos

- **Catálogo Online na tela inicial**: destaques em alta, filmes, séries, animes populares, animes no ar, busca instantânea via TMDB, **Minha Lista** e **Continuar / Recentes** salvos por perfil em SQLite (`data/plasma.db`).
- **Player com Motor de Busca & Adblock Embutido**: roda em `<webview>` Chromium isolado (`persist:plasma-player`) com:
  - **uBlock / EasyList (`@ghostery/adblocker-electron`)** bloqueando anúncios e rastreadores na camada de rede.
  - **Trava Anti-Redirect**: bloqueia popups (`window.open` / novas abas), cliques invisíveis (click-jacking) e redirecionamentos de página durante a reprodução.
  - **Buscador Integrado**: pesquise direto pelo DuckDuckGo, Google ou Brave Search ou cole qualquer URL dentro do próprio player sem sair do aplicativo.
  - **Janela Dedicada**: opção para abrir o vídeo/navegador em janela separada com a mesma proteção Adblock.
- **Múltiplos Perfis e 6 Temas de Destaque** (*Plasma*, *Void*, *Cyan*, *Sakura*, *Crimson*, *Amber*).

## Configuração

1. Abra **⚙ Configurações** no topo do aplicativo.
2. Cole sua chave gratuita da API do **TMDB** para carregar capas, sinopses e busca de títulos.
