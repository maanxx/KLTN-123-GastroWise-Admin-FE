'use client';

import React, { useEffect, useState } from 'react';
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
import { apiClient, getApiGatewayBaseUrl } from '@/shared/lib/axios';
import {
  clearAuthStorage,
  extractApiErrorMessage,
  getStoredAccessToken,
  isAllowedPortalRole,
  setAuthSession,
} from '@/shared/lib/auth';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await apiClient.post('/auth/login', {
        email: trimmedEmail,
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
      router.replace('/');
    } catch (error) {
      clearAuthStorage();
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 401) {
        setErrorMessage('Email hoặc mật khẩu không chính xác.');
      } else {
        setErrorMessage(
          extractApiErrorMessage(
            error,
            'Không thể kết nối tới API Gateway để đăng nhập.',
          ),
        );
      }
    } finally {
      setIsSubmitting(false);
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
          <p className="text-xs text-slate-400 mt-1.5 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Cổng Quản Trị & Đối Tác Nhà Hàng (Super Admin / Admin / Owner)
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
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
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-login-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@gastrowise.local"
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary-500/25 focus:border-primary-500 transition-colors"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-login-password"
              className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5"
            >
              Mật Khẩu
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu (tối thiểu 6 ký tự)"
                className="w-full pl-10 pr-11 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary-500/25 focus:border-primary-500 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 px-4 bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white font-bold text-sm rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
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

          <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-400 text-center">
            Gateway: <code className="text-slate-600">{getApiGatewayBaseUrl()}</code>
          </div>
        </form>
      </div>
    </div>
  );
}
