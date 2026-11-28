'use client';

import { useState, useEffect } from 'react';
import { useAuthStore } from '@/store/authStore';
import { usersApi } from '@/lib/api';
import { Pencil } from 'lucide-react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Banner } from '@astryxdesign/core/Banner';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Avatar } from '@/components/ui/Avatar';

interface MyProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function MyProfileModal({ isOpen, onClose }: MyProfileModalProps) {
  const user = useAuthStore(s => s.user);
  const setUser = useAuthStore(s => s.setUser);
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [, setSelectedAvatarName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [tab, setTab] = useState<'profile' | 'password'>('profile');

  useEffect(() => {
    if (user && isOpen) {
      setUsername(user.username);
      setAvatarUrl(user.avatar_url || '');
      setError('');
      setSuccess('');
    }
  }, [user, isOpen]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!/^[a-z0-9]+$/.test(username)) {
      setError('Tên người dùng chỉ được chứa chữ thường và số (không khoảng cách, không dấu)');
      return;
    }

    setIsLoading(true);

    try {
      const updated = await usersApi.updateProfile(user.id, {
        username,
        avatar_url: avatarUrl,
      });
      setUser(updated);
      setSuccess('Cập nhật hồ sơ thành công');
    } catch (err: any) {
      setError(err.message || 'Cập nhật thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError('');
    setSuccess('');

    if (newPassword !== confirmPassword) {
      setError('Mật khẩu không khớp');
      return;
    }

    setIsLoading(true);

    try {
      await usersApi.changePassword(user.id, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Đổi mật khẩu thành công');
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

  return (
    <Dialog isOpen={isOpen && !!user} onOpenChange={(o) => { if (!o) onClose(); }} width={440} purpose="form">
      <DialogHeader title="Hồ sơ cá nhân" onOpenChange={(o) => { if (!o) onClose(); }} />
      {user && (
        <div className="flex flex-col gap-4 pt-4 overflow-y-auto">
          <SegmentedControl label="Tab hồ sơ" value={tab} onChange={(v) => setTab(v as 'profile' | 'password')} layout="fill">
            <SegmentedControlItem value="profile" label="Thông tin" />
            <SegmentedControlItem value="password" label="Mật khẩu" />
          </SegmentedControl>

          {error && <Banner status="error" title={error} />}
          {success && <Banner status="success" title={success} />}

          {tab === 'profile' ? (
            <div className="flex flex-col gap-4">
              <div className="flex justify-center">
                <div className="relative">
                  <Avatar src={avatarUrl} name={username} size={96} />
                  <input
                    id="profile-modal-avatar-upload"
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                  <label
                    htmlFor="profile-modal-avatar-upload"
                    title="Chọn ảnh đại diện"
                    className="absolute bottom-0 right-0 inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-primary shadow-sm transition hover:bg-surface cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </label>
                </div>
              </div>

              <form onSubmit={handleUpdateProfile} className="flex flex-col gap-4">
                <TextInput label="Tên người dùng" value={username} onChange={setUsername} />
                <TextInput label="Email" type="email" value={user.email} isReadOnly />
                <Button type="submit" variant="primary" width="100%" isLoading={isLoading} label={isLoading ? 'Đang lưu…' : 'Lưu thay đổi'} />
              </form>
            </div>
          ) : (
            <form onSubmit={handleChangePassword} className="flex flex-col gap-4">
              <TextInput label="Mật khẩu hiện tại" type="password" isRequired value={currentPassword} onChange={setCurrentPassword} />
              <TextInput label="Mật khẩu mới" type="password" isRequired value={newPassword} onChange={setNewPassword} />
              <TextInput label="Xác nhận mật khẩu mới" type="password" isRequired value={confirmPassword} onChange={setConfirmPassword} />
              <Button type="submit" variant="primary" width="100%" isLoading={isLoading} label={isLoading ? 'Đang đổi…' : 'Đổi mật khẩu'} />
            </form>
          )}
        </div>
      )}
    </Dialog>
  );
}
