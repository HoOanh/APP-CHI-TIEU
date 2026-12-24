import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/server/current-user';
import { DEFAULT_GEMINI_MODELS } from '@/features/ai/ai-defaults';
import {
  discoverSystemGeminiModels,
  getUserAiPreferences,
  isRecord,
  saveUserAiPreferences,
} from '@/features/ai/ai-provider';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const preferences = await getUserAiPreferences(user.id);
  return NextResponse.json({ preferences, defaultSystemModels: DEFAULT_GEMINI_MODELS });
}

export async function PATCH(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return NextResponse.json({ error: 'Dữ liệu cấu hình không hợp lệ.' }, { status: 400 });
    }
    const fallbackToSystem = typeof body.fallbackToSystem === 'boolean' ? body.fallbackToSystem : undefined;
    const systemModels = Array.isArray(body.systemModels)
      ? body.systemModels
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item, index, list) => item.length > 0 && list.indexOf(item) === index)
          .slice(0, 10)
      : undefined;

    if (systemModels !== undefined && systemModels.length === 0) {
      return NextResponse.json({ error: 'Cần ít nhất 1 model trong danh sách.' }, { status: 400 });
    }

    const preferences = await saveUserAiPreferences(user.id, {
      ...(fallbackToSystem !== undefined ? { fallbackToSystem } : {}),
      ...(systemModels !== undefined ? { systemModels } : {}),
    });
    return NextResponse.json({ preferences });
  } catch (error) {
    console.error('[ai-preferences-patch]', error);
    const message = error instanceof Error ? error.message : 'Không thể lưu cấu hình fallback.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const models = await discoverSystemGeminiModels(user.id);
    return NextResponse.json({ models });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không thể tải danh sách model Gemini.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
