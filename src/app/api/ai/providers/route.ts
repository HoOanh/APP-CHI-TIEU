import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { getCurrentUser } from '@/server/current-user';
import { encryptSecret } from '@/server/secrets';
import {
  getProviderPresets,
  getUserAiPreferences,
  getUserProviders,
  normalizeProviderUrl,
} from '@/features/ai/ai-provider';
import { DEFAULT_GEMINI_MODELS } from '@/features/ai/ai-defaults';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const db = await getDb();
  const [legacy, providers, preferences] = await Promise.all([
    db.execute({
      sql: "SELECT 1 FROM user_settings WHERE user_id = ? AND key IN ('gemini_api_key', 'gemini_api_key_2') LIMIT 1",
      args: [user.id],
    }),
    getUserProviders(user.id),
    getUserAiPreferences(user.id),
  ]);
  const serverFallback = Boolean(process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY_2);
  return NextResponse.json({
    providers,
    presets: getProviderPresets(),
    fallbackAvailable: Boolean(legacy.rows.length || serverFallback),
    fallbackSource: legacy.rows.length ? 'account' : serverFallback ? 'server' : 'none',
    preferences,
    defaultSystemModels: DEFAULT_GEMINI_MODELS,
  });
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ.' }, { status: 400 });
  }
  if (!isRecord(body)) return NextResponse.json({ error: 'Dữ liệu provider không hợp lệ.' }, { status: 400 });

  const protocol = body.protocol;
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const baseUrl = typeof body.base_url === 'string' ? body.base_url : '';
  const apiKey = typeof body.api_key === 'string' ? body.api_key.trim() : '';
  if (!label || (protocol !== 'gemini' && protocol !== 'openai_compatible') || apiKey.length < 8) {
    return NextResponse.json({ error: 'Cần tên, giao thức hợp lệ và API key tối thiểu 8 ký tự.' }, { status: 400 });
  }

  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeProviderUrl(baseUrl, protocol);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Base URL không hợp lệ.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    const db = await getDb();
    const secretHint = `••••${apiKey.slice(-4)}`;
    const encrypted = encryptSecret(apiKey);
    const result = await db.execute({
      sql: `INSERT INTO ai_providers (user_id, label, protocol, base_url, secret_encrypted, secret_hint, enabled)
            VALUES (?, ?, ?, ?, ?, ?, 0)`,
      args: [user.id, label, protocol, normalizedUrl, encrypted, secretHint],
    });
    return NextResponse.json({ id: Number(result.lastInsertRowid), success: true }, { status: 201 });
  } catch (error) {
    console.error('[ai-providers-post]', error);
    const message = error instanceof Error ? error.message : 'Không thể lưu provider vào cơ sở dữ liệu.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
