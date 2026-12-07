import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { buildAllTabPayloads } from '../../src/lib/googleSheets.ts';
import type { WorkspaceState } from '../../shared/workspaceEngine.ts';

const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzGlz3nKkEjSWQA8GIWlClas7yYh1ae0mL_0VyP7BUpkBXFnFk_DuT3WyqqqVZbbZOw/exec';
const PROTOCOL = 'sara-sheet-v1';

type ExportResult = 'synced' | 'retrying' | 'setup-required';

export function getSheetSyncKey(): string {
  const key = String(process.env.SARA_SHEET_SYNC_KEY || '').trim();
  return key.length >= 32 ? key : '';
}

function sign(key: string, message: string): string {
  return createHmac('sha256', key).update(message).digest('base64url');
}

function validProof(proof: unknown, expected: string): boolean {
  return typeof proof === 'string' && /^[A-Za-z0-9_-]{43}$/.test(proof) &&
    timingSafeEqual(Buffer.from(proof), Buffer.from(expected));
}

async function scriptRequest(url: URL, signal: AbortSignal, body?: string) {
  let response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    body,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    redirect: 'manual',
    signal,
  });

  if (response.status === 302 || response.status === 303) {
    const location = response.headers.get('location');
    if (!location) return null;
    const output = new URL(location, url);
    if (output.origin !== 'https://script.googleusercontent.com' ||
        output.pathname !== '/macros/echo' || output.username || output.password) return null;
    response = await fetch(output, { redirect: 'error', signal });
  }

  if (response.status === 429 || response.status >= 500) throw new Error('Apps Script is unavailable');
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) return null;
  return await response.json() as Record<string, unknown> | null;
}

export async function syncSheetSnapshot(
  state: WorkspaceState,
  version: number,
  key: string
): Promise<ExportResult> {
  if (!key || !state.spreadsheetId) return 'setup-required';

  try {
    const signal = AbortSignal.timeout(18_000);
    const challenge = randomUUID();
    const readinessUrl = new URL(SCRIPT_URL);
    readinessUrl.searchParams.set('saraSyncChallenge', challenge);
    const readiness = await scriptRequest(readinessUrl, signal);
    const expectedProof = sign(key, `${PROTOCOL}|ready|${challenge}|${state.spreadsheetId}`);
    if (readiness?.protocol !== PROTOCOL || !validProof(readiness.proof, expectedProof)) {
      return 'setup-required';
    }

    const payload = JSON.stringify({
      protocol: PROTOCOL,
      issuedAt: Date.now(),
      spreadsheetId: state.spreadsheetId,
      version,
      tabs: buildAllTabPayloads(state.rows).map(({ range, values }) => ({
        title: range.slice(1, -4),
        values,
      })),
    });
    const receipt = await scriptRequest(new URL(SCRIPT_URL), signal, JSON.stringify({
      payload,
      signature: sign(key, payload),
    }));
    return receipt?.ok === true && receipt.version === version ? 'synced' : 'retrying';
  } catch {
    return 'retrying';
  }
}
