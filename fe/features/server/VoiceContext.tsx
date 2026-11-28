'use client';
import { createContext, useContext } from 'react';

export const VoiceCtx = createContext<{ join: (channelId: string) => void; leave: () => void; startShare: () => void; stopShare: () => void }>({ join: () => {}, leave: () => {}, startShare: () => {}, stopShare: () => {} });
export const useVoice = () => useContext(VoiceCtx);
