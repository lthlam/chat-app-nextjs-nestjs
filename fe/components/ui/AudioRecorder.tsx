'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Mic, Square, Trash2, Send } from 'lucide-react';
import { Button } from '@astryxdesign/core/Button';
import { messagesApi } from '@/lib/api';
import { getSocket } from '@/lib/socket';

interface AudioRecorderProps {
  roomId: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export function AudioRecorder({ roomId, onSuccess, onCancel }: AudioRecorderProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [duration, setDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const onSuccessRef = useRef(onSuccess);
  const onCancelRef = useRef(onCancel);
  useEffect(() => { onSuccessRef.current = onSuccess; }, [onSuccess]);
  useEffect(() => { onCancelRef.current = onCancel; }, [onCancel]);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
      mediaRecorderRef.current = recorder;
      
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        setAudioBlob(blob);
      };

      recorder.start();
      setIsRecording(true);
      setDuration(0);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => setDuration(prev => prev + 1), 1000);
    } catch (err) {
      console.error('Mic access denied', err);
      onCancelRef.current();
    }
  }, []);

  useEffect(() => {
    // Note: No auto-start. Wait for user to click button.
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [startRecording]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
    }
    setIsRecording(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const handleSend = async () => {
    if (!audioBlob) return;
    try {
      const { voiceUrl } = await messagesApi.uploadVoice(audioBlob);
      const socket = getSocket();
      socket.emit('send-message', {
        roomId,
        content: voiceUrl,
        type: 'voice'
      });
      onSuccessRef.current();
    } catch (err) {
      console.error('Voice send failed', err);
    }
  };

  const formatTime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex items-center gap-2 p-2 bg-card rounded-lg border border-border">
      {!audioBlob ? (
        <>
          {isRecording && (
            <Button label="Dừng ghi âm" isIconOnly variant="destructive" icon={<Square size={16} />} onClick={stopRecording} />
          )}
          {!isRecording && !audioBlob && (
            <Button label="Bắt đầu ghi âm" isIconOnly variant="primary" icon={<Mic size={16} />} onClick={startRecording} />
          )}
          <span aria-live="polite" className="text-xs font-mono font-semibold text-secondary">
            {isRecording ? `Ghi âm… ${formatTime(duration)}` : 'Đang chuẩn bị…'}
          </span>
          <span className="ml-auto">
            <Button label="Hủy ghi âm" isIconOnly variant="ghost" icon={<Trash2 size={16} />} onClick={onCancel} />
          </span>
        </>
      ) : (
        <>
          <span className="text-xs font-semibold text-success">Sẵn sàng ({formatTime(duration)})</span>
          <Button label="Xóa bản ghi" isIconOnly variant="ghost" icon={<Trash2 size={16} />} onClick={() => setAudioBlob(null)} />
          <span className="ml-auto flex items-center gap-2">
            <Button label="Gửi" variant="primary" size="sm" icon={<Send size={14} />} onClick={handleSend} />
            <Button label="Hủy" variant="ghost" size="sm" onClick={onCancel} />
          </span>
        </>
      )}
    </div>
  );
}
