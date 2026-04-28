import { describe, expect, it, vi } from 'vitest';

import { err, ok, type Result } from '../../../utils/result';
import { CascadeGeocoder } from '../cascade';
import type { MapProvider } from '../MapProvider';
import type { GeocodeError, GeocodeResult } from '../types';

/** Tiny stub provider for tests. */
function makeProvider(
  name: string,
  forwardImpl: () => Promise<Result<GeocodeResult[], GeocodeError>>,
): MapProvider {
  return {
    name,
    getStyleUrl: () => 'about:blank',
    geocode: vi.fn().mockImplementation(forwardImpl),
    reverseGeocode: vi.fn().mockImplementation(async () =>
      err<GeocodeError>({ kind: 'not_found', provider: name, query: 'rev' }),
    ),
  };
}

function geoResult(provider: string, confidence: number, address = 'X'): GeocodeResult {
  return {
    coords: { lat: -10.95, lng: -37.05 },
    confidence,
    provider,
    formattedAddress: address,
  };
}

describe('CascadeGeocoder.geocode', () => {
  it('skips providers returning Err and falls through to the next', async () => {
    const a = makeProvider('a', async () =>
      err({ kind: 'network', provider: 'a', message: 'down' }),
    );
    const b = makeProvider('b', async () => ok([geoResult('b', 0.9)]));

    const cascade = new CascadeGeocoder({
      cepProviders: [],
      textProviders: [a, b],
      reverseProviders: [],
    });
    const r = await cascade.geocode('Rua Exemplo, Aracaju');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]!.provider).toBe('b');
    expect(a.geocode).toHaveBeenCalledOnce();
    expect(b.geocode).toHaveBeenCalledOnce();
  });

  it('uses CEP chain when query matches CEP regex', async () => {
    const cep1 = makeProvider('cep1', async () => ok([geoResult('cep1', 0.9)]));
    const cep2 = makeProvider('cep2', async () => ok([geoResult('cep2', 0.9)]));
    const text = makeProvider('text', async () => ok([geoResult('text', 0.9)]));

    const cascade = new CascadeGeocoder({
      cepProviders: [cep1, cep2],
      textProviders: [text],
      reverseProviders: [],
    });
    const r = await cascade.geocode('49037-475');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]!.provider).toBe('cep1');
    expect(text.geocode).not.toHaveBeenCalled();
  });

  it('skips providers whose results are below minConfidence', async () => {
    const lowConf = makeProvider('low', async () => ok([geoResult('low', 0.1)]));
    const good = makeProvider('good', async () => ok([geoResult('good', 0.8)]));

    const cascade = new CascadeGeocoder({
      cepProviders: [],
      textProviders: [lowConf, good],
      reverseProviders: [],
      minConfidence: 0.5,
    });
    const r = await cascade.geocode('Atalaia');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]!.provider).toBe('good');
  });

  it('returns the last error when every provider fails', async () => {
    const a = makeProvider('a', async () =>
      err({ kind: 'network', provider: 'a', message: 'down' }),
    );
    const b = makeProvider('b', async () =>
      err({ kind: 'provider_error', provider: 'b', message: 'oops' }),
    );

    const cascade = new CascadeGeocoder({
      cepProviders: [],
      textProviders: [a, b],
      reverseProviders: [],
    });
    const r = await cascade.geocode('Atalaia');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.provider).toBe('b');
    expect(r.error.kind).toBe('provider_error');
  });

  it('emits one log entry per attempt', async () => {
    const a = makeProvider('a', async () =>
      err({ kind: 'network', provider: 'a', message: 'down' }),
    );
    const b = makeProvider('b', async () => ok([geoResult('b', 0.9)]));
    const log = vi.fn();
    const cascade = new CascadeGeocoder({
      cepProviders: [],
      textProviders: [a, b],
      reverseProviders: [],
      logger: log,
    });
    await cascade.geocode('Atalaia');
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0]![0].outcome).toBe('err');
    expect(log.mock.calls[1]![0].outcome).toBe('ok');
  });
});
