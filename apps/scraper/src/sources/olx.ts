import { type Page } from 'playwright';

import {
  AnuncioBruto,
  type AnuncioParaInsert,
  type FonteAnuncio,
  mapearTipologia,
  validarAnuncio,
} from '@omi-aju/shared';

import { makeFingerprint } from '../lib/fingerprint.js';
import { geocode } from '../lib/geocode.js';
import { captureAndUpload } from '../lib/screenshot.js';

const FONTE: FonteAnuncio = 'OLX';

/**
 * URL de busca OLX para Atalaia (Aracaju-SE).
 * TODO(felipe): ajustar query string conforme inspeção da OLX ao vivo.
 * Padrão atual aponta para imóveis em Aracaju-SE; o filtro de bairro é
 * aplicado depois (via texto do anúncio + bbox).
 */
export const OLX_SEARCH_URLS = {
  vendaApartamento: 'https://www.olx.com.br/imoveis/venda/apartamentos/estado-se/aracaju',
  vendaCasa: 'https://www.olx.com.br/imoveis/venda/casas/estado-se/aracaju',
  aluguelApartamento: 'https://www.olx.com.br/imoveis/aluguel/apartamentos/estado-se/aracaju',
  aluguelCasa: 'https://www.olx.com.br/imoveis/aluguel/casas/estado-se/aracaju',
} as const;

export type OlxSearchKey = keyof typeof OLX_SEARCH_URLS;

/**
 * Extrai os links dos anúncios da página de listagem.
 *
 * TODO(felipe): inspecionar OLX ao vivo e ajustar selector.
 * Selector atual é provisório baseado em padrão histórico (data-ds-component).
 */
export async function extractListingLinks(page: Page): Promise<string[]> {
  await page.waitForLoadState('domcontentloaded');
  const links = await page.evaluate(() => {
    const anchors = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('a[data-ds-component="DS-NewAdCard-Link"]'),
    );
    return anchors.map((a) => a.href).filter(Boolean);
  });
  return Array.from(new Set(links));
}

/**
 * Parser do detalhe de um anúncio OLX. Recebe a página já navegada na URL do
 * anúncio. Faz scrape dos campos estruturados, tira screenshot full-page e
 * sobe para o bucket `evidencias` do Supabase Storage.
 *
 * TODO(felipe): selectors são placeholders — validar e ajustar com DOM real.
 * Não usar selectors frágeis (CSS gerado); preferir data-attributes ou texto.
 */
export async function parseAnuncioOLX(
  page: Page,
  url: string,
  tipoNegocio: 'venda' | 'aluguel',
  tipoImovelHint: string,
): Promise<AnuncioParaInsert | null> {
  await page.waitForLoadState('domcontentloaded');

  // Extração — selectors provisórios. Ajustar olhando o DOM real.
  const data = await page.evaluate(() => {
    const text = (sel: string): string | null => {
      const el = document.querySelector(sel);
      return el?.textContent?.trim() ?? null;
    };

    const title = text('h1') ?? null;
    const price = text('[data-ds-component="DS-Price"]') ?? null;
    const description = text('[data-section="description"]') ?? text('section[class*="description"]') ?? null;

    // Atributos em listas chave-valor variam — pegar via labels
    const detailRows = Array.from(
      document.querySelectorAll('[class*="detail"] li, [data-section="details"] li'),
    );
    const details: Record<string, string> = {};
    detailRows.forEach((li) => {
      const txt = (li.textContent ?? '').trim();
      const match = txt.match(/^([^:]+):\s*(.+)$/);
      if (match) details[match[1]!.trim().toLowerCase()] = match[2]!.trim();
    });

    const photos = Array.from(document.querySelectorAll('img[src*="olx"]'))
      .map((img) => (img as HTMLImageElement).src)
      .filter((s) => s.includes('imgbr.olx.com.br') || s.includes('olxstatic'))
      .slice(0, 20);

    return { title, price, description, details, photos };
  });

  if (!data.price || !data.title) {
    console.warn(`[olx] dados incompletos em ${url}`);
    return null;
  }

  const valor = parseValor(data.price);
  if (!valor || valor <= 0) return null;

  const area = parseNumber(data.details['área útil'] ?? data.details['área']);
  const areaTerreno = parseNumber(data.details['área do terreno'] ?? data.details['terreno']);
  const frente = parseNumber(data.details['frente']);
  const dorm = parseInt2(data.details['quartos']);
  const ban = parseInt2(data.details['banheiros']);
  const vagas = parseInt2(data.details['vagas'] ?? data.details['vagas de garagem']);
  const andar = parseInt2(data.details['andar']);
  const condominio = parseValor(data.details['condomínio'] ?? '');
  const iptu = parseValor(data.details['iptu'] ?? '');

  // Detecção heurística de elevador na descrição (LLM refina depois)
  const desc = (data.description ?? '').toLowerCase();
  const temElevador = /\belevador(es)?\b/.test(desc)
    ? !/sem elevador|nenhum elevador/.test(desc)
    : null;

  // Detecção heurística de condomínio (LLM refina)
  const emCondominio = /condom[ií]nio fechado|em condom[ií]nio/.test(desc) ? 1 : null;

  // ID externo: extrair do URL
  const fonteIdExterno = extractOlxId(url);
  if (!fonteIdExterno) return null;

  // Tipologia canônica via mapeamento + hint do path da listagem
  const tipologia = mapearTipologia(tipoImovelHint);

  // Geocoding (rate-limit é controlado pelo runner, não aqui)
  const enderecoBruto = data.details['endereço'] ?? data.title ?? null;
  const geo = enderecoBruto ? await geocode(enderecoBruto) : null;

  // Screenshot forense — antes de o anúncio sair do ar
  const shot = await captureAndUpload(page, FONTE, fonteIdExterno);

  const bruto: AnuncioBruto = {
    fonte: FONTE,
    fonteIdExterno,
    url,
    tipoNegocio,
    tipologia,
    tipoImovelRaw: tipoImovelHint,
    valor,
    valorCondominio: condominio ?? undefined,
    iptuAnual: iptu ? iptu * 12 : undefined,
    areaConstruidaM2: area ?? undefined,
    areaTerrenoM2: areaTerreno ?? undefined,
    frenteImovelM: frente ?? undefined,
    qtdDormitorios: dorm ?? undefined,
    qtdBanheiros: ban ?? undefined,
    qtdVagas: vagas ?? undefined,
    andar: andar ?? undefined,
    temElevador,
    emCondominio: emCondominio as 0 | 1 | null,
    enderecoBruto: enderecoBruto ?? undefined,
    coordenadas: geo?.coords,
    confiancaGeocoding: geo?.confianca,
    descricaoTexto: data.description ?? undefined,
    fotosUrls: data.photos,
    qtdFotos: data.photos.length,
    screenshotPath: shot?.path,
    coletaTs: new Date(),
  };

  const parsed = AnuncioBruto.safeParse(bruto);
  if (!parsed.success) {
    console.warn(`[olx] schema inválido em ${url}:`, parsed.error.flatten().fieldErrors);
    return null;
  }

  // Aplica regras semânticas — anúncios com gaps caem em status 'pendente'
  const validacao = validarAnuncio(parsed.data);
  if (validacao.status === 'pendente') {
    console.info(
      `[olx] ${fonteIdExterno} pendente — faltando: ${validacao.faltando.join(', ')}`,
    );
  }

  const fingerprint = makeFingerprint(parsed.data);

  return {
    ...parsed.data,
    fingerprint,
    valorM2: area && area > 0 ? valor / area : undefined,
  };
}

// ---------- helpers de parsing ----------------------------------------------

function parseValor(raw: string | null | undefined): number | null {
  if (!raw) return null;
  // "R$ 1.250.000" -> 1250000; "R$ 3.500/mês" -> 3500
  const m = raw.replace(/\./g, '').replace(',', '.').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function parseNumber(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.replace('.', '').replace(',', '.').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function parseInt2(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.match(/\d+/);
  return m ? Number(m[0]) : null;
}

function extractOlxId(url: string): string | null {
  // OLX URLs típicas terminam em "-<id>"
  const m = url.match(/-(\d{6,})(?:[/?#]|$)/);
  return m ? m[1]! : null;
}
