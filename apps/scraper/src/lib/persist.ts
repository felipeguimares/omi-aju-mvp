import { AnuncioParaInsert, validarAnuncio } from '@omi-aju/shared';

import { sanitizeDescricao } from './sanitize.js';
import { supabaseAdmin } from './supabase.js';

/**
 * Persiste um anúncio em `staging.anuncio_pendente`.
 * - Sanitiza descricao_texto (PII out) ANTES de serializar `raw_payload`.
 *   Auditoria 2026-05 (S-011): a versão anterior salvava `anuncio` cru em
 *   `raw_payload`, contornando a sanitização e violando o disclaimer LGPD
 *   do README. Agora a descrição vai sanitizada em ambos os campos.
 * - Idempotente via UNIQUE (fonte, fonte_id_externo).
 * - Logs de erro não propagam `error.details` do Postgres (que pode citar
 *   trechos do payload em violation messages — ver A-053/A-054).
 */
export async function persistAnuncio(
  anuncio: AnuncioParaInsert,
): Promise<{ inserted: boolean; anuncioId: number | null; hadPii: boolean }> {
  const sanitized = anuncio.descricaoTexto
    ? sanitizeDescricao(anuncio.descricaoTexto)
    : { text: '', hadPii: false, matches: {} as never };

  const validacao = validarAnuncio(anuncio);

  // Build a sanitized copy of the anuncio for raw_payload — never persist
  // the raw text. The original `anuncio` is preserved in memory only for
  // computing derived fields above (validacao runs over the input shape).
  const sanitizedAnuncio: AnuncioParaInsert = {
    ...anuncio,
    descricaoTexto: sanitized.text || undefined,
  };

  const payload = {
    fonte: anuncio.fonte,
    fonte_id_externo: anuncio.fonteIdExterno,
    url: anuncio.url,
    fingerprint: anuncio.fingerprint,
    raw_payload: sanitizedAnuncio,
    descricao_texto: sanitized.text || null,
    fotos_urls: anuncio.fotosUrls ?? null,
    qtd_fotos: anuncio.qtdFotos ?? null,
    screenshot_path: anuncio.screenshotPath ?? null,
    tipo_negocio: anuncio.tipoNegocio,
    tipologia: anuncio.tipologia,
    tipo_imovel: anuncio.tipoImovelRaw,
    tipo_imovel_raw: anuncio.tipoImovelRaw,
    inscricao_imobiliaria: anuncio.inscricaoImobiliaria ?? null,
    endereco_bruto: anuncio.enderecoBruto ?? null,
    cep: anuncio.cep ?? null,
    geom: anuncio.coordenadas
      ? `SRID=4326;POINT(${anuncio.coordenadas.lng} ${anuncio.coordenadas.lat})`
      : null,
    confianca_geocoding: anuncio.confiancaGeocoding ?? null,
    valor: anuncio.valor,
    valor_condominio: anuncio.valorCondominio ?? null,
    iptu_anual: anuncio.iptuAnual ?? null,
    area_construida_m2: anuncio.areaConstruidaM2 ?? null,
    area_terreno_m2: anuncio.areaTerrenoM2 ?? null,
    frente_imovel_m: anuncio.frenteImovelM ?? null,
    qtd_dormitorios: anuncio.qtdDormitorios ?? null,
    qtd_suites: anuncio.qtdSuites ?? null,
    qtd_banheiros: anuncio.qtdBanheiros ?? null,
    qtd_vagas: anuncio.qtdVagas ?? null,
    andar: anuncio.andar ?? null,
    tem_elevador: anuncio.temElevador ?? null,
    em_condominio:
      anuncio.emCondominio === undefined || anuncio.emCondominio === null
        ? null
        : typeof anuncio.emCondominio === 'boolean'
          ? anuncio.emCondominio
            ? 1
            : 0
          : anuncio.emCondominio,
    tipo_anunciante: anuncio.tipoAnunciante ?? null,
    data_publicacao: anuncio.dataPublicacao ?? null,
    data_atualizacao: anuncio.dataAtualizacao ?? null,
    status_validacao: validacao.status,
    motivos_validacao: validacao.motivos,
  };

  const { data, error } = await supabaseAdmin
    .schema('staging')
    .from('anuncio_pendente')
    .upsert(payload, { onConflict: 'fonte,fonte_id_externo', ignoreDuplicates: false })
    .select('anuncio_id')
    .single();

  if (error) {
    // Log only safe fields. error.details/error.message can echo column
    // values in violation messages (e.g. CHECK / UNIQUE), which would
    // re-introduce raw description content that we just stripped.
    console.error('[persist] erro:', {
      code: error.code,
      hint: error.hint,
      fonte: anuncio.fonte,
      fonteIdExterno: anuncio.fonteIdExterno,
    });
    return { inserted: false, anuncioId: null, hadPii: sanitized.hadPii };
  }

  return { inserted: true, anuncioId: data.anuncio_id, hadPii: sanitized.hadPii };
}
