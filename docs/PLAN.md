# Hindsight: plan técnico

Backtesting profesional de criptomonedas con Pine Script v6, histórico real desde el
listado de cada mercado, sin límites artificiales y preparado para agentes de IA.
Dominio: **hindsight.aminox.dev**.

## 1. Investigación y pruebas realizadas (2026-11-24)

Todas las decisiones salen de pruebas ejecutadas en este servidor (Madrid, AS31898 Oracle).

### Fuentes de datos

| Fuente | Resultado de la prueba | Uso |
|---|---|---|
| Binance spot `api.binance.com` / `data-api.binance.vision` | 200, sin clave. BTCUSDT 1m desde 2017-08-17. 1.376 pares activos (526 en USDT) | **Principal**. Todos los intervalos nativos de 1m a 1M |
| Binance `data.binance.vision` (ZIP mensuales) | 200; BTCUSDT 1m 2017-08 = 595 KB | Relleno masivo de intervalos finos (1m–1h). Desde 2025 las marcas de tiempo vienen en µs: normalizar |
| Binance USDⓈ-M `fapi.binance.com` | 200; BTCUSDT perpetuo desde 2019-09-08 | Perpetuos (`BTCUSDT.P`) |
| Bitstamp `/api/v2/ohlc` | 200; BTC/USD diario desde 2011-09-13 y 1m desde 2011; 252 pares | **Histórico más antiguo de BTC** (y otros pares USD/EUR) |
| Coinbase Exchange `/products/*/candles` | 200; BTC-USD desde 2015-07-20; 847 productos; 300 velas por petición | Pares USD de Coinbase |
| CoinGecko `/search`, `/coins/markets` | 200 sin clave (nombre, logo, capitalización, ranking) | Enriquecer el buscador. Su histórico (`market_chart`) devuelve 401: no sirve |
| CryptoCompare | 401: ahora requiere clave | Descartado |
| Kraken REST | Solo 720 velas recientes | Descartado para histórico |
| Bybit / OKX | 200, pero con histórico corto o paginación lenta | No necesarios con las fuentes anteriores |

Conclusión: cada mercado se ofrece con su propia identidad y su histórico real, como en
TradingView (`BINANCE:BTCUSDT`, `BITSTAMP:BTCUSD`, `COINBASE:BTC-USD`, `BINANCE:BTCUSDT.P`).
No se mezclan series de distintos exchanges ni se inventan datos.

### Motor Pine Script

| Opción | Prueba | Decisión |
|---|---|---|
| **PineTS 0.13.1** (LuxAlgo, AGPL-3.0, activo) | Transpila Pine v6 nativo: UDT, métodos, `map`, `array`, `request.security`, `strategy.entry/exit/close`, stops, límites, trailing, pirámide, comisión, slippage y margin call. Frente a una implementación de referencia, mismos precios de entrada y salida; diferencia de 2,5 USD sobre 10.000 por el dimensionado con comisión (que PineTS hace como TradingView). Errores con línea y columna | **Elegido** |
| Rendimiento | 1.000 velas con estrategia simple: 130 ms. 60.000 velas 1h con script pesado (UDT, mapas, MTF, brackets y trailing): 10–16 s en este servidor cargado (swap llena) | En la UI se ejecuta en un Web Worker del navegador; en el servidor, en una cola con concurrencia limitada |
| PyneCore / pynescript | La compilación de PyneCore depende de su API en la nube | Descartado |
| Motor propio | Meses de trabajo para igualar la cobertura | Descartado |

### Gráfico

| Opción | Prueba | Decisión |
|---|---|---|
| **Vela 0.10.18** (LuxAlgo, Apache-2.0) + `@luxalgo/vela-pinets` 0.3.5 (AGPL) | Prototipo en navegador: estrategia v6 en Worker, bandas, `fill`, `label`, `table` y marcadores de trades. 29 trades y resumen de estrategia en 2,4 s, descarga incluida. Núcleo headless con WebGL2, temas completos, paneles, dibujo, replay, marcas temporales, backfill profundo por bloques. `run.trades()` devuelve entrada, salida, cantidad, PnL, comisión y MAE/MFE | **Elegido** para el gráfico principal |
| lightweight-charts 5.3 (Apache-2.0) | No dibuja objetos Pine (labels, boxes, tablas): habría que implementarlos | Solo para la curva de capital del informe |
| Canvas propio de Kronos | Sin paneles ni dibujos Pine | Se reutilizan su paleta, tipografía y patrón de fuentes de datos |

Riesgo de Vela: es joven y cambia rápido. Mitigación: versiones exactas fijadas, todo
el acoplamiento aislado en `web/src/lib/chart/`.

### Licencia

PineTS y vela-pinets son AGPL-3.0: el conjunto se publica como **AGPL-3.0**. La propia
web enlaza su código fuente en el repositorio público https://github.com/amintikk/hindsight
(pie de la landing y «Acerca de»), lo que cumple la cláusula de red. Ese repositorio debe
reflejar siempre la versión desplegada: haz push antes o junto a cada despliegue. Atribuciones de TradingView
(marcas Pine Script®), LuxAlgo y Vela visibles en «Acerca de».

## 2. Arquitectura

```
navegador ── Svelte 5 + Vela + PineWorkerEngine (Web Worker)
   │  REST /api/v1 · WebSocket de Binance directo para tiempo real
   ▼
hindsight (Node 24, Fastify, un contenedor)
   ├─ /api/v1/*   REST + OpenAPI      ─┐
   ├─ /mcp        MCP Streamable HTTP  ├─ mismo núcleo de servicios
   ├─ /llms.txt   guía para agentes   ─┘
   ├─ data/       SQLite (node:sqlite) caché de velas + universo de símbolos
   ├─ engine/     PineTS + informe + optimizador (worker_threads, cola)
   └─ estáticos   web compilada
fuentes: Binance (REST + ZIP), Binance Futures, Bitstamp, Coinbase, CoinGecko
```

Un solo repositorio, un solo paquete. El servidor ejecuta TypeScript directamente con
el *type stripping* de Node 24 (sin paso de compilación). El código compartido
(informe, tipos, temporalidades) vive en `shared/` y lo usan servidor y web.

### Datos (servidor)

- **Universo** refrescado cada 24 h: Binance spot activos, perpetuos USDⓈ-M, Bitstamp y
  Coinbase; enriquecido con CoinGecko (top 1.000: nombre, logo, ranking) por activo base.
- **Búsqueda** `GET /api/v1/symbols?q=`: coincidencia exacta de ticker/base, nombre,
  prefijo; ordenada por ranking de capitalización y preferencia de quote (USDT > USD > USDC > …).
- **Velas** `GET /api/v1/candles?symbol=&tf=&from=&to=&limit=`:
  - Tabla `candles(sym, tf, t, o, h, l, c, v)` WITHOUT ROWID; `coverage(sym, tf, lo, hi, genesis)`.
  - Cobertura contigua por (símbolo, intervalo nativo): se amplía hacia atrás hasta el
    génesis (primera vela real de la fuente) y hacia delante hasta el presente.
  - Huecos grandes en 1m–1h de Binance: ZIP mensuales; el resto, REST paginado.
  - Intervalos no nativos (45m, 4h en Coinbase, semanas/meses en Bitstamp…) se agregan
    en el servidor desde el nativo inferior, con semanas ISO (lunes) y meses naturales.
  - Bloqueo por clave para no duplicar descargas; *token bucket* por fuente.
  - Límite de disco configurable (por defecto 5 GB): se expulsan primero las series
    finas (≤5m) menos usadas. Disco actual: 21 GB libres.
- La caché es **regenerable**: no requiere copia de seguridad.

### Motor (servidor, para agentes y API)

- `IProvider` propio de PineTS sobre la caché (también sirve `request.security`).
- Cola con `worker_threads` (2 hilos), tiempo máximo por ejecución, límite de velas y
  límite por IP. Los resultados idénticos se memorizan (hash de script + parámetros).
- **Informe** idéntico en servidor y web (`shared/report.ts`): beneficio neto y %, bruto,
  pérdida bruta, factor de beneficio, % ganadores, media por trade, mejor/peor trade,
  drawdown máximo (valor y %), runup, Sharpe, Sortino, CAGR, comprar y mantener,
  exposición, comisiones, duración media, curva de capital, drawdown, retornos mensuales,
  y la lista de trades con MAE/MFE.
- **Optimizador**: rejilla o aleatorio sobre los `input.*` del script, ordenado por la
  métrica elegida, con límite de combinaciones. Opcional: *walk-forward* (entrenamiento/prueba).

### Funciones «premium» sin límites

Histórico completo desde el listado, indicadores ilimitados por gráfico, temporalidades
personalizadas (45m, 2D…), replay de barras, optimizador de parámetros, exportación CSV
de trades e informe, ejecución sobre rangos de fechas, comparación con comprar y mantener,
biblioteca de ejemplos y scripts guardados localmente.

### Interfaz

- **Svelte 5 + Vite**; tipografía Inter Variable (como Kronos); iconos **Lucide** (SVG,
  ISC), sin caracteres ASCII decorativos.
- Diseño de inspiración Apple: superficies translúcidas con *backdrop blur*, radios
  amplios, jerarquía tipográfica sobria, animaciones de muelle (Svelte `spring`/transitions)
  y respeto de `prefers-reduced-motion`. Modo claro y oscuro.
- Barra superior: marca, píldora de símbolo con logo (abre buscador estilo Spotlight con
  ⌘K), control segmentado de temporalidad, tipo de gráfico, replay y tema.
- Gráfico Vela a pantalla completa con tema propio.
- Panel lateral: editor **CodeMirror 6** con resaltado de Pine, autocompletado de
  `ta.`/`strategy.`/`input.`… y errores en línea; biblioteca de ejemplos; entradas y
  propiedades de la estrategia.
- Hoja inferior «Strategy Tester»: resumen con KPI, curva de capital y drawdown,
  rendimiento, lista de trades, retornos mensuales y optimizador.

### Agentes de IA

- **MCP** remoto (Streamable HTTP, sin estado) en `https://hindsight.aminox.dev/mcp`, con
  el SDK oficial. Herramientas: `search_symbols`, `get_symbol_info`, `get_candles`,
  `run_backtest`, `run_indicator`, `optimize_strategy`, `validate_pine`, `list_examples`.
  Recursos: guía Pine soportada y ejemplos.
- **REST + OpenAPI** (`/api/v1/openapi.json`) para clientes sin MCP; **`/llms.txt`** con
  instrucciones; página «Agentes» en la web con la configuración para Claude Code, Codex
  y otros clientes.
- Acceso público de solo lectura con límites por IP; sin cuentas ni datos personales.

### Despliegue

- `~/docker/hindsight/` (compose, `.env.example`, `data/`, README); imagen Node 24
  alpine multi-etapa, `mem_limit` 1 GB, logs rotados, red `npm_default`, sin puertos publicados.
- DNS en Cloudflare (proxied) → NPM `hindsight.aminox.dev` → Let's Encrypt.
- Search Console (propiedad propia), sitemap y robots. Sin analítica ni cookies.
- Inventario y CHANGELOG del servidor actualizados.

## 3. Fases

1. Núcleo de datos: universo, búsqueda, caché de velas, agregación, tests contra la fuente.
2. Motor: proveedor PineTS, informe compartido, cola, optimizador, tests de exactitud.
3. API REST, OpenAPI, MCP y `llms.txt`.
4. Web: marca, layout, gráfico, buscador, editor, tester, optimizador y replay.
5. Contenedor, DNS, NPM, verificación en navegador y documentación.

## 4. Ampliación: cuentas demo e indicadores (2026-11-24)

- Cuentas demo en `server/accounts/` (base `accounts.db` separada de la caché). Workspaces anónimos
  con clave secreta. Manual: libro en USD con posición neta por símbolo, órdenes market/limit/stop,
  TP/SL OCO, maker/taker, deslizamiento, apalancamiento, liquidación y funding real (Binance
  `fundingRate`). Precios vivos de los tickers de cada exchange (probados sin clave).
- Estrategia: forward test a cada vela cerrada reutilizando el motor del backtest (sin divergencias
  de semántica); limitación: el dimensionado por % de capital ve el resultado del calentamiento.
- Copia diaria verificada dentro del proceso + descriptor `.backup.json` (sin timers nuevos).
- Indicadores: catálogo nativo de Vela (75+) y herramientas de dibujo (Fibonacci, Gann, patrones);
  dibujos guardados por símbolo en el navegador; indicadores Pine adicionales.

## 5. Pendiente para versiones posteriores

Acciones e índices (requieren otra fuente fiable gratuita), Monte Carlo, alertas,
cuentas de usuario y scripts sincronizados en servidor, *bar magnifier* (relleno intrabarra
con temporalidad inferior; PineTS aún no lo expone).
