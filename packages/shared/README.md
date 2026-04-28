# @omi-aju/shared

Schemas Zod, types, constantes e a **camada de abstração de mapas + geocoding**
compartilhada por `apps/web`, `apps/scraper` e `apps/ml`.

## Map Providers

A camada vive em `src/providers/map/` e foi desenhada para que trocar de
provider (MapTiler → tiles self-hosted; Nominatim público → Nominatim
self-hosted) NÃO exija refactor de telas.

### Soberania (regra do projeto)

- Zero Google Maps, zero Mapbox. Banidos como provider, fallback ou utilitário.
- Geocoding é sempre **server-side**: chave do MapTiler de servidor
  (`MAPTILER_SERVER_KEY`) jamais vai ao browser.
- Tiles podem ser **client-side** com chave pública
  (`NEXT_PUBLIC_MAPTILER_API_KEY`) restringida por allowed origins.
- Em produção (F1+), o endpoint `/api/geocode` passará a chamar o cadastro
  municipal autoritativo. A interface já está no formato que produção exige.

### Interface

```ts
import type { MapProvider, GeocodeResult, GeocodeError } from '@omi-aju/shared/providers';

interface MapProvider {
  readonly name: string;
  getStyleUrl(): string;        // mandatório (MapLibre style.json)
  getTileUrl?(): string;        // opcional (raster XYZ fallback)
  geocode(query, opts?): Promise<Result<GeocodeResult[], GeocodeError>>;
  reverseGeocode(coords, opts?): Promise<Result<GeocodeResult, GeocodeError>>;
}
```

Tudo retorna `Result<T, E>` (definido em `src/utils/result.ts`). Adapters NÃO
lançam exceções para falhas esperadas (rede, parse, 404, rate-limit) — devolvem
`Err` com `kind` discriminado.

### Cascata default

`createDefaultGeocoder({ maptilerServerKey, maptilerPublicKey, nominatimBaseUrl })`
monta o cascade do MVP:

| Tipo de query    | Ordem dos providers                                  |
|------------------|------------------------------------------------------|
| CEP (`/^\d{5}-?\d{3}$/`) | ViaCEP → BrasilAPI → Nominatim → MapTiler       |
| Texto            | MapTiler → Nominatim                                 |
| Reverse          | MapTiler → Nominatim                                 |
| Tiles            | MapTiler                                             |

A cascata pula providers que retornam `Err` ou `confidence < minConfidence`
(default 0.3) e propaga o último erro se todos falharem. Logger opcional
emite uma `CascadeAttempt` por tentativa para debug.

### Trocando de provider em produção

1. **Tiles self-hosted**: implemente `MapProvider` apontando o `getStyleUrl()`
   para o style.json do tileserver self-hosted; passe esse provider como
   `tileProvider` em `CascadeGeocoderOptions` (ou crie um novo cascade).
2. **Nominatim self-hosted**: setar `NOMINATIM_BASE_URL` na env. O construtor
   detecta base URL custom e desliga a throttle pública (1 req/s); ative
   manualmente com `enforceThrottle: true` se quiser preservar limite local.
3. **Cadastro municipal autoritativo**: implemente um `MapProvider` que
   consulta a base interna; insira-o no topo de `cepProviders`/`textProviders`
   e mantenha os públicos como fallback degradado.

Nenhuma dessas trocas exige modificar `apps/web/src/components/map/MapView.tsx`
ou `apps/web/src/app/api/geocode/route.ts`.

### Testes

```bash
pnpm --filter @omi-aju/shared test
```

Os testes (`src/providers/map/__tests__/`) cobrem:
- Cascade: pular provider em `Err`, ordem CEP-first, propagar último erro,
  respeitar `minConfidence`, log por tentativa.
- ViaCEP: happy path, `{erro:true}`, CEP malformado (sem fetch), erro de rede.
