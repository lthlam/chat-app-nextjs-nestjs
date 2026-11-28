'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { usersApi } from '@/lib/api';
import { Pencil, X } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Card } from '@astryxdesign/core/Card';
import { Banner } from '@astryxdesign/core/Banner';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Avatar } from '@/components/ui/Avatar';

export default function ProfilePage() {
  const router = useRouter();
  const { user, setUser } = useAuthStore();
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [selectedAvatarName, setSelectedAvatarName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [tab, setTab] = useState<'profile' | 'password'>('profile');

  useEffect(() => {
    if (user) {
      setUsername(user.username);
      setAvatarUrl(user.avatar_url || '');
    }
  }, [user]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setIsLoading(true);

    try {
      const updated = await usersApi.updateProfile(user!.id, {
        username,
        avatar_url: avatarUrl,
      });
      setUser(updated);
      setSuccess('Đã cập nhật hồ sơ!');
      alert('Cập nhật hồ sơ thành công');
    } catch (err: any) {
      setError(err.message || 'Cập nhật thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp');
      return;
    }

    setIsLoading(true);

    try {
      await usersApi.changePassword(user!.id, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Đã đổi mật khẩu!');
      alert('Đổi mật khẩu thành công');
    } catch (err: any) {
      setError(err.message || 'Đổi mật khẩu thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setError('Ảnh quá lớn (tối đa 5MB)');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setAvatarUrl(reader.result as string);
      setSelectedAvatarName(file.name);
    };
    reader.readAsDataURL(file);
  };

  if (!user) return null;

  return (
    <div className="min-h-screen bg-body py-8 px-4">
      <div className="max-w-md mx-auto">
        <Card padding={0}>
          <div className="flex justify-between items-center p-4 border-b border-border">
            <h1 className="text-lg font-semibold text-primary">Hồ sơ</h1>
            <Button label="Đóng" tooltip="Đóng" variant="ghost" isIconOnly icon={<X size={18} />} onClick={() => router.back()} />
          </div>

          <div className="flex flex-col gap-4 p-6">
            <SegmentedControl label="Tab hồ sơ" value={tab} onChange={(v) => setTab(v as 'profile' | 'password')} layout="fill">
              <SegmentedControlItem value="profile" label="Hồ sơ" />
              <SegmentedControlItem value="password" label="Đổi mật khẩu" />
            </SegmentedControl>

            {error && <Banner status="error" title={error} />}
            {success && <Banner status="success" title={success} />}

            {tab === 'profile' && (
              <>
                <div className="flex justify-center">
                  <div className="relative">
                    <Avatar src={avatarUrl} name={username} size={96} />
                    <input id="profile-avatar-upload" type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                    <label
                      htmlFor="profile-avatar-upload"
                      className="absolute bottom-0 right-0 inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-primary shadow-sm transition hover:bg-surface cursor-pointer"
                      title="Chọn ảnh đại diện"
                    >
                      <Pencil className="h-4 w-4" />
                    </label>
                  </div>
                </div>

                <form onSubmit={handleUpdateProfile} className="flex flex-col gap-4">
                  <TextInput label="Tên người dùng" value={username} onChange={setUsername} />
                  <div>
                    <p className="text-xs text-secondary">JPG/PNG, tối đa 5MB.</p>
                    {selectedAvatarName && <p className="mt-2 text-xs font-medium text-success">Da chon anh: {selectedAvatarName}</p>}
                  </div>
                  <Button type="submit" variant="primary" width="100%" isLoading={isLoading} label={isLoading ? 'Đang lưu…' : 'Lưu thay đổi'} />
                </form>
              </>
            )}

            {tab === 'password' && (
              <form onSubmit={handleChangePassword} className="flex flex-col gap-4">
                <TextInput label="Mật khẩu hiện tại" type="password" isRequired value={currentPassword} onChange={setCurrentPassword} />
                <TextInput label="Mật khẩu mới" type="password" isRequired value={newPassword} onChange={setNewPassword} />
                <TextInput label="Xác nhận mật khẩu" type="password" isRequired value={confirmPassword} onChange={setConfirmPassword} />
                <Button type="submit" variant="primary" width="100%" isLoading={isLoading} label={isLoading ? 'Changing…' : 'Change Password'} />
              </form>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
