import axios, { AxiosInstance } from 'axios';
import {
  AUTH_UNAUTHORIZED_EVENT,
  clearAuthStorage,
  getStoredAccessToken,
} from './auth';

export const DEFAULT_API_GATEWAY_URL = 'http://localhost:8080/api/v1';

export function getApiGatewayBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured && configured.length > 0) {
    return configured.replace(/\/+$/, '');
  }
  return DEFAULT_API_GATEWAY_URL;
}

const createGatewayClient = (): AxiosInstance =>
  axios.create({
    baseURL: getApiGatewayBaseUrl(),
    timeout: 15000,
    headers: {
      'Content-Type': 'application/json',
    },
  });

const setupInterceptors = (client: AxiosInstance) => {
  client.interceptors.request.use(
    (config) => {
      const token = getStoredAccessToken();
      if (token) {
        config.headers = config.headers ?? {};
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    },
    (error) => Promise.reject(error),
  );

  client.interceptors.response.use(
    (response) => response,
    (error) => {
      const status = error?.response?.status;
      const requestUrl = String(error?.config?.url || '');
      const isLoginRequest = requestUrl.includes('/auth/login');

      if (status === 401 && !isLoginRequest && typeof window !== 'undefined') {
        clearAuthStorage();
        window.dispatchEvent(new CustomEvent(AUTH_UNAUTHORIZED_EVENT));
        if (window.location.pathname !== '/login') {
          window.location.replace('/login');
        }
      }

      return Promise.reject(error);
    },
  );
};

// All Admin HTTP requests route through the single Nginx API Gateway (/api/v1)
export const apiClient = createGatewayClient();
setupInterceptors(apiClient);

// Backward-compatible aliases sharing the exact same Gateway client & interceptors
export const authClient = apiClient;
export const restaurantClient = apiClient;
