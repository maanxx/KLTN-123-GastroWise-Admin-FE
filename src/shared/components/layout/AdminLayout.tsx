'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  Utensils,
  LogOut,
  Bell,
  Search,
  BookOpen,
  Sparkles,
  MessageSquare,
  ShieldAlert,
  ArrowLeft,
  Route,
  Mail,
  Loader2,
  ClipboardCheck,
} from 'lucide-react';

import { AiCopilot } from '@/shared/components/ui/AiCopilot';
import { apiClient } from '@/shared/lib/axios';
import {
  AdminPortalUser,
  AUTH_UNAUTHORIZED_EVENT,
  canAccessAdminRoute,
  clearAuthStorage,
  getStoredAccessToken,
  isAdminRole,
  isAllowedPortalRole,
  isSuperAdminRole,
  setAuthSession,
} from '@/shared/lib/auth';

interface AdminAuthContextValue {
  currentUser: AdminPortalUser | null;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isOwner: boolean;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue>({
  currentUser: null,
  isSuperAdmin: false,
  isAdmin: false,
  isOwner: false,
  logout: async () => {},
});

export function useAdminAuth(): AdminAuthContextValue {
  return useContext(AdminAuthContext);
}

interface SidebarMenuItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  isAi?: boolean;
  adminOnly?: boolean;
}

const sidebarMenus: SidebarMenuItem[] = [
  { name: 'Tổng quan (Dashboard)', href: '/', icon: LayoutDashboard },
  { name: 'Quản lý Nhà hàng', href: '/restaurants', icon: Utensils },
  { name: 'Quản lý Thực đơn', href: '/menu', icon: BookOpen },
  { name: 'Chất lượng dữ liệu & Duyệt quán', href: '/data-quality', icon: ClipboardCheck, adminOnly: true },
  { name: 'Quản lý Lộ trình AI', href: '/itineraries', icon: Route, isAi: true, adminOnly: true },
  { name: 'Quản lý Đánh giá', href: '/reviews', icon: MessageSquare },
  { name: 'Quản lý Liên hệ', href: '/contacts', icon: Mail, adminOnly: true },
  { name: 'AI Trợ lý (Insights)', href: '/ai-insights', icon: Sparkles, isAi: true },
  { name: 'Quản lý Người dùng', href: '/users', icon: Users, adminOnly: true },
];

type AuthStatus =
  | 'checking'
  | 'authorized'
  | 'role_forbidden'
  | 'route_forbidden'
  | 'unauthenticated';

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const isLoginRoute = pathname === '/login';

  const [currentUser, setCurrentUser] = useState<AdminPortalUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>(
    isLoginRoute ? 'authorized' : 'checking',
  );
  const verifiedTokenRef = useRef<string | null>(null);

  const handleLogout = async () => {
    try {
      if (getStoredAccessToken()) {
        await apiClient.post('/auth/logout');
      }
    } catch {
      // Best-effort token revocation; always clear local session fail-closed
    } finally {
      verifiedTokenRef.current = null;
      clearAuthStorage();
      setCurrentUser(null);
      setAuthStatus('unauthenticated');
      router.replace('/login');
    }
  };

  useEffect(() => {
    const onUnauthorized = () => {
      verifiedTokenRef.current = null;
      clearAuthStorage();
      setCurrentUser(null);
      setAuthStatus('unauthenticated');
      if (pathname !== '/login') {
        router.replace('/login');
      }
    };

    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, [pathname, router]);

  useEffect(() => {
    if (isLoginRoute) {
      return;
    }

    let active = true;

    const verifySessionAndRoute = async () => {
      const token = getStoredAccessToken();
      if (!token) {
        verifiedTokenRef.current = null;
        clearAuthStorage();
        if (active) {
          setCurrentUser(null);
          setAuthStatus('unauthenticated');
          router.replace('/login');
        }
        return;
      }

      // If this token was already verified in-memory via GET /auth/profile during
      // this page lifecycle, re-evaluate route RBAC cleanly without flickering.
      if (verifiedTokenRef.current === token && currentUser) {
        if (!isAllowedPortalRole(currentUser.role)) {
          if (active) setAuthStatus('role_forbidden');
          return;
        }
        if (!canAccessAdminRoute(pathname, currentUser.role)) {
          if (active) setAuthStatus('route_forbidden');
          return;
        }
        if (active) setAuthStatus('authorized');
        return;
      }

      if (active) {
        setAuthStatus('checking');
      }

      try {
        const res = await apiClient.get('/auth/profile');
        const profile = res.data as AdminPortalUser | undefined;
        if (!active) return;

        if (!profile) {
          verifiedTokenRef.current = null;
          clearAuthStorage();
          setCurrentUser(null);
          setAuthStatus('unauthenticated');
          router.replace('/login');
          return;
        }

        verifiedTokenRef.current = token;
        setCurrentUser(profile);

        if (!isAllowedPortalRole(profile.role)) {
          setAuthStatus('role_forbidden');
          return;
        }

        setAuthSession(token, profile);

        if (!canAccessAdminRoute(pathname, profile.role)) {
          setAuthStatus('route_forbidden');
          return;
        }

        setAuthStatus('authorized');
      } catch {
        verifiedTokenRef.current = null;
        clearAuthStorage();
        if (active) {
          setCurrentUser(null);
          setAuthStatus('unauthenticated');
          router.replace('/login');
        }
      }
    };

    verifySessionAndRoute();

    return () => {
      active = false;
    };
  }, [isLoginRoute, pathname, router, currentUser]);

  if (isLoginRoute) {
    return <>{children}</>;
  }

  if (authStatus === 'checking' || authStatus === 'unauthenticated') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-slate-700">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600 mb-3" />
        <p className="text-sm font-medium">
          {authStatus === 'unauthenticated'
            ? 'Đang chuyển hướng tới trang đăng nhập...'
            : 'Đang xác thực phiên quản trị...'}
        </p>
      </div>
    );
  }

  if (authStatus === 'role_forbidden' || authStatus === 'route_forbidden') {
    const isRouteOnly = authStatus === 'route_forbidden';
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6 text-white">
        <div className="max-w-md w-full bg-slate-800 rounded-3xl p-8 border border-slate-700 shadow-2xl text-center space-y-5">
          <div className="w-16 h-16 bg-rose-500/20 border border-rose-500/30 text-rose-500 rounded-2xl flex items-center justify-center mx-auto shadow-lg">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-rose-400 bg-rose-500/10 px-3 py-1 rounded-full border border-rose-500/20">
              403 Forbidden - {isRouteOnly ? 'Admin Role Required' : 'Unauthorized Access'}
            </span>
            <h2 className="text-2xl font-bold font-heading text-white mt-3">
              Truy Cập Bị Từ Chối!
            </h2>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              {isRouteOnly ? (
                <>
                  Tài khoản <b>{currentUser?.email || 'của bạn'}</b> (vai trò{' '}
                  <span className="text-amber-400 font-bold">{currentUser?.role}</span>) không có
                  quyền truy cập trang quản trị hệ thống <code className="text-slate-200">{pathname}</code>.
                  Mục này chỉ dành riêng cho <b>Quản trị viên (Admin)</b>.
                </>
              ) : (
                <>
                  Tài khoản <b>{currentUser?.email || 'của bạn'}</b> có vai trò{' '}
                  <span className="text-amber-400 font-bold">
                    {currentUser?.role || 'user'}
                  </span>
                  . Khu vực Dashboard này chỉ dành riêng cho{' '}
                  <b>Quản trị viên (Super Admin / Admin)</b> và{' '}
                  <b>Chủ nhà hàng (Owner)</b>.
                </>
              )}
            </p>
          </div>

          <div className="pt-2 space-y-3">
            {isRouteOnly && (
              <Link
                href="/"
                className="flex items-center justify-center gap-2 w-full py-3 px-4 bg-primary-600 hover:bg-primary-700 text-white font-bold rounded-xl shadow-lg transition-colors text-sm"
              >
                <ArrowLeft className="w-4 h-4" /> Quay về Dashboard chính
              </Link>
            )}
            <button
              onClick={handleLogout}
              className="flex items-center justify-center gap-2 w-full py-3 px-4 bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold rounded-xl transition-colors text-sm cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-rose-400" /> Đăng xuất & Đổi tài khoản
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isSuperAdmin = isSuperAdminRole(currentUser?.role);
  const isAdmin = isAdminRole(currentUser?.role);
  const isOwner = currentUser?.role === 'owner';
  const visibleMenus = sidebarMenus.filter((item) => isAdmin || !item.adminOnly);

  return (
    <AdminAuthContext.Provider
      value={{ currentUser, isSuperAdmin, isAdmin, isOwner, logout: handleLogout }}
    >
      <div className="flex h-screen bg-slate-50 overflow-hidden">
        {/* Sidebar */}
        <aside className="w-64 bg-white border-r border-slate-200 flex flex-col transition-all">
          {/* Logo */}
          <div className="h-16 flex items-center px-6 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="bg-primary-500 p-1.5 rounded-lg">
                <Utensils className="h-5 w-5 text-white" />
              </div>
              <span className="font-heading font-bold text-xl text-slate-900">
                Gastro<span className="text-primary-600">Admin</span>
              </span>
            </div>
          </div>

          {/* Menu (filtered by authoritative backend role) */}
          <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
            {visibleMenus.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors font-medium text-sm justify-between
                    ${
                      isActive
                        ? 'bg-primary-50 text-primary-700'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    } ${item.isAi ? 'bg-indigo-50/50 hover:bg-indigo-50 text-indigo-700' : ''}`}
                >
                  <div className="flex items-center gap-3">
                    <item.icon
                      className={`h-5 w-5 ${
                        isActive
                          ? 'text-primary-600'
                          : item.isAi
                            ? 'text-indigo-600'
                            : 'text-slate-400'
                      }`}
                    />
                    {item.name}
                  </div>
                  {item.isAi && (
                    <span className="text-[10px] uppercase font-bold bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded animate-pulse">
                      New
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Logout */}
          <div className="p-4 border-t border-slate-100">
            <button
              onClick={handleLogout}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-sm font-medium text-rose-600 rounded-xl hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <LogOut className="h-5 w-5" />
              Đăng xuất
            </button>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col h-screen overflow-hidden">
          {/* Topbar */}
          <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 shrink-0 z-10">
            <div className="flex items-center bg-slate-100 px-3 py-1.5 rounded-full w-96 focus-within:ring-2 focus-within:ring-primary-500/20 focus-within:border-primary-300 transition-all border border-transparent">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Tìm kiếm nhà hàng, người dùng..."
                className="bg-transparent border-none focus:outline-none text-sm ml-2 w-full text-slate-700"
              />
            </div>

            <div className="flex items-center gap-4">
              <button
                type="button"
                aria-label="Thông báo"
                className="relative p-2 text-slate-400 hover:bg-slate-50 rounded-full transition-colors"
              >
                <Bell className="h-5 w-5" />
                <span className="absolute top-1.5 right-2 h-2 w-2 rounded-full bg-rose-500"></span>
              </button>
              <div className="h-8 w-px bg-slate-200"></div>
              <div className="flex items-center gap-3">
                <div className="text-right hidden md:block">
                  <p className="text-sm font-bold text-slate-700 leading-none">
                    {currentUser?.fullName ||
                      currentUser?.firstName ||
                      currentUser?.username ||
                      currentUser?.email ||
                      'Admin'}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {isSuperAdmin
                      ? 'Super Admin'
                      : isAdmin
                        ? 'Quản trị viên (Admin)'
                        : 'Chủ Nhà Hàng (Owner)'}
                  </p>
                </div>
                <div className="h-9 w-9 rounded-full bg-primary-100 flex items-center justify-center border-2 border-white shadow-sm text-primary-700 font-bold uppercase">
                  {(
                    currentUser?.firstName ||
                    currentUser?.username ||
                    currentUser?.email ||
                    'A'
                  ).charAt(0)}
                </div>
              </div>
            </div>
          </header>

          {/* Page Content */}
          <main className="flex-1 overflow-y-auto p-6 relative">{children}</main>
        </div>

        {/* Global AI Assistant */}
        <AiCopilot />
      </div>
    </AdminAuthContext.Provider>
  );
}
