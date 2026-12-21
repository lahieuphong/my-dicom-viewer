'use client';

import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loading } from '@/components/ui/loading';
import { DEMO_ACCOUNT, useAuth } from '@/features/auth';
import { AppFooter, AppHeader } from '@/platform/ui';

type LoginResponse = { username?: string; message?: string };

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState<string>(DEMO_ACCOUNT.username);
  const [password, setPassword] = useState<string>(DEMO_ACCOUNT.password);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data: LoginResponse = await response.json().catch(() => ({}));

      if (response.ok && data.username) {
        // The overlay stays up until /studies replaces this page.
        login(data.username);
        return;
      }
      toast.error(data.message ?? 'Đăng nhập thất bại');
    } catch {
      toast.error('Không kết nối được máy chủ, vui lòng thử lại');
    }
    setSubmitting(false);
  };

  return (
    <div className="flex flex-col h-screen">
      <AppHeader
        showBackButton
        showLogo
        showStudyUID={false}
        showSupport={false}
        showSecurity={false}
        showUserMenu
      />

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 md:px-12 py-8 sm:py-12">
        {submitting && <Loading fullScreen message="Đang đăng nhập..." />}

        <Card className="w-full max-w-sm sm:max-w-md md:max-w-lg border border-gray-200 dark:border-zinc-700 shadow-xl">
          <CardHeader className="pt-6 pb-4 px-4 sm:px-6">
            <CardTitle className="text-xl sm:text-2xl font-semibold text-center">
              Đăng nhập
            </CardTitle>
            <CardDescription className="text-center text-sm sm:text-base">
              Vui lòng nhập thông tin để tiếp tục
            </CardDescription>
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-4 px-4 sm:px-6 py-2">
              <div className="space-y-1">
                <Label htmlFor="username">Tên đăng nhập</Label>
                <Input
                  id="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                  autoComplete="username"
                  placeholder="Nhập tên đăng nhập..."
                  className="h-10 sm:h-12"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="password">Mật khẩu</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Nhập mật khẩu..."
                    className="h-10 sm:h-12 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((shown) => !shown)}
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-zinc-400"
                    tabIndex={-1}
                  >
                    <i className={showPassword ? 'fas fa-eye-slash' : 'fas fa-eye'} />
                  </button>
                </div>
              </div>
            </CardContent>

            <CardFooter className="px-4 sm:px-6 pt-4 pb-6">
              <Button
                type="submit"
                className="w-full h-10 sm:h-12 text-sm sm:text-base"
                disabled={submitting}
              >
                Đăng nhập
              </Button>
            </CardFooter>
          </form>
        </Card>
      </main>

      <AppFooter />
    </div>
  );
}
