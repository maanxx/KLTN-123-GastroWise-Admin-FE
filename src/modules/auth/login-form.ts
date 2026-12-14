export interface LoginFormValues {
  email: string;
  password: string;
}

export interface LoginFieldErrors {
  email?: string;
  password?: string;
}

// Mirrors LoginDto in core-service (IsEmail, password MinLength 6): requests the
// backend would reject with a raw validation message are never sent.
export const LOGIN_PASSWORD_MIN_LENGTH = 6;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export const LOGIN_MESSAGES = {
  emailRequired: 'Vui lòng nhập email.',
  emailInvalid: 'Email không đúng định dạng (ví dụ: ten@gastrowise.vn).',
  passwordRequired: 'Vui lòng nhập mật khẩu.',
  passwordTooShort: `Mật khẩu phải có ít nhất ${LOGIN_PASSWORD_MIN_LENGTH} ký tự.`,
} as const;

export function normalizeLoginEmail(email: string): string {
  return email.trim();
}

export function validateLoginEmail(email: string): string | undefined {
  const value = normalizeLoginEmail(email);
  if (!value) return LOGIN_MESSAGES.emailRequired;
  if (!EMAIL_PATTERN.test(value)) return LOGIN_MESSAGES.emailInvalid;
  return undefined;
}

export function validateLoginPassword(password: string): string | undefined {
  if (!password) return LOGIN_MESSAGES.passwordRequired;
  if (password.length < LOGIN_PASSWORD_MIN_LENGTH) {
    return LOGIN_MESSAGES.passwordTooShort;
  }
  return undefined;
}

export function validateLoginForm(values: LoginFormValues): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const email = validateLoginEmail(values.email);
  const password = validateLoginPassword(values.password);
  if (email) errors.email = email;
  if (password) errors.password = password;
  return errors;
}

export function hasLoginErrors(errors: LoginFieldErrors): boolean {
  return Boolean(errors.email || errors.password);
}

export const LOGIN_ERROR_MESSAGES = {
  invalidCredentials: 'Email hoặc mật khẩu không chính xác.',
  tooManyAttempts:
    'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.',
  timeout: 'Máy chủ phản hồi quá lâu. Vui lòng thử lại.',
  network: 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.',
  fallback: 'Đăng nhập không thành công. Vui lòng thử lại.',
} as const;

interface LoginRequestError {
  code?: unknown;
  response?: { status?: unknown; data?: { message?: unknown } };
}

// Only server-provided messages are shown verbatim; transport errors (axios
// messages, URLs, request details) are replaced by fixed Vietnamese text.
export function getLoginErrorMessage(error: unknown): string {
  const err = (error ?? {}) as LoginRequestError;
  const response = err.response;
  if (!response) {
    return err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT'
      ? LOGIN_ERROR_MESSAGES.timeout
      : LOGIN_ERROR_MESSAGES.network;
  }
  if (response.status === 401) return LOGIN_ERROR_MESSAGES.invalidCredentials;
  if (response.status === 429) return LOGIN_ERROR_MESSAGES.tooManyAttempts;

  const message = response.data?.message;
  if (typeof message === 'string' && message.trim()) return message.trim();
  if (Array.isArray(message)) {
    const joined = message
      .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
      .join(', ');
    if (joined) return joined;
  }
  return LOGIN_ERROR_MESSAGES.fallback;
}
