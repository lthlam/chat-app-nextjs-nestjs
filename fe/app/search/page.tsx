'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { usersApi, friendsApi } from '@/lib/api';
import { User } from '@/lib/api';
import { UserPlus, X } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Card } from '@astryxdesign/core/Card';
import { Banner } from '@astryxdesign/core/Banner';
import { Avatar } from '@/components/ui/Avatar';

export default function SearchPage() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isFriend, setIsFriend] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);

  const handleSearch = async (searchQuery: string) => {
    setQuery(searchQuery);
    if (!searchQuery.trim()) {
      setResults([]);
      return;
    }

    setIsLoading(true);
    try {
      const users = await usersApi.search(searchQuery);
      setResults(users);
    } catch (err: any) {
      setError(err.message || 'Tìm kiếm thất bại');
    } finally {
      setIsLoading(false);
    }
  };

  const selectUser = async (user: User) => {
    setSelectedUser(user);
    setError('');
    try {
      const { areFriends } = await friendsApi.checkFriend(user.id);
      setIsFriend(areFriends);
    } catch {
      setIsFriend(false);
    }
  };

  const handleAddFriend = async () => {
    if (!selectedUser) return;
    setIsRequesting(true);
    try {
      await friendsApi.sendRequest(selectedUser.id);
      setError('Đã gửi lời mời kết bạn!');
      setIsRequesting(false);
    } catch (err: any) {
      setError(err.message || 'Không thể gửi lời mời');
      setIsRequesting(false);
    }
  };

  return (
    <div className="min-h-screen bg-body p-4">
      <div className="max-w-4xl mx-auto flex flex-col gap-6">
        <div>
          <Button label="Đóng" tooltip="Đóng" variant="ghost" isIconOnly icon={<X size={20} />} onClick={() => router.back()} />
        </div>

        <TextInput
          label="Tìm kiếm"
          isLabelHidden
          startIcon="search"
          value={query}
          onChange={handleSearch}
          placeholder="Tìm kiếm theo tên người dùng hoặc email…"
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card padding={0}>
            <div className="p-4 border-b border-border">
              <h2 className="font-semibold text-primary">Kết quả ({results.length})</h2>
            </div>
            <div className="divide-y divide-border max-h-96 overflow-y-auto">
              {isLoading && <div className="p-4 text-secondary">Đang tìm…</div>}
              {results.length === 0 && !isLoading && <div className="p-4 text-secondary text-sm">Không tìm thấy người dùng</div>}
              {results.map((user) => (
                <button
                  key={user.id}
                  onClick={() => selectUser(user)}
                  className={`w-full text-left p-4 hover:bg-surface transition ${selectedUser?.id === user.id ? 'bg-surface' : ''}`}
                >
                  <p className="font-medium text-primary">{user.username}</p>
                  <p className="text-sm text-secondary">{user.email}</p>
                </button>
              ))}
            </div>
          </Card>

          {selectedUser && (
            <div className="lg:col-span-2">
              <Card padding={6}>
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col items-center gap-2 text-center">
                    <Avatar src={selectedUser.avatar_url} name={selectedUser.username} size={96} />
                    <h1 className="text-2xl font-semibold text-primary">{selectedUser.username}</h1>
                    <p className="text-secondary">{selectedUser.email}</p>
                    {selectedUser.status && (
                      <p className={`text-sm ${selectedUser.status === 'online' ? 'text-success' : 'text-secondary'}`}>
                        {selectedUser.status}
                      </p>
                    )}
                  </div>

                  {error && <Banner status="info" title={error} />}

                  {isFriend ? (
                    <p className="text-center font-medium text-success">Đã là bạn bè</p>
                  ) : (
                    <Button
                      label={isRequesting ? 'Đang gửi…' : 'Kết bạn'}
                      variant="primary"
                      icon={<UserPlus size={18} />}
                      isLoading={isRequesting}
                      onClick={handleAddFriend}
                      width="100%"
                    />
                  )}
                </div>
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
