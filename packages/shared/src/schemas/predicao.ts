import { z } from 'zod';

import { Coordenadas } from './anuncio.js';

/**
 * Input do endpoint /api/predict — atributos mínimos para o XGBoost gerar
 * estimativa de valor. Use null para "não-informado" (modelo lida com missing).
 */
export const PredicaoInput = z.object({
  tipoImovel: z.string(),
  areaConstruidaM2: z.number().positive(),
  qtdDormitorios: z.number().int().nonnegative(),
  qtdSuites: z.number().int().nonnegative().nullable(),
  qtdBanheiros: z.number().int().nonnegative().nullable(),
  qtdVagas: z.number().int().nonnegative(),
  andar: z.number().int().nonnegative().nullable(),
  idadeAnos: z.number().int().nonnegative().nullable(),
  vistaMar: z.boolean(),
  reformado: z.boolean(),
  mobiliado: z.boolean(),
  temPiscinaUnidade: z.boolean(),
  temVarandaGourmet: z.boolean(),
  temArmariosPlanejados: z.boolean(),
  coordenadas: Coordenadas,
  bairro: z.string().default('Atalaia'),
});
export type PredicaoInput = z.infer<typeof PredicaoInput>;

export const ShapTopFeature = z.object({
  feature: z.string(),
  value: z.union([z.number(), z.string(), z.boolean(), z.null()]),
  shapValue: z.number(),
});
export type ShapTopFeature = z.infer<typeof ShapTopFeature>;

export const PredicaoOutput = z.object({
  valorCentral: z.number().positive(),
  valorM2Central: z.number().positive(),
  valorP10: z.number().positive(),
  valorP90: z.number().positive(),
  intervaloPercentual: z.number().nonnegative(),
  confianca: z.number().min(0).max(1),
  modeloVersao: z.string(),
  shapTop5: z.array(ShapTopFeature).max(5),
});
export type PredicaoOutput = z.infer<typeof PredicaoOutput>;

/**
 * Métricas IAAO (International Association of Assessing Officers).
 * Calculadas sobre o hold-out e expostas em /metricas.
 */
export const IaaoMetrics = z.object({
  cod: z.number().nonnegative(), // Coefficient of Dispersion (%)
  prd: z.number(), // Price-Related Differential
  prb: z.number(), // Price-Related Bias
  medianRatio: z.number(),
  mape: z.number().nonnegative(),
  r2: z.number(),
  n: z.number().int().positive(),
  computedAt: z.coerce.date(),
});
export type IaaoMetrics = z.infer<typeof IaaoMetrics>;
