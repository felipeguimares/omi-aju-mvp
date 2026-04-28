import type { Page } from 'playwright';

import type { FonteAnuncio } from '@omi-aju/shared';

import { supabaseAdmin } from './supabase.js';

/**
 * Tira screenshot full-page do anúncio e faz upload para o bucket `evidencias`
 * do Supabase Storage. Retorna o `path` relativo persistido em
 * `staging.anuncio_pendente.screenshot_path`.
 *
 * Citação operador SEMFAZ (áudio 27/abr/2026):
 * "grava o link, e você tem que gravar também a tela, né?
 *  Porque os anúncios de tempos em tempos são removidos."
 */
export interface ScreenshotResult {
  path: string;
  bytes: number;
}

export async function captureAndUpload(
  page: Page,
  fonte: FonteAnuncio,
  fonteIdExterno: string,
): Promise<ScreenshotResult | null> {
  try {
    // Aguarda a página estabilizar (imagens, lazy load)
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);

    const buffer = await page.screenshot({
      fullPage: true,
      type: 'webp',
      quality: 80,
    });

    const now = new Date();
    const ano = now.getFullYear();
    const mes = String(now.getMonth() + 1).padStart(2, '0');
    const ts = now.getTime();
    const path = `${fonte.toLowerCase()}/${ano}/${mes}/${fonteIdExterno}-${ts}.webp`;

    const { error } = await supabaseAdmin.storage
      .from('evidencias')
      .upload(path, buffer, {
        contentType: 'image/webp',
        cacheControl: '3600',
        upsert: false, // imutável — anúncio + timestamp único
      });

    if (error) {
      console.error('[screenshot] upload erro:', error.message);
      return null;
    }

    return { path, bytes: buffer.length };
  } catch (err) {
    console.error('[screenshot] erro:', err);
    return null;
  }
}

/**
 * Gera signed URL com TTL para exibir na UI de curadoria ou demo pública.
 * TTL padrão: 1h.
 */
export async function getScreenshotUrl(path: string, ttlSeconds = 3600): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage
    .from('evidencias')
    .createSignedUrl(path, ttlSeconds);

  if (error) {
    console.error('[screenshot] signedUrl erro:', error.message);
    return null;
  }
  return data.signedUrl;
}
