import { z } from 'zod';

import { TIPOLOGIAS_CANONICAS } from '../constants/index.js';

/**
 * Schema de saída do LLM extractor (Claude Sonnet 4.5).
 * Reflete os atributos valorizantes mencionados pelo operador SEMFAZ nos áudios
 * 26-27/abr/2026: vista, andar, sol, reformado, elevador, condomínio,
 * frente do imóvel, etc. extraídos do texto livre.
 *
 * O LLM DEVE retornar JSON aderente a este schema (structured output).
 * Campos opcionais ficam `null` quando não há menção explícita no anúncio.
 */
export const Vista = z.enum(['mar', 'rio', 'lagoa', 'parque', 'urbana', 'interna']);
export type Vista = z.infer<typeof Vista>;

export const PosicaoAndar = z.enum(['frente', 'fundos', 'lateral']);
export type PosicaoAndar = z.infer<typeof PosicaoAndar>;

export const OrientacaoSol = z.enum(['manha', 'tarde', 'norte', 'sul', 'leste', 'oeste']);
export type OrientacaoSol = z.infer<typeof OrientacaoSol>;

export const PisoTipo = z.enum(['porcelanato', 'ceramica', 'madeira', 'laminado', 'outro']);
export type PisoTipo = z.infer<typeof PisoTipo>;

export const AtributosExtraidos = z.object({
  /**
   * Tipologia inferida do texto pelo LLM. Pode reclassificar 'outros' que veio
   * do mapeamento heurístico se o texto trouxer evidência clara.
   */
  tipologiaInferida: z.enum(TIPOLOGIAS_CANONICAS).nullable(),
  /**
   * Pedido explicitamente pelo operador (áudio 27/abr/2026):
   * "para apartamento, se tem ou não elevador — é obrigatório ter isso."
   */
  temElevador: z.boolean().nullable(),
  /**
   * Variável dicotômica para casa e terreno: 0=não, 1=sim.
   * "Se a casa ou o terreno é dentro de condomínio ou não. Variável dicotômica."
   */
  emCondominio: z.union([z.literal(0), z.literal(1)]).nullable(),
  /**
   * Frente do imóvel em metros — pedido explicitamente pelo operador.
   * "Coloque frente do imóvel."
   */
  frenteImovelM: z.number().positive().nullable(),
  vista: Vista.nullable(),
  andar: z.number().int().nonnegative().nullable(),
  posicaoAndar: PosicaoAndar.nullable(),
  sol: OrientacaoSol.nullable(),
  reformado: z.boolean(),
  reformaAno: z.number().int().min(1950).max(2100).nullable(),
  mobiliado: z.boolean(),
  temPiscinaUnidade: z.boolean(),
  temChurrasqueira: z.boolean(),
  temVarandaGourmet: z.boolean(),
  temArmariosPlanejados: z.boolean(),
  temArCondicionadoSplit: z.boolean(),
  temGeracaoSolar: z.boolean(),
  pisoTipo: PisoTipo.nullable(),
  atributosPremiumExtras: z.array(z.string()),
  infraestruturaMencionada: z.array(z.string()),
  lazerCondominioMencionado: z.array(z.string()),
  confianca: z.number().min(0).max(1),
});
export type AtributosExtraidos = z.infer<typeof AtributosExtraidos>;

/**
 * JSON Schema da extração — usado no system prompt do Claude para forçar
 * structured output. Mantém em sync manual com o Zod schema acima.
 */
export const ATRIBUTOS_JSON_SCHEMA = {
  type: 'object',
  required: [
    'tipologiaInferida',
    'temElevador',
    'emCondominio',
    'frenteImovelM',
    'vista',
    'andar',
    'posicaoAndar',
    'sol',
    'reformado',
    'reformaAno',
    'mobiliado',
    'temPiscinaUnidade',
    'temChurrasqueira',
    'temVarandaGourmet',
    'temArmariosPlanejados',
    'temArCondicionadoSplit',
    'temGeracaoSolar',
    'pisoTipo',
    'atributosPremiumExtras',
    'infraestruturaMencionada',
    'lazerCondominioMencionado',
    'confianca',
  ],
  properties: {
    tipologiaInferida: {
      type: ['string', 'null'],
      enum: [...TIPOLOGIAS_CANONICAS, null],
      description:
        "Tipologia canônica conforme operador SEMFAZ. Use 'outros' apenas se nada mais couber.",
    },
    temElevador: {
      type: ['boolean', 'null'],
      description:
        'Obrigatório informar quando tipologia=apartamento. Null em outros casos se não mencionado.',
    },
    emCondominio: {
      type: ['integer', 'null'],
      enum: [0, 1, null],
      description: 'Variável dicotômica. 1=sim, 0=não. Obrigatório para casa e terreno.',
    },
    frenteImovelM: {
      type: ['number', 'null'],
      minimum: 0,
      description: 'Frente do lote em metros (largura voltada para a via).',
    },
    vista: { type: ['string', 'null'], enum: ['mar', 'rio', 'lagoa', 'parque', 'urbana', 'interna', null] },
    andar: { type: ['integer', 'null'], minimum: 0 },
    posicaoAndar: { type: ['string', 'null'], enum: ['frente', 'fundos', 'lateral', null] },
    sol: {
      type: ['string', 'null'],
      enum: ['manha', 'tarde', 'norte', 'sul', 'leste', 'oeste', null],
    },
    reformado: { type: 'boolean' },
    reformaAno: { type: ['integer', 'null'], minimum: 1950, maximum: 2100 },
    mobiliado: { type: 'boolean' },
    temPiscinaUnidade: { type: 'boolean' },
    temChurrasqueira: { type: 'boolean' },
    temVarandaGourmet: { type: 'boolean' },
    temArmariosPlanejados: { type: 'boolean' },
    temArCondicionadoSplit: { type: 'boolean' },
    temGeracaoSolar: { type: 'boolean' },
    pisoTipo: {
      type: ['string', 'null'],
      enum: ['porcelanato', 'ceramica', 'madeira', 'laminado', 'outro', null],
    },
    atributosPremiumExtras: { type: 'array', items: { type: 'string' } },
    infraestruturaMencionada: { type: 'array', items: { type: 'string' } },
    lazerCondominioMencionado: { type: 'array', items: { type: 'string' } },
    confianca: { type: 'number', minimum: 0, maximum: 1 },
  },
} as const;
