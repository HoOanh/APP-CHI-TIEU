import test from 'node:test';
import assert from 'node:assert/strict';
import { getLoginErrorMessage } from '../src/features/auth/login-error.ts';
import { getAuthErrorReason, recordAuthError, withAuthErrorReason } from '../src/server/auth-error.ts';

const wrap = (err: unknown) => Object.assign(new Error('bọc'), { type: 'CallbackRouteError', cause: { err, provider: 'google' } });

test('getAuthErrorReason lấy mã lỗi gốc, không lộ nội dung thông báo', () => {
  assert.equal(getAuthErrorReason(wrap(Object.assign(new Error('x'), { error: 'invalid_client' }))), 'invalid_client');
  assert.equal(getAuthErrorReason(wrap(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'ETIMEDOUT' }) }))), 'ETIMEDOUT');
  assert.equal(getAuthErrorReason(Object.assign(new Error('pkce'), { type: 'InvalidCheck' })), 'InvalidCheck');
  assert.equal(getAuthErrorReason({ error: 'mật khẩu là abc' }), 'Unknown');
});

test('withAuthErrorReason chỉ thêm mã vào trang lỗi Configuration và giữ cookie', async () => {
  const redirect = (error: string) => async () => {
    recordAuthError(wrap({ error: 'invalid_client' }));
    return new Response(null, { status: 302, headers: { location: `https://app.test/login?error=${error}`, 'set-cookie': 'a=1' } });
  };
  const response = await withAuthErrorReason(redirect('Configuration'));
  assert.equal(response.headers.get('location'), 'https://app.test/login?error=Configuration&reason=invalid_client');
  assert.equal(response.headers.get('set-cookie'), 'a=1');
  assert.equal((await withAuthErrorReason(redirect('AccessDenied'))).headers.get('location'), 'https://app.test/login?error=AccessDenied');
});

test('getLoginErrorMessage nói rõ nguyên nhân và không in chuỗi lạ', () => {
  assert.equal(getLoginErrorMessage(new URLSearchParams()), null);
  assert.match(getLoginErrorMessage(new URLSearchParams('error=Configuration&reason=InvalidCheck')) ?? '', /hết hạn/);
  assert.match(getLoginErrorMessage(new URLSearchParams('error=Configuration&reason=invalid_client')) ?? '', /invalid_client/);
  assert.doesNotMatch(getLoginErrorMessage(new URLSearchParams('error=Configuration&reason=<b>x')) ?? '', /<b>/);
});
