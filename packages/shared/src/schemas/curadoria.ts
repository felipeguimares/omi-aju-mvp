import { z } from 'zod';

export const CuradoriaStatus = z.enum([
  'pendente_curadoria',
  'aprovado',
  'recusado',
  'em_correcao',
  'reprocessar',
]);
export type CuradoriaStatus = z.infer<typeof CuradoriaStatus>;

export const RecusaMotivo = z.enum([
  'geo_incerto',
  'duplicata',
  'qualidade_insuficiente',
  'fora_escopo',
  'suspeita_fraude',
  'pii_residual',
  'outro',
]);
export type RecusaMotivo = z.infer<typeof RecusaMotivo>;

export const CuradoriaAcao = z.enum(['aprovado', 'recusado', 'corrigido', 'reaberto']);
export type CuradoriaAcao = z.infer<typeof CuradoriaAcao>;

/**
 * Decisão de curadoria registrada em `audit.curadoria_log` (WORM).
 * Toda ação humana sobre um anúncio gera um log imutável.
 */
export const CuradoriaDecisao = z.object({
  anuncioId: z.number().int().positive(),
  acao: CuradoriaAcao,
  recusaMotivo: RecusaMotivo.optional(),
  diffAntes: z.unknown().optional(),
  diffDepois: z.unknown().optional(),
  duracaoMs: z.number().int().nonnegative().optional(),
  observacao: z.string().max(1000).optional(),
});
export type CuradoriaDecisao = z.infer<typeof CuradoriaDecisao>;
