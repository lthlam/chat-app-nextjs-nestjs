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

export default function RegisterPage() {
  const router = useRouter();
  const { setUser, setToken } = useAuthStore();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp');
      return;
    }

    if (!/^[a-z0-9]+$/.test(username)) {
      setError('Tên người dùng chỉ được chứa chữ thường và số');
      return;
    }

    setIsLoading(true);

    try {
      const response = await authApi.register(username, email, password);
      useChatStore.getState().reset();
      useUiStore.getState().reset();
      setUser(response.user);
      setToken(response.access_token);
      router.push('/chat');
    } catch (err: any) {
      setError(err.message || 'Đăng ký thất bại');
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
        <form onSubmit={handleRegister} className="flex flex-col gap-4">
          <h1 className="text-center text-2xl font-semibold text-primary">Tạo tài khoản</h1>
          {error && <Banner status="error" title={error} />}
          <TextInput
            label="Tên người dùng"
            htmlName="username"
            type="text"
            isRequired
            value={username}
            onChange={setUsername}
            placeholder="tenban"
            autoComplete="username"
          />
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
            autoComplete="new-password"
          />
          <TextInput
            label="Xác nhận mật khẩu"
            htmlName="confirmPassword"
            type="password"
            isRequired
            value={confirmPassword}
            onChange={setConfirmPassword}
            placeholder="••••••••"
            autoComplete="new-password"
          />
          <Button
            type="submit"
            variant="primary"
            label={isLoading ? 'Đang tạo tài khoản…' : 'Đăng ký'}
            isLoading={isLoading}
            width="100%"
          />
          <p className="text-center text-sm text-secondary">
            Đã có tài khoản?{' '}
            <Link href="/auth/login" className="font-medium text-accent hover:underline">
              Đăng nhập
            </Link>
          </p>
        </form>
      </Card>
    </div>
  );
}
