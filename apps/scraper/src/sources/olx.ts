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
 * URLs de busca OLX restritas ao bairro Atalaia (Aracaju-SE).
 *
 * O slug `/atalaia` no path é o filtro de bairro do próprio portal — sem ele
 * a busca devolve a cidade inteira (Farolândia, Coroa do Meio, Aruana etc.),
 * que depois passam pelo bbox por ruído de geocoder.
 *
 * Em paralelo o runner aplica filtros redundantes (bairro extraído do DOM,
 * bbox, palavras-chave no endereço) — defesa em profundidade.
 */
export const OLX_SEARCH_URLS = {
  vendaApartamento: 'https://www.olx.com.br/imoveis/venda/apartamentos/estado-se/aracaju/atalaia',
  vendaCasa: 'https://www.olx.com.br/imoveis/venda/casas/estado-se/aracaju/atalaia',
  aluguelApartamento:
    'https://www.olx.com.br/imoveis/aluguel/apartamentos/estado-se/aracaju/atalaia',
  aluguelCasa: 'https://www.olx.com.br/imoveis/aluguel/casas/estado-se/aracaju/atalaia',
} as const;

export type OlxSearchKey = keyof typeof OLX_SEARCH_URLS;

/**
 * Extrai os links dos anúncios da página de listagem.
 *
 * Selectors validados via inspeção DOM (2026-04-28):
 *  - cada card é uma `<section class="olx-adcard">`
 *  - o anchor de detalhe carrega `data-testid="adcard-link"` e devolve URL
 *    no padrão `https://<uf>.olx.com.br/<estado>/imoveis/<slug>-<id>`
 *  - 50 cards por página (sem distinção entre orgânicos e patrocinados)
 */
export async function extractListingLinks(page: Page): Promise<string[]> {
  await page.waitForLoadState('domcontentloaded');
  // Aguarda a hidratação do React — sem isso o selector pode rodar com 0 cards
  await page.waitForSelector('a[data-testid="adcard-link"]', { timeout: 15_000 }).catch(() => {});
  const links = await page.evaluate(() => {
    const anchors = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('a[data-testid="adcard-link"]'),
    );
    return anchors
      .map((a) => a.href)
      .filter((href) => Boolean(href) && /-\d{6,}(?:[/?#]|$)/.test(href));
  });
  return Array.from(new Set(links));
}

/**
 * Parser do detalhe de um anúncio OLX. Recebe a página já navegada na URL do
 * anúncio. Faz scrape dos campos estruturados, tira screenshot full-page e
 * sobe para o bucket `evidencias` do Supabase Storage.
 *
 * Selectors validados via inspeção ao vivo (2026-04-28):
 *  - `#adview` é o container raiz do detalhe (SPA com hidratação tardia)
 *  - `#price-box-container` traz Venda/Condomínio/IPTU em pares label/valor
 *    (`span.text-neutral-110` + `span.text-primary.font-bold` adjacente)
 *  - `#details` contém um `[data-ds-component="DS-Container"]` por atributo,
 *    com label em `span.typo-overline` e valor logo após
 *  - `#location` mostra bairro em `.typo-body-medium` e cidade/UF/CEP em
 *    `.typo-body-small.text-neutral-...`
 *  - `[data-section="description"]` (legado) continua válido
 *  - fotos do anúncio vêm de `img.olx.com.br/images/*.jpg`; carrosséis de
 *    "também podem te interessar" usam `.webp` — bom filtro de exclusão
 */
export async function parseAnuncioOLX(
  page: Page,
  url: string,
  tipoNegocio: 'venda' | 'aluguel',
  tipoImovelHint: string,
): Promise<AnuncioParaInsert | null> {
  await page.waitForLoadState('domcontentloaded');
  // SPA — espera o root do detalhe hidratar antes de ler o DOM
  await page.waitForSelector('#adview #price-box-container', { timeout: 20_000 }).catch(() => {});

  const data = await page.evaluate(() => {
    const adview = document.getElementById('adview');
    if (!adview) {
      return null;
    }

    const cleanText = (el: Element | null): string | null => {
      if (!el) return null;
      const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      return t.length > 0 ? t : null;
    };

    // ---- preço, condomínio, IPTU ----
    // Layout atual (2026-04-28): price-box tem o valor principal num
    // <p class="text-primary typo-title-small font-semibold"> e, abaixo,
    // o textContent concatena "VendaR$ XCondomínioR$ Y/mêsIPTUR$ Z".
    // Extração via regex no textContent — mais resiliente a renaming de classes.
    const priceBox = document.getElementById('price-box-container');
    const priceBoxText = priceBox
      ? (priceBox.textContent ?? '').replace(/\s+/g, ' ').trim()
      : '';
    const matchAfter = (label: RegExp): string | null => {
      const m = priceBoxText.match(
        new RegExp(label.source + '\\s*(R\\$\\s*[\\d.,]+(?:\\/m[eê]s)?)', 'i'),
      );
      return m && m[1] ? m[1].trim() : null;
    };
    // Pega o primeiro <p> de preço (mais confiável que parsear texto solto)
    const mainPriceEl = priceBox?.querySelector<HTMLParagraphElement>(
      'p.text-primary.typo-title-small.font-semibold, p.text-primary[class*="typo-title"]',
    );
    const mainPrice = (mainPriceEl?.textContent ?? '').trim() || null;
    const price =
      mainPrice ?? matchAfter(/\bvenda\b/i) ?? matchAfter(/\baluguel\b/i) ?? null;
    const condominioRaw = matchAfter(/condom[ií]nio/i);
    const iptuRaw = matchAfter(/\biptu\b/i);

    // ---- atributos (área, quartos, banheiros, vagas, andar...) ----
    const details: Record<string, string> = {};
    const detailsRoot = document.getElementById('details');
    if (detailsRoot) {
      const containers = detailsRoot.querySelectorAll(
        '[data-ds-component="DS-Container"]',
      );
      containers.forEach((c) => {
        const labelEl = c.querySelector<HTMLSpanElement>('span.typo-overline');
        const label = (labelEl?.textContent ?? '').trim().toLowerCase();
        if (!label) return;
        // valor = textContent do container menos o texto do label
        const fullText = (c.textContent ?? '').replace(/\s+/g, ' ').trim();
        const value = fullText.replace(labelEl?.textContent?.trim() ?? '', '').trim();
        if (value) details[label] = value;
      });
    }

    // ---- localização ----
    // Layout atual: textContent = "LocalizaçãoFarolândiaAracaju, SE, 49032010Exibir no mapa"
    // Os <span> de bairro e cidade/UF/CEP podem trocar de classe; extração via
    // textContent stripping é mais estável.
    const locationRoot = document.getElementById('location');
    let bairro: string | null = cleanText(
      locationRoot?.querySelector('span.typo-body-medium.font-semibold') ?? null,
    );
    let cidadeUfCep: string | null = cleanText(
      locationRoot?.querySelector('span.typo-body-small.font-semibold') ?? null,
    );
    if (!bairro || !cidadeUfCep) {
      const locText = (locationRoot?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .replace(/^Localização/, '')
        .replace(/Exibir no mapa.*$/, '')
        .trim();
      // Padrão observado: "<Bairro><Cidade>, <UF>, <CEP>"
      // Heurística: o primeiro segmento até a vírgula contém Bairro+Cidade colados.
      const m = locText.match(/^(.+?)([A-ZÁ-Ú][a-zà-ú]+),\s*([A-Z]{2})(?:,\s*(\d{5}-?\d{3}))?$/);
      if (m) {
        bairro = bairro ?? ((m[1] ?? '').trim() || null);
        cidadeUfCep = cidadeUfCep ?? `${m[2]}, ${m[3]}${m[4] ? ', ' + m[4] : ''}`;
      } else if (locText) {
        bairro = bairro ?? locText;
      }
    }
    const enderecoBruto = [bairro, cidadeUfCep].filter(Boolean).join(' - ') || null;

    // ---- título ----
    // O <title> da aba segue: "<Tipo> à <negócio> - <Bairro>, <Cidade> - <UF> <id> | OLX"
    // Mais robusto: pegar do alt da imagem principal (sem sufixo " - Foto N").
    const mainPhotoAlt = adview.querySelector<HTMLImageElement>(
      'img[alt]:not([alt=""]):not([alt*=" - Foto "])',
    )?.alt;
    const docTitle = (document.title || '').replace(/\s*\|\s*OLX.*$/i, '').trim() || null;
    const title = (mainPhotoAlt && mainPhotoAlt.trim()) || docTitle;

    // ---- descrição ----
    const description =
      cleanText(document.querySelector('[data-section="description"]')) ??
      cleanText(document.getElementById('description-title')) ??
      null;

    // ---- fotos do anúncio (jpg de img.olx.com.br/images/) ----
    const photos = Array.from(adview.querySelectorAll<HTMLImageElement>('img[src]'))
      .map((img) => img.src)
      .filter(
        (s) =>
          s.includes('img.olx.com.br/images/') &&
          /\.(jpg|jpeg|png)(\?|$)/i.test(s) &&
          !s.includes('.webp'),
      );
    const uniquePhotos = Array.from(new Set(photos)).slice(0, 20);

    return {
      title,
      price,
      condominioRaw,
      iptuRaw,
      description,
      details,
      photos: uniquePhotos,
      enderecoBruto,
      bairro,
    };
  });

  if (!data) {
    console.warn(`[olx] adview não montou em ${url}`);
    return null;
  }

  if (!data.price || !data.title) {
    console.warn(`[olx] dados incompletos em ${url}`);
    return null;
  }

  const valor = parseValor(data.price);
  if (!valor || valor <= 0) return null;

  // Atributos vêm do bloco #details (ver inspeção). Aceitamos variações do
  // label porque OLX troca entre "Vagas" e "Vagas na garagem" dependendo da
  // categoria.
  const area = parseNumber(data.details['área útil'] ?? data.details['área']);
  const areaTerreno = parseNumber(data.details['área do terreno'] ?? data.details['terreno']);
  const frente = parseNumber(data.details['frente']);
  const dorm = parseInt2(data.details['quartos']);
  const ban = parseInt2(data.details['banheiros']);
  const vagas = parseInt2(
    data.details['vagas na garagem'] ?? data.details['vagas'] ?? data.details['vagas de garagem'],
  );
  const andar = parseInt2(data.details['andar']);
  const condominio = parseValor(data.condominioRaw);
  const iptu = parseValor(data.iptuRaw);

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
  // OLX não expõe endereço completo no anúncio público; usamos bairro+cidade
  // + título do imóvel como melhor aproximação para o geocoder.
  const enderecoBruto = data.enderecoBruto ?? data.title ?? null;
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
    bairro: data.bairro ?? undefined,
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
