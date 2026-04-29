import { PlaywrightCrawler, RequestQueue } from 'crawlee';

import { ATALAIA_BBOX, SCRAPER_RATE_LIMIT_MS, type AnuncioParaInsert } from '@omi-aju/shared';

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
 * - Filtro de bairro em camadas (defesa em profundidade — ver `isInAtalaia`):
 *   1) URL de busca já restrita a `/atalaia` no portal;
 *   2) bairro extraído do DOM precisa bater "Atalaia" (sinal mais forte);
 *   3) caso o DOM não traga bairro, aceita coords no bbox OU menção
 *      explícita a "Atalaia" no endereço/título.
 *   Anúncios com bairro DOM != Atalaia são descartados mesmo que outros
 *   sinais batam — bairro do DOM é tratado como verdade.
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
  let outsideAtalaia = 0;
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

        if (!isInAtalaia(anuncio)) {
          log.info(
            `[olx] descartado (fora da Atalaia): bairro="${anuncio.bairro ?? ''}" url=${request.url}`,
          );
          outsideAtalaia++;
          return;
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
  console.log(`  detail pages:    ${detailPagesScraped}`);
  console.log(`  inseridos:       ${inserted}`);
  console.log(`  fora Atalaia:    ${outsideAtalaia}`);
  console.log(`  pulados (outro): ${skipped}`);
  console.log(`  PII removida:    ${piiRedacted}`);
}

/**
 * Filtro de pertinência ao bairro Atalaia em três camadas.
 *
 * Estratégia:
 * - Se o bairro extraído do DOM está preenchido, ele é a verdade. Bate "atalaia"
 *   → aceita; qualquer outro valor → descarta (mesmo com bbox/texto sugerindo
 *   Atalaia: anúncios da Praia da Atalaia podem mencionar o nome mas estarem
 *   em bairros vizinhos como Coroa do Meio).
 * - Se o bairro do DOM está vazio (anúncios mais antigos ou layout alternativo),
 *   aceita quando coords caem no bbox OU quando o endereço/título menciona
 *   "Atalaia" explicitamente.
 */
function isInAtalaia(anuncio: AnuncioParaInsert): boolean {
  const bairroNormalizado = normalizeBairro(anuncio.bairro);
  if (bairroNormalizado) {
    return bairroNormalizado === 'atalaia';
  }

  const inBbox =
    anuncio.coordenadas !== undefined &&
    anuncio.coordenadas.lat >= ATALAIA_BBOX.swLat &&
    anuncio.coordenadas.lat <= ATALAIA_BBOX.neLat &&
    anuncio.coordenadas.lng >= ATALAIA_BBOX.swLng &&
    anuncio.coordenadas.lng <= ATALAIA_BBOX.neLng;

  const textHints = `${anuncio.enderecoBruto ?? ''} ${anuncio.descricaoTexto ?? ''}`;
  const textMencionaAtalaia = /\batalaia\b/i.test(textHints);

  return inBbox || textMencionaAtalaia;
}

function normalizeBairro(value: string | null | undefined): string | null {
  if (!value) return null;
  const norm = value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
  return norm.length > 0 ? norm : null;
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
