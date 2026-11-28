import { useCallback, useEffect, useRef } from 'react';
import { getSocket } from '@/lib/socket';
import { roomsApi } from '@/lib/api';
import { useServerStore } from '@/store/serverStore';
import { useUiStore } from '@/store/uiStore';
import { rmsLevel, vadDecision } from '@/lib/voice';

type Peer = { pc: RTCPeerConnection; audio: HTMLAudioElement; queued: RTCIceCandidateInit[] };

// ponytail: mesh P2P, switch to an SFU if channels need >8
/** One RTCPeerConnection per peer; only the newcomer offers. Mounted once (ChatLayout) so voice survives navigation. */
export function useVoiceChannel(userId?: string) {
  const peers = useRef(new Map<string, Peer>());
  const stream = useRef<MediaStream | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const vadTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const ice = useRef<RTCIceServer[]>([]);
  const speaking = useRef(false);
  const lastAbove = useRef(0);
  const joining = useRef<string | null>(null);
  const forced = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Screen share uses its own RTCPeerConnection per viewer (sharer -> viewer), so audio peers never renegotiate.
  const screenOut = useRef(new Map<string, RTCPeerConnection>()); // sharer side: viewer id -> pc
  const screenIn = useRef<{ pc: RTCPeerConnection; from: string; queued: RTCIceCandidateInit[] } | null>(null);
  const screenSrc = useRef<MediaStream | null>(null);
  const sharePending = useRef(false);

  const S = () => useServerStore.getState();
  const emit = (e: string, d?: unknown) => getSocket().emit(e, d);

  const closeScreenIn = useCallback(() => {
    screenIn.current?.pc.close();
    screenIn.current = null;
    if (S().screenStream || S().screenFrom) S().set({ screenStream: null, screenFrom: null });
  }, []);
  const stopShare = useCallback((notify = true) => {
    sharePending.current = false;
    screenOut.current.forEach((pc, id) => { pc.close(); if (notify) emit('voice-signal', { to: id, data: { kind: 'screen', type: 'stop' } }); });
    screenOut.current.clear();
    const src = screenSrc.current;
    screenSrc.current = null;
    src?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    if (src || S().sharing) { S().set({ sharing: false }); if (notify) emit('voice-screen', { sharing: false }); }
  }, []);

  const closePeer = useCallback((id: string) => {
    screenOut.current.get(id)?.close();
    screenOut.current.delete(id);
    if (screenIn.current?.from === id) closeScreenIn();
    const p = peers.current.get(id);
    if (!p) return;
    p.pc.close();
    p.audio.srcObject = null;
    peers.current.delete(id);
  }, [closeScreenIn]);
  const closeAllPeers = useCallback(() => [...peers.current.keys()].forEach(closePeer), [closePeer]);

  const applyAudio = useCallback(() => {
    const { deafened, volumes, speakerId } = S();
    peers.current.forEach((p, id) => {
      p.audio.muted = deafened;
      p.audio.volume = volumes[id] ?? 1;
      if (speakerId && (p.audio as any).setSinkId) (p.audio as any).setSinkId(speakerId).catch(() => {});
    });
  }, []);

  const makePeer = useCallback((id: string) => {
    closePeer(id);
    const pc = new RTCPeerConnection({ iceServers: ice.current });
    const audio = new Audio();
    audio.autoplay = true;
    const peer: Peer = { pc, audio, queued: [] };
    peers.current.set(id, peer);
    stream.current?.getTracks().forEach((t) => pc.addTrack(t, stream.current!));
    pc.onicecandidate = (ev) => ev.candidate && emit('voice-signal', { to: id, data: { type: 'candidate', candidate: ev.candidate.toJSON() } });
    pc.ontrack = (ev) => { audio.srcObject = ev.streams[0] ?? new MediaStream([ev.track]); audio.play().catch(() => {}); applyAudio(); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') closePeer(id); };
    applyAudio();
    return peer;
  }, [closePeer, applyAudio]);

  const offerTo = useCallback(async (id: string) => {
    const { pc } = makePeer(id);
    await pc.setLocalDescription(await pc.createOffer());
    emit('voice-signal', { to: id, data: { type: 'offer', sdp: pc.localDescription!.sdp } });
  }, [makePeer]);

  const shareTo = useCallback(async (id: string) => {
    const src = screenSrc.current;
    if (!src) return;
    screenOut.current.get(id)?.close();
    const pc = new RTCPeerConnection({ iceServers: ice.current });
    screenOut.current.set(id, pc);
    src.getTracks().forEach((t) => pc.addTrack(t, src));
    pc.getSenders().forEach((s) => {
      if (s.track?.kind !== 'video') return;
      const p = s.getParameters();
      p.encodings = [{ ...(p.encodings?.[0] ?? {}), maxBitrate: 2_500_000 }]; // mesh: this is paid once per viewer
      s.setParameters(p).catch(() => {});
    });
    pc.onicecandidate = (ev) => ev.candidate && emit('voice-signal', { to: id, data: { kind: 'screen', type: 'candidate', candidate: ev.candidate.toJSON() } });
    await pc.setLocalDescription(await pc.createOffer());
    emit('voice-signal', { to: id, data: { kind: 'screen', type: 'offer', sdp: pc.localDescription!.sdp } });
  }, []);

  const startShare = useCallback(async () => {
    const st = S();
    if (!st.voiceChannelId || st.sharing || sharePending.current) return;
    const others = (st.voice[st.voiceChannelId] ?? []).filter((o) => o.user.id !== userId);
    if (others.some((o) => o.screen)) { useUiStore.getState().showToast('Đã có người đang chia sẻ màn hình trong kênh này.', 'info'); return; }
    try {
      const src = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: st.shareAudio });
      src.getVideoTracks().forEach((t) => { (t as any).contentHint = 'detail'; t.onended = () => stopShare(); });
      screenSrc.current = src;
      sharePending.current = true; // an `error` frame shortly after means someone else got there first
      setTimeout(() => { sharePending.current = false; }, 1500);
      S().set({ sharing: true });
      emit('voice-screen', { sharing: true });
      if (st.shareAudio && !src.getAudioTracks().length) useUiStore.getState().showToast('Không có âm thanh được chia sẻ (hãy chọn "Chia sẻ âm thanh" trong hộp thoại, chỉ Chrome/Edge hỗ trợ).', 'info');
      others.forEach((o) => shareTo(o.user.id).catch((e) => console.error('[screen] offer', e)));
    } catch (e: any) {
      if (e?.name !== 'NotAllowedError') useUiStore.getState().showToast('Không thể chia sẻ màn hình: ' + (e?.message || e), 'error');
    }
  }, [userId, shareTo, stopShare]);

  // Mic gate: muted/deafened/server-muted/VAD all decide track.enabled and the speaking ring.
  const tick = useCallback(() => {
    const st = S();
    const me = userId ? (st.voice[st.voiceChannelId ?? '']?.find((o) => o.user.id === userId)) : undefined;
    const allowed = !st.muted && !st.deafened && !me?.server_muted;
    const an = analyser.current;
    let level = 0;
    if (an) { const b = new Uint8Array(an.fftSize); an.getByteTimeDomainData(b); level = rmsLevel(b); }
    const r = vadDecision({ level, threshold: st.vadThreshold, allowed, prevSpeaking: speaking.current, lastAbove: lastAbove.current, now: Date.now() });
    lastAbove.current = r.lastAbove;
    stream.current?.getAudioTracks().forEach((t) => (t.enabled = r.speaking));
    if (r.speaking !== speaking.current) {
      speaking.current = r.speaking;
      if (userId) st.setSpeaking(userId, r.speaking);
      emit('voice-speaking', { speaking: r.speaking });
    }
  }, [userId]);

  const teardown = useCallback(() => {
    if (forced.current) clearTimeout(forced.current);
    joining.current = null;
    stopShare(false);
    closeScreenIn();
    if (vadTimer.current) clearInterval(vadTimer.current);
    vadTimer.current = null;
    closeAllPeers();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    ctx.current?.close().catch(() => {});
    ctx.current = null;
    analyser.current = null;
    speaking.current = false;
    if (userId) S().setSpeaking(userId, false);
    S().set({ voiceChannelId: null });
  }, [closeAllPeers, closeScreenIn, stopShare, userId]);

  const leave = useCallback(() => {
    if (S().voiceChannelId || joining.current) emit('voice-leave', {});
    teardown();
  }, [teardown]);

  const join = useCallback(async (channelId: string) => {
    if (joining.current === channelId || S().voiceChannelId === channelId) return;
    const wasIn = !!S().voiceChannelId;
    if (wasIn) { stopShare(false); closeAllPeers(); } // server leaves the old channel for us
    joining.current = channelId;
    try {
      if (!stream.current) {
        const { micId } = S();
        stream.current = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(micId ? { deviceId: { exact: micId } } : {}) },
        });
        const ac = (ctx.current = new AudioContext());
        const an = ac.createAnalyser();
        an.fftSize = 1024;
        ac.createMediaStreamSource(stream.current).connect(an);
        analyser.current = an;
        vadTimer.current = setInterval(tick, 50);
      }
      if (!ice.current.length) ice.current = await roomsApi.getIceServers().catch(() => [{ urls: 'stun:stun.l.google.com:19302' }]);
      emit('voice-join', { channelId });
    } catch (e: any) {
      useUiStore.getState().showToast('Không thể truy cập micro: ' + (e?.message || e), 'error');
      teardown();
    }
  }, [closeAllPeers, stopShare, teardown, tick]);

  // ---- socket events ----
  useEffect(() => {
    if (!userId) return;
    const socket = getSocket();
    const toast = useUiStore.getState().showToast;
    const on: Record<string, (d: any) => void> = {
      'voice-joined': (p) => {
        if (forced.current) clearTimeout(forced.current);
        forced.current = null;
        joining.current = null;
        closeAllPeers();
        S().set({ voiceChannelId: p.channelId });
        (p.peers as { userId: string }[]).forEach((x) => x.userId !== userId && offerTo(x.userId).catch((e) => console.error('[voice] offer', e)));
        const { muted, deafened } = S();
        emit('voice-state', { muted, deafened });
      },
      'voice-signal': async ({ from, data }) => {
        if (!S().voiceChannelId) return;
        try {
          if (data.kind === 'screen') {
            if (data.type === 'offer') {
              closeScreenIn();
              const pc = new RTCPeerConnection({ iceServers: ice.current });
              const cur = (screenIn.current = { pc, from, queued: [] as RTCIceCandidateInit[] });
              pc.onicecandidate = (ev) => ev.candidate && emit('voice-signal', { to: from, data: { kind: 'screen', type: 'candidate', candidate: ev.candidate.toJSON() } });
              pc.ontrack = (ev) => S().set({ screenStream: ev.streams[0] ?? new MediaStream([ev.track]), screenFrom: from });
              await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
              await pc.setLocalDescription(await pc.createAnswer());
              emit('voice-signal', { to: from, data: { kind: 'screen', type: 'answer', sdp: pc.localDescription!.sdp } });
              for (const c of cur.queued.splice(0)) await pc.addIceCandidate(c).catch(() => {});
            } else if (data.type === 'answer') {
              await screenOut.current.get(from)?.setRemoteDescription({ type: 'answer', sdp: data.sdp });
            } else if (data.type === 'stop') {
              if (screenIn.current?.from === from) closeScreenIn();
            } else if (data.type === 'candidate') {
              const out = screenOut.current.get(from);
              const inn = screenIn.current?.from === from ? screenIn.current : null;
              if (out?.remoteDescription) await out.addIceCandidate(data.candidate).catch(() => {});
              else if (inn?.pc.remoteDescription) await inn.pc.addIceCandidate(data.candidate).catch(() => {});
              else if (inn) inn.queued.push(data.candidate);
            }
            return;
          }
          if (data.type === 'offer') {
            const { pc, queued } = makePeer(from);
            await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
            await pc.setLocalDescription(await pc.createAnswer());
            emit('voice-signal', { to: from, data: { type: 'answer', sdp: pc.localDescription!.sdp } });
            for (const c of queued.splice(0)) await pc.addIceCandidate(c).catch(() => {});
          } else {
            const p = peers.current.get(from);
            if (!p) return;
            if (data.type === 'answer') {
              await p.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
              for (const c of p.queued.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
            } else if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate).catch(() => {});
            else p.queued.push(data.candidate);
          }
        } catch (e) { console.error('[voice] signal', e); }
      },
      'voice-user-left': (p) => { if (p.channelId === S().voiceChannelId) closePeer(p.userId); },
      'voice-user-joined': (p) => {
        // a late joiner gets the running screen share; delay so its voice-joined is processed before our offer arrives
        if (p.channelId === S().voiceChannelId && p.user?.id !== userId && screenSrc.current) setTimeout(() => shareTo(p.user.id).catch(() => {}), 600);
      },
      'voice-speaking': (p) => S().setSpeaking(p.userId, !!p.speaking),
      'voice-forced-move': (p) => {
        // Server already moved us and sends the new peers: rebuild the mesh as the newcomer.
        stopShare(false);
        closeAllPeers();
        S().set({ voiceChannelId: p.channelId });
        (p.peers as { userId: string }[] | undefined)?.forEach((x) => x.userId !== userId && offerTo(x.userId).catch((e) => console.error('[voice] offer', e)));
        toast('Bạn đã được chuyển sang kênh khác.', 'info');
      },
      'voice-kicked': () => { teardown(); toast('Bạn đã bị đuổi khỏi kênh thoại.', 'info'); },
      error: () => {
        if (joining.current) teardown();
        else if (sharePending.current) { stopShare(false); useUiStore.getState().showToast('Đã có người đang chia sẻ màn hình trong kênh này.', 'info'); }
      },
      disconnect: () => teardown(),
    };
    Object.entries(on).forEach(([e, h]) => socket.on(e, h));
    return () => Object.entries(on).forEach(([e, h]) => socket.off(e, h));
  }, [userId, closeAllPeers, closePeer, closeScreenIn, makePeer, offerTo, shareTo, stopShare, teardown]);

  // ---- mute/deafen -> server; volume/speaker/deafen -> audio elements ----
  useEffect(() => useServerStore.subscribe((s, p) => {
    if (s.voiceChannelId && (s.muted !== p.muted || s.deafened !== p.deafened)) emit('voice-state', { muted: s.muted, deafened: s.deafened });
    if (s.deafened !== p.deafened || s.volumes !== p.volumes || s.speakerId !== p.speakerId) applyAudio();
  }), [applyAudio]);

  // ---- leave on unload / unmount ----
  useEffect(() => {
    const bye = () => leave();
    window.addEventListener('beforeunload', bye);
    return () => { window.removeEventListener('beforeunload', bye); leave(); };
  }, [leave]);

  return { join, leave, startShare, stopShare: () => stopShare() };
}
