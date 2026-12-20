'use client';

import { useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AnimeDetailBlock } from '@/types/anime.types';

interface UnavailableNoticeProps {
    blocks: AnimeDetailBlock[];
    isRetrying: boolean;
    onRetry: () => void;
}

const BLOCK_LABELS: Record<AnimeDetailBlock, string> = {
    news: 'noticias',
    pictures: 'imágenes',
    reviews: 'reseñas',
    promoVideos: 'vídeos promocionales',
    themes: 'openings y endings',
    tmdb: 'posters y backdrops',
};

export function UnavailableNotice({ blocks, isRetrying, onRetry }: UnavailableNoticeProps) {
    const [hasRetried, setHasRetried] = useState(false);

    if (blocks.length === 0) return null;

    const names = blocks.map((b) => BLOCK_LABELS[b]).join(', ');

    const handleRetry = () => {
        setHasRetried(true);
        onRetry();
    };

    return (
        <div
            role="status"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-800/40 bg-amber-950/20 px-4 py-3 text-sm text-amber-400"
        >
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <p className="min-w-48 flex-1">
                {hasRetried && !isRetrying
                    ? `Sigue sin estar disponible: ${names}. Espera unos segundos y vuelve a intentarlo.`
                    : `Ahora mismo no se han podido cargar: ${names}. Suele ser temporal.`}
            </p>
            <Button variant="secondary" size="sm" onClick={handleRetry} disabled={isRetrying}>
                <RefreshCw className={`mr-1.5 h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`} />
                {isRetrying ? 'Reintentando…' : 'Reintentar'}
            </Button>
        </div>
    );
}
