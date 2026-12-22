'use client';

import { useState } from 'react';
import { Play } from 'lucide-react';

interface ThemeVideoCardProps {
    videoUrl: string;
    fallbackUrls?: string[];
    label: string;
}

export function ThemeVideoCard({ videoUrl, fallbackUrls = [], label }: ThemeVideoCardProps) {
    const [isPlaying, setIsPlaying] = useState(false);
    const [sourceIndex, setSourceIndex] = useState(0);

    const sources = [videoUrl, ...fallbackUrls];
    const src = sources[sourceIndex];

    if (isPlaying) {
        return (
            <div className="flex aspect-video w-64 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black">
                {src ? (
                    <video
                        src={src}
                        controls
                        autoPlay
                        playsInline
                        onError={() => setSourceIndex((i) => i + 1)}
                        className="h-full w-full"
                    >
                        <track kind="captions" />
                    </video>
                ) : (
                    <div className="flex flex-col items-center gap-2 px-3 text-center text-xs text-muted">
                        <p>No se ha podido cargar el vídeo.</p>
                        <button
                            type="button"
                            onClick={() => setSourceIndex(0)}
                            className="rounded-md border border-border px-3 py-1 text-foreground"
                        >
                            Reintentar
                        </button>
                    </div>
                )}
            </div>
        );
    }

    return (
        <button
            type="button"
            onClick={() => setIsPlaying(true)}
            className="group relative flex aspect-video w-64 shrink-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-lg bg-linear-to-br from-accent/30 via-card to-card text-center"
        >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 transition-colors group-hover:bg-white/20">
                <Play className="h-6 w-6 fill-white text-white" />
            </span>
            <span className="px-3 text-sm font-medium text-foreground">{label}</span>
        </button>
    );
}