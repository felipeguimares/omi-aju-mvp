import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';

import { ATRIBUTOS_JSON_SCHEMA, AtributosExtraidos } from '@omi-aju/shared';

import { env } from '../lib/env.js';
import { sanitizeDescricao } from '../lib/sanitize.js';
import { supabaseAdmin } from '../lib/supabase.js';

/**
 * Lê anúncios em `staging.anuncio_pendente` que ainda não foram extraídos
 * e roda Claude Sonnet 4.5 sobre o `descricao_texto` (já sanitizado de PII).
 *
 * Persiste em `intermediate.anuncio_atributos_extraidos`.
 *
 * Uso: `pnpm extract` (do app scraper).
 */

if (!env.ANTHROPIC_API_KEY) {
  console.error('[extract] ANTHROPIC_API_KEY ausente — abortando.');
  process.exit(1);
}

const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
const MODEL = env.ANTHROPIC_MODEL;
const BATCH_SIZE = 20;

const SYSTEM_PROMPT = `Você é um analista imobiliário especializado em mercado brasileiro,
trabalhando para o Observatório do Mercado Imobiliário de Aracaju (OMI-AJU).

A partir do texto de um anúncio, extraia APENAS atributos mencionados explicitamente
ou inferíveis com alta confiança a partir de pistas claras. NUNCA invente.

REGRAS CRÍTICAS (definidas pelo operador SEMFAZ):

1. TIPOLOGIA: classifique em UMA das 7 opções canônicas:
   terreno | casa | apartamento | loja | sala | galpao | outros
   Use 'outros' apenas se NENHUMA das primeiras 6 couber claramente.

2. tem_elevador: OBRIGATÓRIO inferir quando tipologia=apartamento. Procure
   menção de "elevador", "elevadores", "sem elevador", "prédio sem elevador",
   "1º andar térreo". Se realmente não houver pista, retorne null e baixe a
   confiança.

3. em_condominio: OBRIGATÓRIO para tipologia=casa ou tipologia=terreno.
   Variável DICOTÔMICA — retorne 1 (sim) ou 0 (não), nunca true/false.
   Pistas para 1: "condomínio fechado", "em condomínio", "loteamento fechado",
   "área comum". Pistas para 0: "casa de rua", "lote isolado". Se ambíguo,
   retorne null e baixe a confiança.

4. frente_imovel_m: largura do lote voltada para a via, em metros. Procure
   "frente de X metros", "X m de frente", "testada de X". Não confundir com
   profundidade.

5. NÃO extraia atributos depreciativos (idade do imóvel, mau estado, defeitos)
   a menos que mencionados muito explicitamente. Anunciantes omitem 97% destes
   — virão do cadastro depois.

6. CONFIANÇA: 0-1 baseado na clareza do texto. Anúncios curtos ou ambíguos
   têm confiança ≤ 0.5. Anúncios ricos e específicos podem chegar a 0.9.

7. Quando o texto não mencionar um atributo, retorne null para campos
   opcionais e false para booleans não-condicionais (mobiliado, reformado etc.).

Responda APENAS com JSON aderente ao schema fornecido. Sem prefácio, sem markdown.`;

const PROMPT_HASH = createHash('sha256').update(SYSTEM_PROMPT).digest('hex');

interface PendingRow {
  anuncio_id: number;
  descricao_texto: string | null;
}

async function fetchPending(): Promise<PendingRow[]> {
  // Subquery: anúncios sem extração ainda
  const { data, error } = await supabaseAdmin
    .schema('staging')
    .from('anuncio_pendente')
    .select('anuncio_id, descricao_texto')
    .eq('status', 'pendente_curadoria')
    .not('descricao_texto', 'is', null)
    .limit(BATCH_SIZE);

  if (error) throw error;

  // Filtrar os que já foram extraídos (não há FK direta — query manual)
  const ids = data.map((r) => r.anuncio_id);
  const { data: existing } = await supabaseAdmin
    .schema('intermediate')
    .from('anuncio_atributos_extraidos')
    .select('anuncio_id')
    .in('anuncio_id', ids);

  const existingIds = new Set((existing ?? []).map((e) => e.anuncio_id));
  return data.filter((r) => !existingIds.has(r.anuncio_id) && r.descricao_texto);
}

async function extractOne(descricao: string): Promise<AtributosExtraidos | null> {
  // Re-sanitizar por garantia (idempotente)
  const { text } = sanitizeDescricao(descricao);
  if (!text) return null;

  const response = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: `Schema JSON do output:\n${JSON.stringify(ATRIBUTOS_JSON_SCHEMA, null, 2)}\n\nTexto do anúncio:\n"""${text}"""\n\nResponda apenas com o JSON.`,
      },
    ],
  });

  const block = response.content.find((b) => b.type === 'text');
  if (!block || block.type !== 'text') return null;

  try {
    // Remove cercas markdown se houver
    const clean = block.text.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
    const parsed = AtributosExtraidos.safeParse(JSON.parse(clean));
    if (!parsed.success) {
      console.warn('[extract] schema inválido:', parsed.error.flatten().fieldErrors);
      return null;
    }
    return parsed.data;
  } catch (err) {
    console.warn('[extract] JSON inválido:', err);
    return null;
  }
}

async function persistExtracao(
  anuncioId: number,
  attrs: AtributosExtraidos,
  raw: AtributosExtraidos,
): Promise<void> {
  // 1) INSERT na intermediate
  const { error: extractErr } = await supabaseAdmin
    .schema('intermediate')
    .from('anuncio_atributos_extraidos')
    .insert({
      anuncio_id: anuncioId,
      llm_modelo: MODEL,
      llm_versao: '1.0',
      prompt_hash: PROMPT_HASH,
      vista: attrs.vista,
      andar: attrs.andar,
      posicao_andar: attrs.posicaoAndar,
      sol: attrs.sol,
      reformado: attrs.reformado,
      reforma_ano: attrs.reformaAno,
      mobiliado: attrs.mobiliado,
      tem_piscina_unidade: attrs.temPiscinaUnidade,
      tem_churrasqueira: attrs.temChurrasqueira,
      tem_varanda_gourmet: attrs.temVarandaGourmet,
      tem_armarios_planejados: attrs.temArmariosPlanejados,
      tem_ar_condicionado_split: attrs.temArCondicionadoSplit,
      tem_geracao_solar: attrs.temGeracaoSolar,
      piso_tipo: attrs.pisoTipo,
      atributos_premium_extras: attrs.atributosPremiumExtras,
      infraestrutura_mencionada: attrs.infraestruturaMencionada,
      lazer_condominio_mencionado: attrs.lazerCondominioMencionado,
      confianca: attrs.confianca,
      raw_json: raw,
    });

  if (extractErr) {
    console.error('[extract] persist erro:', extractErr);
    return;
  }

  // 2) UPDATE em staging.anuncio_pendente para preencher campos críticos
  //    (tipologia/elevador/condomínio/frente) quando o LLM teve confiança >= 0.7
  if (attrs.confianca >= 0.7) {
    const updates: Record<string, unknown> = {};
    if (attrs.tipologiaInferida) updates.tipologia = attrs.tipologiaInferida;
    if (attrs.temElevador !== null) updates.tem_elevador = attrs.temElevador;
    if (attrs.emCondominio !== null) updates.em_condominio = attrs.emCondominio;
    if (attrs.frenteImovelM !== null) updates.frente_imovel_m = attrs.frenteImovelM;

    if (Object.keys(updates).length > 0) {
      const { error: updErr } = await supabaseAdmin
        .schema('staging')
        .from('anuncio_pendente')
        .update(updates)
        .eq('anuncio_id', anuncioId);

      if (updErr) console.warn('[extract] update erro:', updErr.message);
    }
  }
}

async function main(): Promise<void> {
  let total = 0;
  let extracted = 0;
  let failed = 0;

  while (true) {
    const batch = await fetchPending();
    if (batch.length === 0) break;

    for (const row of batch) {
      total++;
      try {
        const attrs = await extractOne(row.descricao_texto!);
        if (attrs) {
          await persistExtracao(row.anuncio_id, attrs, attrs);
          extracted++;
        } else {
          failed++;
        }
      } catch (err) {
        failed++;
        console.error(`[extract] anuncio_id=${row.anuncio_id}:`, err);
      }
      // Pausa pra não estourar rate-limit da API
      await new Promise((r) => setTimeout(r, 200));
    }

    if (batch.length < BATCH_SIZE) break;
  }

  console.log(`\n[extract] resumo: total=${total} ok=${extracted} fail=${failed}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
