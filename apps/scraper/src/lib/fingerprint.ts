import { createHash } from 'node:crypto';

import type { AnuncioBruto } from '@omi-aju/shared';

/**
 * Fingerprint de 16 chars (hex) para deduplicação cross-portal.
 * Combina geo arredondada + tipologia + área bucket + valor bucket + andar.
 *
 * Anúncios republicados em portais distintos com o mesmo imóvel devem
 * produzir o mesmo fingerprint.
 */
export function makeFingerprint(input: AnuncioBruto): string {
  const lat = input.coordenadas?.lat ?? 0;
  const lng = input.coordenadas?.lng ?? 0;
  const area = input.areaConstruidaM2 ?? 0;
  const valor = input.valor;

  // Bucket: 5 m² para área, 5% do valor para preço
  const areaBucket = Math.round(area / 5) * 5;
  const valorBucket = valor > 0 ? Math.round(valor / (valor * 0.05)) * (valor * 0.05) : 0;

  // Geo arredondada para ~10m (5 casas decimais ≈ 1m, 4 ≈ 11m)
  const latRound = lat.toFixed(4);
  const lngRound = lng.toFixed(4);

  const parts = [
    latRound,
    lngRound,
    input.tipoImovel,
    String(areaBucket),
    String(input.qtdDormitorios ?? 'x'),
    String(Math.round(valorBucket)),
    String(input.andar ?? 'x'),
  ];

  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16);
}
