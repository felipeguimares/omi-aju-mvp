import {
  TIPOLOGIAS_COM_CONDOMINIO_OBRIGATORIO,
  TIPOLOGIAS_COM_ELEVADOR_OBRIGATORIO,
} from '../constants/index.js';
import type { AnuncioBruto } from './anuncio.js';

/**
 * Validação semântica condicional — regras de negócio do operador SEMFAZ.
 *
 * Diferente da validação de schema (Zod), estas regras dependem de combinação
 * de campos. São aplicadas APÓS o INSERT em `staging.anuncio_pendente` para
 * decidir se o anúncio está "completo" ou se vai pra fila de curadoria
 * pedindo informação faltante.
 *
 * Regras (áudios 27/abr/2026):
 * - apartamento → tem_elevador IS NOT NULL
 * - casa/terreno → em_condominio IS NOT NULL (0 ou 1)
 */

export type ValidacaoStatus = 'completo' | 'pendente' | 'invalido';

export interface ValidacaoSemantica {
  status: ValidacaoStatus;
  faltando: string[];
  motivos: string[];
}

export function validarAnuncio(anuncio: AnuncioBruto): ValidacaoSemantica {
  const faltando: string[] = [];
  const motivos: string[] = [];

  // Regra 1: apartamento exige tem_elevador
  if (TIPOLOGIAS_COM_ELEVADOR_OBRIGATORIO.includes(anuncio.tipologia)) {
    if (anuncio.temElevador === undefined || anuncio.temElevador === null) {
      faltando.push('temElevador');
      motivos.push(
        `Tipologia '${anuncio.tipologia}' exige tem_elevador (true/false). Anúncio caiu para curadoria.`,
      );
    }
  }

  // Regra 2: casa/terreno exige em_condominio (dicotômica)
  if (TIPOLOGIAS_COM_CONDOMINIO_OBRIGATORIO.includes(anuncio.tipologia)) {
    if (anuncio.emCondominio === undefined || anuncio.emCondominio === null) {
      faltando.push('emCondominio');
      motivos.push(
        `Tipologia '${anuncio.tipologia}' exige em_condominio (0 ou 1). Anúncio caiu para curadoria.`,
      );
    }
  }

  // Regra 3: geocoding com confiança baixa
  if (
    !anuncio.coordenadas ||
    (anuncio.confiancaGeocoding !== undefined && anuncio.confiancaGeocoding < 0.6)
  ) {
    faltando.push('coordenadas');
    motivos.push('Geocoding com confiança baixa ou ausente — operador precisa localizar no mapa.');
  }

  // Regra 4: campos básicos sempre obrigatórios
  if (!anuncio.areaConstruidaM2 && anuncio.tipologia !== 'terreno') {
    faltando.push('areaConstruidaM2');
    motivos.push('Área construída ausente para tipologia não-terreno.');
  }

  if (anuncio.tipologia === 'terreno' && !anuncio.areaTerrenoM2) {
    faltando.push('areaTerrenoM2');
    motivos.push('Área do terreno ausente.');
  }

  if (faltando.length === 0) return { status: 'completo', faltando: [], motivos: [] };
  return { status: 'pendente', faltando, motivos };
}

/**
 * Mapeia o `tipoImovelRaw` (texto cru do portal) para a tipologia canônica.
 * Em caso de ambiguidade, retorna 'outros' (deixa o LLM tentar reclassificar
 * a partir da descrição).
 */
export function mapearTipologia(raw: string): import('./anuncio.js').TipologiaCanonica {
  const t = raw.toLowerCase().trim();

  if (/(terreno|lote)/.test(t)) return 'terreno';
  if (/(apartamento|apto|cobertura|kitnet|studio|stúdio|flat)/.test(t)) return 'apartamento';
  if (/(casa|sobrado|sítio|chácara)/.test(t)) return 'casa';
  if (/(loja|comércio|comercial loja|ponto comercial)/.test(t)) return 'loja';
  if (/(sala|escritório|conjunto comercial|sala comercial)/.test(t)) return 'sala';
  if (/(galpão|galpao|barracão|armazém)/.test(t)) return 'galpao';

  return 'outros';
}
