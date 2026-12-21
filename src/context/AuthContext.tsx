'use client';

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

const USERNAME_KEY = 'username';

interface AuthContextType {
  username: string | null;
  login: (username: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [username, setUsername] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    setUsername(localStorage.getItem(USERNAME_KEY));
  }, []);

  const login = (name: string) => {
    localStorage.setItem(USERNAME_KEY, name);
    setUsername(name);
    toast.success('Đăng nhập thành công 🎉');
    router.replace('/studies');
  };

  const logout = () => {
    localStorage.removeItem(USERNAME_KEY);
    setUsername(null);
    toast.success('Đăng xuất thành công');

    // A full navigation clears module-level study/series caches so metadata
    // from the previous user cannot remain available in the same browser tab.
    window.location.replace('/login');
  };

  return (
    <AuthContext.Provider value={{ username, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
