import { describe, expect, it, vi } from 'vitest';

import { ViaCepProvider } from '../viacep';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('ViaCepProvider.geocode', () => {
  it('returns Ok with formatted address for a valid CEP', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        cep: '49037-475',
        logradouro: 'Rua Exemplo',
        bairro: 'Atalaia',
        localidade: 'Aracaju',
        uf: 'SE',
      }),
    );
    const provider = new ViaCepProvider(fetchMock);

    const r = await provider.geocode('49037-475');

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toHaveLength(1);
    const first = r.value[0]!;
    expect(first.provider).toBe('viacep');
    expect(first.components?.cep).toBe('49037-475');
    expect(first.components?.neighborhood).toBe('Atalaia');
    expect(first.formattedAddress).toContain('Atalaia');
  });

  it('returns Err(not_found) when ViaCEP responds with { erro: true }', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ erro: true }));
    const provider = new ViaCepProvider(fetchMock);

    const r = await provider.geocode('00000-000');

    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe('not_found');
  });

  it('returns Err(invalid_input) for malformed CEP without calling fetch', async () => {
    const fetchMock = vi.fn();
    const provider = new ViaCepProvider(fetchMock);

    const r = await provider.geocode('not-a-cep');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe('invalid_input');
  });

  it('returns Err(network) when fetch throws', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('boom'));
    const provider = new ViaCepProvider(fetchMock);
    const r = await provider.geocode('49037-475');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe('network');
  });
});
