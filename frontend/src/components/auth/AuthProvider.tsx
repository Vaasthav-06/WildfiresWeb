"use client";

import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { api } from "@/lib/constants";

interface User {
  id: number;
  email: string;
  role: string;
  full_name?: string;
  is_active: boolean;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  isAuthenticated: boolean;
  hasRole: (role: string) => boolean;
  getHeaders: () => Record<string, string>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const storeTokens = useCallback((access: string, refresh?: string) => {
    localStorage.setItem("wf_token", access);
    if (refresh) localStorage.setItem("wf_refresh", refresh);
    setToken(access);
  }, []);

  const clearTokens = useCallback(() => {
    localStorage.removeItem("wf_token");
    localStorage.removeItem("wf_refresh");
    setToken(null);
    setUser(null);
  }, []);

  /** Swap the saved refresh token for new tokens. "rejected" = sign in again; "offline" = try later. */
  const refreshTokens = useCallback(async (): Promise<"ok" | "rejected" | "offline"> => {
    const refresh = localStorage.getItem("wf_refresh");
    if (!refresh) return "rejected";
    try {
      const r = await fetch(api("/api/v1/auth/refresh"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!r.ok) return r.status === 401 || r.status === 422 ? "rejected" : "offline";
      const data = await r.json();
      storeTokens(data.access_token, data.refresh_token);
      setUser(data.user);
      return "ok";
    } catch {
      return "offline";
    }
  }, [storeTokens]);

  useEffect(() => {
    const saved = localStorage.getItem("wf_token");
    if (!saved) {
      setIsLoading(false);
      return;
    }
    setToken(saved);
    (async () => {
      try {
        const r = await fetch(api("/api/v1/auth/me"), { headers: { Authorization: `Bearer ${saved}` } });
        if (r.ok) setUser(await r.json());
        else if (r.status === 401 && (await refreshTokens()) === "rejected") clearTokens();
      } catch {
        /* server unreachable: keep the saved tokens, try again on the next visit */
      } finally {
        setIsLoading(false);
      }
    })();
  }, [refreshTokens, clearTokens]);

  // Access tokens last 15 minutes: renew every 12 minutes while signed in.
  useEffect(() => {
    if (!user) return;
    const id = setInterval(() => { refreshTokens().then((r) => { if (r === "rejected") clearTokens(); }); }, 12 * 60 * 1000);
    return () => clearInterval(id);
  }, [user, refreshTokens, clearTokens]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await fetch(api("/api/v1/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error(typeof e.detail === "string" ? e.detail : "Login failed");
    }
    const data = await r.json();
    storeTokens(data.access_token, data.refresh_token);
    setUser(data.user);
  }, [storeTokens]);

  const logout = useCallback(() => {
    clearTokens();
  }, [clearTokens]);

  const hasRole = useCallback((role: string) => user?.role === role, [user]);

  const getHeaders = useCallback(
    (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {}),
    [token]
  );

  const value = useMemo(
    () => ({ user, token, isLoading, login, logout, isAuthenticated: !!user, hasRole, getHeaders }),
    [user, token, isLoading, login, logout, hasRole, getHeaders],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
