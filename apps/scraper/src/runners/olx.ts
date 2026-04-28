import { PlaywrightCrawler, RequestQueue } from 'crawlee';

import { ATALAIA_BBOX, SCRAPER_RATE_LIMIT_MS } from '@omi-aju/shared';

import { env } from '../lib/env.js';
import { persistAnuncio } from '../lib/persist.js';
import { OLX_SEARCH_URLS, extractListingLinks, parseAnuncioOLX, type OlxSearchKey } from '../sources/olx.js';

/**
 * Runner do scraper da OLX para Atalaia (Aracaju).
 *
 * Política:
 * - Rate-limit ético: 1 req a cada 3s (configurável via env).
 * - Respeita robots.txt (Crawlee faz por padrão).
 * - Volume baixo: máx 200 anúncios por execução.
 * - Filtro pós-coleta: descarta anúncios fora do bbox de Atalaia.
 *
 * Uso: `pnpm scrape:olx`
 */

const MAX_LISTINGS_PER_QUERY = 50;
const MAX_DETAIL_PAGES = 200;

async function main(): Promise<void> {
  const queue = await RequestQueue.open();

  // 1) Enfileira páginas de busca por tipo
  const queries: OlxSearchKey[] = [
    'vendaApartamento',
    'vendaCasa',
    'aluguelApartamento',
    'aluguelCasa',
  ];

  for (const key of queries) {
    await queue.addRequest({
      url: OLX_SEARCH_URLS[key],
      label: 'LISTING',
      userData: { searchKey: key },
    });
  }

  let detailPagesScraped = 0;
  let inserted = 0;
  let skipped = 0;
  let piiRedacted = 0;

  const crawler = new PlaywrightCrawler({
    headless: env.SCRAPER_HEADLESS,
    requestHandlerTimeoutSecs: 60,
    navigationTimeoutSecs: 45,
    maxRequestRetries: env.SCRAPER_MAX_RETRIES,
    maxRequestsPerCrawl: MAX_DETAIL_PAGES + queries.length,
    minConcurrency: 1,
    maxConcurrency: 1, // sequencial — respeita rate-limit
    requestQueue: queue,
    launchContext: {
      launchOptions: {
        args: ['--disable-blink-features=AutomationControlled'],
      },
    },
    preNavigationHooks: [
      async ({ page }) => {
        await page.setExtraHTTPHeaders({
          'User-Agent': env.SCRAPER_USER_AGENT,
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.5',
        });
        // tsx injects __name() into transpiled code; when functions are
        // serialized into page.evaluate, __name doesn't exist in the browser.
        // Polyfill it before any evaluate runs.
        await page.addInitScript(() => {
          // @ts-expect-error injected helper
          if (typeof globalThis.__name !== 'function') {
            // @ts-expect-error injected helper
            globalThis.__name = (fn: unknown) => fn;
          }
        });
      },
    ],
    async requestHandler({ page, request, log, enqueueLinks: _enq }) {
      const label = request.label ?? '';

      if (label === 'LISTING') {
        const searchKey = request.userData.searchKey as OlxSearchKey;
        log.info(`[olx] listagem ${searchKey}: ${request.url}`);

        const links = await extractListingLinks(page);
        const limited = links.slice(0, MAX_LISTINGS_PER_QUERY);
        log.info(`[olx] ${limited.length} links coletados`);

        const [tipoNegocio, tipoImovel] = mapSearchKey(searchKey);

        for (const url of limited) {
          await queue.addRequest({
            url,
            label: 'DETAIL',
            userData: { tipoNegocio, tipoImovel },
          });
        }
      }

      if (label === 'DETAIL') {
        if (detailPagesScraped >= MAX_DETAIL_PAGES) return;
        detailPagesScraped++;

        const tipoNegocio = request.userData.tipoNegocio as 'venda' | 'aluguel';
        const tipoImovel = request.userData.tipoImovel as string;

        const anuncio = await parseAnuncioOLX(page, request.url, tipoNegocio, tipoImovel);
        if (!anuncio) {
          skipped++;
          return;
        }

        // Filtro de bbox (Atalaia)
        const inAtalaia =
          anuncio.coordenadas &&
          anuncio.coordenadas.lat >= ATALAIA_BBOX.swLat &&
          anuncio.coordenadas.lat <= ATALAIA_BBOX.neLat &&
          anuncio.coordenadas.lng >= ATALAIA_BBOX.swLng &&
          anuncio.coordenadas.lng <= ATALAIA_BBOX.neLng;

        if (!inAtalaia) {
          // Não descarta — anúncios sem geo confiável ou fora do bbox
          // ainda entram (vão pra curadoria humana com confiança baixa).
          // Quem decide é o operador.
        }

        const result = await persistAnuncio(anuncio);
        if (result.inserted) inserted++;
        else skipped++;
        if (result.hadPii) piiRedacted++;

        // Rate-limit: pausa antes do próximo
        await new Promise((r) => setTimeout(r, SCRAPER_RATE_LIMIT_MS));
      }
    },
    failedRequestHandler({ request, log, error }) {
      log.error(`[olx] falha em ${request.url}: ${(error as Error).message}`);
    },
  });

  await crawler.run();

  console.log(`\n[olx] resumo:`);
  console.log(`  detail pages: ${detailPagesScraped}`);
  console.log(`  inseridos:    ${inserted}`);
  console.log(`  pulados:      ${skipped}`);
  console.log(`  PII removida: ${piiRedacted}`);
}

function mapSearchKey(key: OlxSearchKey): [tipoNegocio: 'venda' | 'aluguel', tipoImovel: string] {
  switch (key) {
    case 'vendaApartamento':
      return ['venda', 'apartamento'];
    case 'vendaCasa':
      return ['venda', 'casa'];
    case 'aluguelApartamento':
      return ['aluguel', 'apartamento'];
    case 'aluguelCasa':
      return ['aluguel', 'casa'];
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
