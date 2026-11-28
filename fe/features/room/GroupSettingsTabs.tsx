'use client';

import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Button } from '@astryxdesign/core/Button';
import { Badge } from '@astryxdesign/core/Badge';
import { Fingerprint } from '@/components/ui/Fingerprint';
import { Save, UserPlus, UserCheck, Trash2 } from 'lucide-react';
import { User } from '@/lib/api';
import { useChatStore } from '@/store/chatStore';
import { Avatar } from '@/components/ui/Avatar';

export function GroupSettingsInfoTab({
  newGroupName,
  setNewGroupName,
  isSavingGroupInfo,
  handleUpdateGroupInfo,
}: any) {
  return (
    <div className="space-y-4">
      <TextInput label="Tên nhóm mới" width="100%" value={newGroupName} onChange={(v) => setNewGroupName(v)} placeholder="Nhập tên nhóm" />

      <div>
        <p className="text-xs text-secondary ">Bấm nút bút ở avatar để đổi ảnh nhóm. JPG/PNG, tối đa 5MB.</p>
      </div>

      <Button
        variant="primary"
        width="100%"
        icon={<Save size={16} />}
        label={isSavingGroupInfo ? 'Đang lưu…' : 'Lưu thay đổi'}
        isDisabled={isSavingGroupInfo || !newGroupName.trim()}
        onClick={handleUpdateGroupInfo}
      />
    </div>
  );
}

export function GroupMembersTab({ members, ownerId, user, friendIds, pendingFriendIds, handleSendFriendRequest }: any) {
  const setSelectedUserProfileUser = useChatStore(s => s.setSelectedUserProfileUser);

  if (members.length === 0) return <div className="text-center text-secondary text-sm py-4">Không có thành viên</div>;
  return (
    <>
      {members.map((member: User) => (
        <div key={member.id} className="flex items-center justify-between py-3 border-b border-border last:border-0">
          <button 
            type="button"
            className={`flex items-center text-left gap-3 flex-1 min-w-0 ${String(member.id) !== String(user?.id) ? 'hover:opacity-80 transition group/member focus:outline-none focus:ring-2 focus:ring-accent rounded-lg' : 'cursor-default'}`}
            onClick={() => String(member.id) !== String(user?.id) && setSelectedUserProfileUser(member)}
          >
            <Avatar 
              src={member.avatar_url} 
              name={member.username} 
              size="sm" 
            />
            <div className="flex-1 min-w-0">
              <p className="flex items-center gap-2 truncate text-sm font-medium text-primary group-hover/member:text-accent transition-colors">
                <span className="truncate">{member.username}</span>
                {String(member.id) === String(ownerId) && <Badge variant="purple" label="Chủ nhóm" />}
              </p>
              <p className="text-xs text-secondary ">{member.status || 'offline'}</p>
            </div>
          </button>
          <Fingerprint userId={member.id} />
          {String(member.id) !== String(user?.id) && !friendIds.has(String(member.id)) && !pendingFriendIds.has(String(member.id)) && (
            <IconButton variant="ghost" size="sm" label="Kết bạn" tooltip="Kết bạn" icon={<UserPlus size={16} />} onClick={() => handleSendFriendRequest(member.id, member.username)} />
          )}
          {String(member.id) !== String(user?.id) && (friendIds.has(String(member.id)) || pendingFriendIds.has(String(member.id))) && (
            <span title="Đã là bạn bè" className="p-1.5 text-success"><UserCheck className="w-4 h-4" /></span>
          )}
        </div>
      ))}
    </>
  );
}

export function GroupAddTab({ friends, handleAddMember }: any) {
  if (friends.length === 0) return <div className="text-center text-secondary text-sm py-4">Tất cả bạn bè đã trong nhóm</div>;
  return (
    <>
      {friends.map((friend: User) => (
        <div key={friend.id} className="flex items-center justify-between py-3 border-b border-border last:border-0">
          <div className="flex items-center gap-3 flex-1">
            <Avatar 
              src={friend.avatar_url} 
              name={friend.username} 
              size="sm" 
            />
            <div className="flex-1 min-w-0">
              <p className="truncate text-sm font-medium text-primary ">{friend.username}</p>
              <p className="text-xs text-secondary ">{friend.status || 'offline'}</p>
            </div>
          </div>
          <IconButton variant="ghost" size="sm" label="Thêm thành viên" tooltip="Thêm thành viên" icon={<UserPlus size={16} />} onClick={() => handleAddMember(friend.id)} />
        </div>
      ))}
    </>
  );
}

export function GroupRemoveTab({ isOwner, members, ownerId, user, handleRemoveMember }: any) {
  if (!isOwner) return <div className="text-center text-secondary text-sm py-4">Chỉ owner mới có quyền xóa thành viên.</div>;
  if (members.length <= 1) return <div className="text-center text-secondary text-sm py-4">Không có thành viên nào để xóa.</div>;
  
  return (
    <>
      {members.map((member: User) => (
        <div key={member.id} className="flex items-center justify-between py-3 border-b border-border last:border-0">
          <div className="flex items-center gap-3 flex-1">
            <Avatar 
              src={member.avatar_url} 
              name={member.username} 
              size="sm" 
            />
            <div className="flex-1 min-w-0">
              <p className="flex items-center gap-2 truncate text-sm font-medium text-primary ">
                <span className="truncate">{member.username}</span>
                {String(member.id) === String(ownerId) && <Badge variant="purple" label="Chủ nhóm" />}
              </p>
              <p className="text-xs text-secondary ">{member.status || 'offline'}</p>
            </div>
          </div>
          {String(member.id) !== String(user?.id) && (
            <IconButton variant="ghost" size="sm" label="Xóa thành viên" tooltip="Xóa thành viên" icon={<Trash2 size={16} />} onClick={() => handleRemoveMember(member.id)} />
          )}
        </div>
      ))}
    </>
  );
}
