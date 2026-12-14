'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Utensils,
} from 'lucide-react';
import { apiClient } from '@/shared/lib/axios';
import {
  clearAuthStorage,
  getStoredAccessToken,
  isAllowedPortalRole,
  setAuthSession,
} from '@/shared/lib/auth';
import {
  getLoginErrorMessage,
  hasLoginErrors,
  normalizeLoginEmail,
  validateLoginEmail,
  validateLoginForm,
  validateLoginPassword,
  type LoginFieldErrors,
} from '@/modules/auth/login-form';

const inputBaseClass =
  'w-full pl-10 py-2.5 bg-slate-50 border rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-colors disabled:opacity-60';

function inputStateClass(hasError: boolean): string {
  return hasError
    ? 'border-rose-300 focus:ring-rose-500/20 focus:border-rose-500'
    : 'border-slate-200 focus:ring-primary-500/25 focus:border-primary-500';
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const submittingRef = useRef(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;

    const verifyExistingSession = async () => {
      const token = getStoredAccessToken();
      if (!token) {
        if (active) setIsCheckingSession(false);
        return;
      }

      try {
        const res = await apiClient.get('/auth/profile');
        const profile = res.data;
        if (profile && isAllowedPortalRole(profile.role)) {
          setAuthSession(token, profile);
          router.replace('/');
          return;
        }
        clearAuthStorage();
      } catch {
        clearAuthStorage();
      } finally {
        if (active) setIsCheckingSession(false);
      }
    };

    verifyExistingSession();

    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // A ref, not state: a second Enter/click in the same tick must not send a
    // second request before React re-renders the disabled button.
    if (submittingRef.current) return;
    setErrorMessage(null);

    const errors = validateLoginForm({ email, password });
    setFieldErrors(errors);
    if (hasLoginErrors(errors)) {
      (errors.email ? emailInputRef : passwordInputRef).current?.focus();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    let signedIn = false;
    try {
      const res = await apiClient.post('/auth/login', {
        email: normalizeLoginEmail(email),
        password,
      });

      const accessToken: string | undefined =
        res.data?.accessToken || res.data?.token;
      const user = res.data?.user;

      if (!accessToken || !user) {
        clearAuthStorage();
        setErrorMessage(
          'Phản hồi đăng nhập từ máy chủ không hợp lệ. Vui lòng thử lại.',
        );
        return;
      }

      if (!isAllowedPortalRole(user.role)) {
        clearAuthStorage();
        setErrorMessage(
          `Tài khoản có vai trò "${user.role || 'user'}" không có quyền truy cập GastroWise Admin Portal (chỉ dành cho Super Admin, Admin hoặc Owner).`,
        );
        return;
      }

      setAuthSession(accessToken, user);
      signedIn = true;
      router.replace('/');
    } catch (error) {
      clearAuthStorage();
      setErrorMessage(getLoginErrorMessage(error));
    } finally {
      // After a successful sign-in the button stays in its loading state until
      // the dashboard replaces this page, so it cannot be submitted again.
      if (!signedIn) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  };

  if (isCheckingSession) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-6 text-white">
        <Loader2 className="w-8 h-8 animate-spin text-primary-400 mb-3" />
        <p className="text-sm text-slate-300 font-medium">
          Đang kiểm tra phiên đăng nhập...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-slate-900 text-white px-8 py-7 text-center border-b border-slate-800">
          <div className="w-12 h-12 rounded-2xl bg-primary-600 flex items-center justify-center mx-auto mb-3 shadow-lg">
            <Utensils className="w-6 h-6 text-white" />
          </div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight">
            Gastro<span className="text-primary-400">Admin</span>
          </h1>
          <p className="text-xs text-slate-400 mt-2 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            Cổng Quản Trị & Đối Tác Nhà Hàng
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          aria-busy={isSubmitting}
          className="p-8 space-y-5"
        >
          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="admin-login-email"
              className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5"
            >
              Email Quản Trị / Chủ Quán
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={emailInputRef}
                id="admin-login-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                aria-required="true"
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={
                  fieldErrors.email ? 'admin-login-email-error' : undefined
                }
                disabled={isSubmitting}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      email: validateLoginEmail(e.target.value),
                    }));
                  }
                }}
                placeholder="admin@gastrowise.local"
                className={`${inputBaseClass} pr-4 ${inputStateClass(Boolean(fieldErrors.email))}`}
              />
            </div>
            {fieldErrors.email && (
              <p
                id="admin-login-email-error"
                className="mt-1.5 text-xs font-medium text-rose-600"
              >
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="admin-login-password"
              className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5"
            >
              Mật Khẩu
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={passwordInputRef}
                id="admin-login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                aria-required="true"
                aria-invalid={fieldErrors.password ? true : undefined}
                aria-describedby={
                  fieldErrors.password ? 'admin-login-password-error' : undefined
                }
                disabled={isSubmitting}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      password: validateLoginPassword(e.target.value),
                    }));
                  }
                }}
                placeholder="Nhập mật khẩu (tối thiểu 6 ký tự)"
                className={`login-password-input ${inputBaseClass} pr-11 ${inputStateClass(Boolean(fieldErrors.password))}`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                aria-pressed={showPassword}
                aria-controls="admin-login-password"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 transition-colors cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            {fieldErrors.password && (
              <p
                id="admin-login-password-error"
                className="mt-1.5 text-xs font-medium text-rose-600"
              >
                {fieldErrors.password}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 px-4 bg-primary-600 hover:bg-primary-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold text-sm rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 focus-visible:ring-offset-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang xác thực...
              </>
            ) : (
              'Đăng nhập Admin Portal'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
