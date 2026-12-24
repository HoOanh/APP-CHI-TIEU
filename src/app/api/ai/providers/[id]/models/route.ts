import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { getCurrentUser } from '@/server/current-user';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id: rawId } = await context.params;
  const providerId = Number(rawId);
  if (!Number.isInteger(providerId) || providerId <= 0) return NextResponse.json({ error: 'Provider không hợp lệ.' }, { status: 400 });
  try {
    const body: unknown = await request.json();
    if (
      !isRecord(body) ||
      !Array.isArray(body.models) ||
      body.models.length > 200 ||
      (body.models.length < 1 && (!Array.isArray(body.remove_model_ids) || body.remove_model_ids.length < 1))
    ) {
      return NextResponse.json({ error: 'Chọn từ 1 đến 200 model.' }, { status: 400 });
    }
    const db = await getDb();
    const provider = await db.execute({ sql: 'SELECT id FROM ai_providers WHERE id = ? AND user_id = ?', args: [providerId, user.id] });
    if (!provider.rows[0]) return NextResponse.json({ error: 'Không tìm thấy provider.' }, { status: 404 });
    const models = body.models.flatMap((raw, index) => {
      if (!isRecord(raw) || typeof raw.model_id !== 'string' || !raw.model_id.trim()) return [];
      return [{ modelId: raw.model_id.trim(), label: typeof raw.label === 'string' ? raw.label.trim() : '', position: index }];
    });
    const removeModelIds = Array.isArray(body.remove_model_ids)
      ? body.remove_model_ids
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
    if (!models.length && !removeModelIds.length) {
      return NextResponse.json({ error: 'Không có model hợp lệ.' }, { status: 400 });
    }

    const statements: Array<{ sql: string; args: Array<string | number> }> = models.map((model) => ({
      sql: `INSERT INTO ai_models (user_id, provider_id, model_id, label, position)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(provider_id, model_id) DO UPDATE SET
              label = excluded.label, enabled = 1, position = excluded.position`,
      args: [user.id, providerId, model.modelId, model.label, model.position],
    }));

    for (const removedId of removeModelIds) {
      statements.push({
        sql: "UPDATE ai_providers SET default_model_id = '' WHERE id = ? AND user_id = ? AND default_model_id = ?",
        args: [providerId, user.id, removedId],
      });
      statements.push({
        sql: 'DELETE FROM ai_models WHERE user_id = ? AND provider_id = ? AND model_id = ?',
        args: [user.id, providerId, removedId],
      });
    }

    await db.batch(statements, 'write');
    return NextResponse.json({ success: true, count: models.length, removed: removeModelIds.length });
  } catch (error) {
    console.error('[ai-provider-models]', error);
    return NextResponse.json({ error: 'Không thể lưu model.' }, { status: 500 });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
