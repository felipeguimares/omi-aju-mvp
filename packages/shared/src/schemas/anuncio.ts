import { z } from 'zod';

import { TIPOLOGIAS_CANONICAS } from '../constants/index.js';

/**
 * Anúncio bruto após scraping, antes da extração via LLM e curadoria humana.
 * Persiste em `staging.anuncio_pendente`.
 *
 * IMPORTANTE: nenhum campo aqui pode conter PII (telefone, email, nome do anunciante,
 * foto pessoal). Stripping ocorre no scraper, antes de chamar este schema.
 */
export const FonteAnuncio = z.enum([
  'OLX',
  'ZAP',
  'VIVAREAL',
  'QUINTOANDAR',
  'IMOVELWEB',
  'CHAVESNAMAO',
]);
export type FonteAnuncio = z.infer<typeof FonteAnuncio>;

/**
 * Tipologia canônica conforme operador SEMFAZ (áudio 27/abr/2026):
 * "as tipologias são: terreno, casa, apartamento, loja, sala, galpão" + outros.
 */
export const TipologiaCanonica = z.enum(TIPOLOGIAS_CANONICAS);
export type TipologiaCanonica = z.infer<typeof TipologiaCanonica>;

export const TipoNegocio = z.enum(['venda', 'aluguel']);
export type TipoNegocio = z.infer<typeof TipoNegocio>;

export const TipoAnunciante = z.enum(['proprietario', 'corretor', 'imobiliaria', 'construtora']);
export type TipoAnunciante = z.infer<typeof TipoAnunciante>;

export const Coordenadas = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type Coordenadas = z.infer<typeof Coordenadas>;

export const AnuncioBruto = z.object({
  fonte: FonteAnuncio,
  fonteIdExterno: z.string().min(1),
  url: z.string().url(),
  tipoNegocio: TipoNegocio,
  /** Tipologia canônica — sempre 1 dos 7 valores (incluindo 'outros' como fallback). */
  tipologia: TipologiaCanonica,
  /** Texto cru do tipo de imóvel exibido pelo portal — útil para auditoria do mapeamento. */
  tipoImovelRaw: z.string(),
  valor: z.number().positive(),
  valorCondominio: z.number().nonnegative().optional(),
  iptuAnual: z.number().nonnegative().optional(),
  areaConstruidaM2: z.number().positive().optional(),
  areaTerrenoM2: z.number().positive().optional(),
  /** Frente do imóvel em metros (largura do lote em direção à via). Pedido explicitamente. */
  frenteImovelM: z.number().positive().optional(),
  qtdDormitorios: z.number().int().nonnegative().optional(),
  qtdSuites: z.number().int().nonnegative().optional(),
  qtdBanheiros: z.number().int().nonnegative().optional(),
  qtdVagas: z.number().int().nonnegative().optional(),
  andar: z.number().int().nonnegative().optional(),
  /** Obrigatório quando tipologia='apartamento' (validado na curadoria, não no INSERT). */
  temElevador: z.boolean().nullable().optional(),
  /** Variável dicotômica 0/1. Obrigatório quando tipologia ∈ {casa, terreno}. */
  emCondominio: z
    .union([z.literal(0), z.literal(1), z.boolean()])
    .nullable()
    .optional(),
  /** Slot para futuro cruzamento com cadastro municipal — vazio no MVP. */
  inscricaoImobiliaria: z.string().optional(),
  enderecoBruto: z.string().optional(),
  bairro: z.string().optional(),
  cep: z.string().optional(),
  coordenadas: Coordenadas.optional(),
  confiancaGeocoding: z.number().min(0).max(1).optional(),
  descricaoTexto: z.string().max(20_000).optional(),
  qtdFotos: z.number().int().nonnegative().optional(),
  fotosUrls: z.array(z.string().url()).optional(),
  /** Path relativo no bucket `evidencias` do Supabase Storage. */
  screenshotPath: z.string().optional(),
  tipoAnunciante: TipoAnunciante.optional(),
  dataPublicacao: z.coerce.date().optional(),
  dataAtualizacao: z.coerce.date().optional(),
  coletaTs: z.coerce.date().default(() => new Date()),
});
export type AnuncioBruto = z.infer<typeof AnuncioBruto>;

/**
 * Versão sanitizada e enriquecida pronta para INSERT no banco.
 * Adiciona fingerprint para deduplicação cross-portal.
 */
export const AnuncioParaInsert = AnuncioBruto.extend({
  fingerprint: z.string().length(16),
  valorM2: z.number().positive().optional(),
});
export type AnuncioParaInsert = z.infer<typeof AnuncioParaInsert>;
