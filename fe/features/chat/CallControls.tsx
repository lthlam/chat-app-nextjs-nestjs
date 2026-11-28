import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';

interface CallControlsProps {
  callType: string;
  isMuted: boolean;
  isVideoOff: boolean;
  toggleMute: () => void;
  toggleVideo: () => void;
  stopCall: (emit: boolean) => void;
}

export function CallControls({
  callType, isMuted, isVideoOff, toggleMute, toggleVideo, stopCall
}: CallControlsProps) {
  return (
    <div className="absolute bottom-8 flex flex-wrap items-center justify-center gap-4 sm:gap-6 z-20 px-6 py-4 bg-on-light/40 backdrop-blur-xl rounded-3xl border border-on-dark/10 max-w-[95%]">
      <button
        aria-label={isMuted ? "Bật mic" : "Tắt mic"}
        onClick={toggleMute}
        className={`p-4 sm:p-5 rounded-full transition active:scale-90 ${
          isMuted ? 'bg-error hover:bg-error text-on-accent' : 'bg-on-dark/10 hover:bg-on-dark/20 text-on-accent'
        }`}
      >
        {isMuted ? <MicOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Mic className="w-5 h-5 sm:w-6 sm:h-6" />}
      </button>

      {callType === 'video' && (
        <button
          aria-label={isVideoOff ? "Bật camera" : "Tắt camera"}
          onClick={toggleVideo}
          className={`p-4 sm:p-5 rounded-full transition active:scale-90 ${
            isVideoOff ? 'bg-error hover:bg-error text-on-accent' : 'bg-on-dark/10 hover:bg-on-dark/20 text-on-accent'
          }`}
        >
          {isVideoOff ? <VideoOff className="w-5 h-5 sm:w-6 sm:h-6" /> : <Video className="w-5 h-5 sm:w-6 sm:h-6" />}
        </button>
      )}
      
      <button
        aria-label="Kết thúc cuộc gọi"
        onClick={() => stopCall(true)}
        className="p-5 sm:p-6 rounded-full bg-error hover:bg-error/90 text-on-accent transition shadow-xl hover:scale-110 active:scale-90"
      >
        <PhoneOff className="w-6 h-6 sm:w-7 sm:h-7" />
      </button>
    </div>
  );
}
