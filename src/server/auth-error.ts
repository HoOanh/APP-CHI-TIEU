import { AsyncLocalStorage } from 'node:async_hooks';

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;

const SAFE_CODE = /^[A-Za-z][A-Za-z0-9_]{1,40}$/;

/**
 * Auth.js gom mọi lỗi máy chủ thành "Configuration". Hàm này lấy mã lỗi gốc (vd. `invalid_client`,
 * `InvalidCheck`, `ETIMEDOUT`), chỉ nhận dạng mã, không bao giờ trả nội dung thông báo ra ngoài.
 */
export function getAuthErrorReason(error: unknown): string {
  let reason = 'Unknown';
  let current: unknown = error;
  for (let depth = 0; depth < 6; depth += 1) {
    const record = asRecord(current);
    if (!record) break;
    if (record.type === 'InvalidCheck') return 'InvalidCheck';
    for (const candidate of [record.error, record.code, record.type, record.name]) {
      if (typeof candidate === 'string' && SAFE_CODE.test(candidate)) {
        reason = candidate;
        break;
      }
    }
    const cause = asRecord(record.cause);
    // Auth.js bọc lỗi gốc trong `cause.err`.
    current = cause?.err ?? cause;
  }
  return reason;
}

const storage = new AsyncLocalStorage<{ reason?: string }>();

export function recordAuthError(error: unknown): void {
  const store = storage.getStore();
  if (store) store.reason = getAuthErrorReason(error);
}

/** Thêm `reason` vào địa chỉ trang lỗi để trang đăng nhập nói được nguyên nhân. */
export async function withAuthErrorReason(run: () => Promise<Response>): Promise<Response> {
  const store: { reason?: string } = {};
  const response = await storage.run(store, run);
  const location = response.headers.get('location');
  if (!store.reason || !location) return response;
  const url = new URL(location);
  if (url.searchParams.get('error') !== 'Configuration') return response;
  url.searchParams.set('reason', store.reason);
  const headers = new Headers(response.headers);
  headers.set('location', url.toString());
  return new Response(null, { status: response.status, headers });
}
