import React, { useEffect, useRef } from 'react';

interface RollingTranscriptProps {
    text: string;
    isActive?: boolean;
}

const RollingTranscript: React.FC<RollingTranscriptProps> = ({ text, isActive = true }) => {
    const containerRef = useRef<HTMLDivElement>(null);

    // Auto-scroll to the end when text updates
    useEffect(() => {
        if (containerRef.current) {
            containerRef.current.scrollTop = containerRef.current.scrollHeight;
        }
    }, [text]);

    return (
        <div className="no-drag mx-3 my-2 rounded-2xl border border-white/10 bg-black/15 px-3 py-2">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'animate-pulse bg-emerald-400' : 'bg-slate-500'}`} />
                Interviewer
            </div>
            <div
                ref={containerRef}
                className="max-h-[60px] select-text overflow-y-auto break-words text-[14px] leading-5 text-slate-100"
            >
                {text || <span className="text-slate-400">Waiting for speech…</span>}
            </div>
        </div>
    );
};

export default RollingTranscript;
