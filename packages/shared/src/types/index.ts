/**
 * Re-export dos types Zod-inferidos para uso fora do pacote.
 * Mantém o import path único `@omi-aju/shared/types`.
 */
export type {
  AnuncioBruto,
  AnuncioParaInsert,
  Coordenadas,
  FonteAnuncio,
  TipoAnunciante,
  TipoNegocio,
} from '../schemas/anuncio.js';

export type {
  AtributosExtraidos,
  OrientacaoSol,
  PisoTipo,
  PosicaoAndar,
  Vista,
} from '../schemas/atributos.js';

export type {
  CuradoriaAcao,
  CuradoriaDecisao,
  CuradoriaStatus,
  RecusaMotivo,
} from '../schemas/curadoria.js';

export type {
  IaaoMetrics,
  PredicaoInput,
  PredicaoOutput,
  ShapTopFeature,
} from '../schemas/predicao.js';
