/** Câu báo lỗi khi đăng nhập Google quay về không thành công. */
export function getLoginErrorMessage(params: URLSearchParams): string | null {
  const error = params.get('error');
  if (!error) return null;
  const rawReason = params.get('reason') ?? '';
  const reason = /^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(rawReason) ? rawReason : error.replace(/[^A-Za-z]/g, '').slice(0, 40);

  if (reason === 'InvalidCheck' || reason === 'invalid_grant') {
    return 'Phiên đăng nhập Google đã hết hạn hoặc được mở ở trình duyệt khác. Bấm Google để thử lại.';
  }
  if (reason === 'OAuthCallbackError' || reason === 'AccessDenied') return 'Đăng nhập Google đã bị hủy. Bấm Google để thử lại.';
  if (reason === 'invalid_client') return 'Máy chủ đang dùng sai mã bí mật Google (invalid_client). Tạm thời hãy đăng nhập bằng email.';
  return `Chưa đăng nhập được bằng Google (mã lỗi: ${reason}). Thử lại hoặc dùng email.`;
}
