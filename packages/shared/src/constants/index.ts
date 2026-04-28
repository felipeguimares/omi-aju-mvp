/**
 * Constantes do MVP — bairro Atalaia (Aracaju-SE).
 */

export const TARGET_BAIRRO = 'Atalaia' as const;
export const TARGET_CITY = 'Aracaju' as const;
export const TARGET_STATE = 'SE' as const;

/**
 * Bounding box aproximado do bairro Atalaia em WGS84 (EPSG:4326).
 * Validar com a Coordenadoria de Geoinformações antes de produção.
 */
export const ATALAIA_BBOX = {
  swLat: -11.044,
  swLng: -37.076,
  neLat: -11.004,
  neLng: -37.038,
} as const;

export const ATALAIA_CENTER = {
  lat: -11.024,
  lng: -37.057,
} as const;

/**
 * SRIDs em uso.
 * MVP usa 4326 (WGS84) por compatibilidade com Supabase + MapLibre.
 * Produção migra para 31984 (SIRGAS 2000 / UTM 24S — projeção oficial de Sergipe).
 */
export const SRID_MVP = 4326;
export const SRID_PRODUCTION = 31984;

/**
 * Hierarquia de prioridade na deduplicação (menor = mais confiável).
 */
export const REGISTRO_PRIORIDADE = {
  transacao: 1,
  itbi: 2,
  oferta: 3,
} as const;

/**
 * Limites de rate-limit por host (ms entre requisições).
 */
export const SCRAPER_RATE_LIMIT_MS = 3000;

/**
 * Tipologias canônicas — fechadas pelo operador SEMFAZ (áudio 27/abr/2026).
 * Bucket `outros` é catch-all para o LLM quando confiança < 0,7.
 *
 * Citação literal: "as tipologias são: terreno, casa, apartamento, loja, sala,
 * galpão. E aí coloque um tipo 'outros' para a IA, caso não consiga
 * classificar — classificar nesse 'outros'. Porque aí a gente depois vê em
 * que classifica."
 */
export const TIPOLOGIAS_CANONICAS = [
  'terreno',
  'casa',
  'apartamento',
  'loja',
  'sala',
  'galpao',
  'outros',
] as const;

type TipologiaCanonicaConst = (typeof TIPOLOGIAS_CANONICAS)[number];

/**
 * Tipologias que exigem `tem_elevador` preenchido (validação condicional).
 */
export const TIPOLOGIAS_COM_ELEVADOR_OBRIGATORIO: readonly TipologiaCanonicaConst[] = [
  'apartamento',
];

/**
 * Tipologias que exigem `em_condominio` preenchido (variável dicotômica 0/1).
 */
export const TIPOLOGIAS_COM_CONDOMINIO_OBRIGATORIO: readonly TipologiaCanonicaConst[] = [
  'casa',
  'terreno',
];

/**
 * Métricas IAAO — limites de aceitação.
 */
export const IAAO_THRESHOLDS = {
  cod: { homogeneous: 15, heterogeneous: 20, byBairro: 25 },
  prd: { min: 0.98, max: 1.03 },
  prb: { min: -0.05, max: 0.05 },
} as const;
