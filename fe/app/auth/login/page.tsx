'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Card } from '@astryxdesign/core/Card';
import { Banner } from '@astryxdesign/core/Banner';
import { useAuthStore } from '@/store/authStore';
import { authApi } from '@/lib/api';
import { useChatStore } from '@/store/chatStore';
import { useUiStore } from '@/store/uiStore';
import { ThemeToggle } from '@/components/ui/ThemeToggle';

export default function LoginPage() {
  const router = useRouter();
  const { setUser, setToken } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const response = await authApi.login(email, password);
      useChatStore.getState().reset();
      useUiStore.getState().reset();
      setUser(response.user);
      setToken(response.access_token);
      router.push('/chat');
    } catch (err: any) {
      setError(err.message || 'Đăng nhập thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-body p-4">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <Card maxWidth={420} width="100%" padding={6}>
        <form onSubmit={handleLogin} className="flex flex-col gap-4">
          <h1 className="text-center text-2xl font-semibold text-primary">Đăng nhập</h1>
          {error && <Banner status="error" title={error} />}
          <TextInput
            label="Địa chỉ email"
            htmlName="email"
            type="email"
            isRequired
            value={email}
            onChange={setEmail}
            placeholder="ban@example.com"
            autoComplete="email"
          />
          <TextInput
            label="Mật khẩu"
            htmlName="password"
            type="password"
            isRequired
            value={password}
            onChange={setPassword}
            placeholder="••••••••"
            autoComplete="current-password"
          />
          <Button
            type="submit"
            variant="primary"
            label={isLoading ? 'Đang đăng nhập…' : 'Đăng nhập'}
            isLoading={isLoading}
            width="100%"
          />
          <p className="text-center text-sm text-secondary">
            Chưa có tài khoản?{' '}
            <Link href="/auth/register" className="font-medium text-accent hover:underline">
              Đăng ký
            </Link>
          </p>
        </form>
      </Card>
    </div>
  );
}
