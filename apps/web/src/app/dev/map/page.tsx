'use client';

import dynamic from 'next/dynamic';
import { notFound } from 'next/navigation';
import { useCallback, useState } from 'react';

import type {
  CascadeAttempt,
  Coordinates,
  GeocodeError,
  GeocodeResult,
} from '@omi-aju/shared/providers';

const MapView = dynamic(() => import('@/components/map/MapView').then((m) => m.MapView), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-gray-100" />,
});

interface ForwardResponse {
  ok: true;
  results: GeocodeResult[];
  attempts: CascadeAttempt[];
}
interface ReverseResponse {
  ok: true;
  result: GeocodeResult;
  attempts: CascadeAttempt[];
}
interface ErrorResponse {
  ok: false;
  error: GeocodeError;
  attempts?: CascadeAttempt[];
}

const CHECKLIST = [
  'Mapa carrega centrado em Aracaju',
  'Busca textual move o mapa para o resultado',
  'Busca por CEP retorna endereço',
  'Erro de geocoding é exibido (tente "asdkfjhasdf")',
  'Reverse geocoding via clique no mapa',
  'DevTools Network: nenhum request para googleapis ou mapbox',
] as const;

/**
 * Dev-only smoke-test page for the geocoding cascade. **Only mounts when
 * `NEXT_PUBLIC_ENABLE_DEV_PAGES === 'true'`** — otherwise returns 404.
 *
 * Auditoria 2026-05 (S-002 / A-055): exposing this page in production
 * leaked cascade topology (provider names + outcomes per attempt).
 * The flag must remain unset on Vercel deploys.
 */
const DEV_PAGES_ENABLED = process.env.NEXT_PUBLIC_ENABLE_DEV_PAGES === 'true';

export default function DevMapPage() {
  if (!DEV_PAGES_ENABLED) {
    notFound();
  }

  const [query, setQuery] = useState('Atalaia, Aracaju');
  const [center, setCenter] = useState<Coordinates>({ lat: -10.95, lng: -37.05 });
  const [marker, setMarker] = useState<{ coords: Coordinates; label: string } | null>(null);
  const [attempts, setAttempts] = useState<CascadeAttempt[]>([]);
  const [lastResult, setLastResult] = useState<GeocodeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<boolean[]>(() => CHECKLIST.map(() => false));

  const runForward = useCallback(async () => {
    setError(null);
    const res = await fetch('/api/geocode', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'forward', query }),
    });
    const data = (await res.json()) as ForwardResponse | ErrorResponse;
    if (!data.ok) {
      setError(`${data.error.kind} (${data.error.provider})`);
      setAttempts(data.attempts ?? []);
      return;
    }
    setAttempts(data.attempts);
    const first = data.results[0];
    if (!first) return;
    setLastResult(first);
    setCenter(first.coords);
    setMarker({ coords: first.coords, label: first.formattedAddress });
  }, [query]);

  const runReverse = useCallback(async (coords: Coordinates) => {
    setError(null);
    const res = await fetch('/api/geocode', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'reverse', coords }),
    });
    const data = (await res.json()) as ReverseResponse | ErrorResponse;
    if (!data.ok) {
      setError(`${data.error.kind} (${data.error.provider})`);
      setAttempts(data.attempts ?? []);
      return;
    }
    setAttempts(data.attempts);
    setLastResult(data.result);
    setMarker({ coords: data.result.coords, label: data.result.formattedAddress });
  }, []);

  return (
    <main className="grid h-screen grid-cols-[1fr_360px]">
      <div className="relative">
        <MapView
          center={center}
          zoom={13}
          markers={
            marker
              ? [{ id: 'result', coords: marker.coords, label: marker.label }]
              : []
          }
          onClick={(coords) => {
            setMarker({ coords, label: 'reverse…' });
            void runReverse(coords);
          }}
        />
      </div>

      <aside className="flex flex-col gap-4 overflow-y-auto border-l bg-white p-4 text-sm">
        <h1 className="text-base font-semibold">Dev Map — geocoding cascade</h1>

        <section className="flex flex-col gap-2">
          <label className="font-medium" htmlFor="q">
            Query (endereço ou CEP)
          </label>
          <input
            id="q"
            className="rounded border px-2 py-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void runForward();
            }}
          />
          <button
            type="button"
            onClick={() => void runForward()}
            className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700"
          >
            Buscar
          </button>
          <p className="text-xs text-gray-500">
            Clique no mapa para reverse geocoding.
          </p>
        </section>

        {error ? (
          <div className="rounded border border-red-300 bg-red-50 p-2 text-red-800">
            {error}
          </div>
        ) : null}

        {lastResult ? (
          <section className="flex flex-col gap-1">
            <h2 className="font-medium">Último resultado</h2>
            <div className="rounded bg-gray-50 p-2 text-xs">
              <div>
                <strong>provider:</strong> {lastResult.provider}
              </div>
              <div>
                <strong>confidence:</strong> {lastResult.confidence.toFixed(2)}
              </div>
              <div>
                <strong>coords:</strong> {lastResult.coords.lat.toFixed(5)},{' '}
                {lastResult.coords.lng.toFixed(5)}
              </div>
              <div className="mt-1 break-words">{lastResult.formattedAddress}</div>
            </div>
          </section>
        ) : null}

        <section className="flex flex-col gap-1">
          <h2 className="font-medium">Cadeia de tentativas</h2>
          {attempts.length === 0 ? (
            <p className="text-xs text-gray-500">(nenhuma)</p>
          ) : (
            <ol className="text-xs">
              {attempts.map((a, i) => (
                <li key={i} className="flex justify-between border-b py-1">
                  <span>{a.provider}</span>
                  <span
                    className={
                      a.outcome === 'ok'
                        ? 'text-green-700'
                        : a.outcome === 'skip'
                          ? 'text-yellow-700'
                          : 'text-red-700'
                    }
                  >
                    {a.outcome}
                    {a.reason ? ` (${a.reason})` : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="flex flex-col gap-1">
          <h2 className="font-medium">Checklist de validação manual</h2>
          <ul className="flex flex-col gap-1">
            {CHECKLIST.map((label, i) => (
              <li key={i} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={checks[i] ?? false}
                  onChange={(e) =>
                    setChecks((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))
                  }
                />
                <span>{label}</span>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </main>
  );
}
