'use client';

import { useState } from 'react';
import { Eye } from 'lucide-react';
import { AnimeThemeItem } from '@/types/anime.types';
import { ThemeVideoCard } from './ThemeVideoCard';

interface ThemesRowProps {
    themes: AnimeThemeItem[] | null;
}

function ThemeCard({ theme }: { theme: AnimeThemeItem }) {
    const needsConfirmation = theme.spoiler || theme.nsfw;
    const [revealed, setRevealed] = useState(!needsConfirmation);

    if (!theme.videoUrl) return null;

    if (!revealed) {
        const warning =
            theme.spoiler && theme.nsfw
                ? 'Contiene spoiler y contenido para adultos'
                : theme.nsfw
                    ? 'Contenido para adultos (NSFW)'
                    : 'Contiene spoiler';

        return (
            <button
                type="button"
                onClick={() => setRevealed(true)}
                className="flex aspect-video w-64 shrink-0 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-center text-xs text-muted hover:text-foreground"
            >
                <Eye className="h-6 w-6" />
                <span>{warning} — clic para ver</span>
                <span className="font-medium text-foreground">{theme.label}</span>
            </button>
        );
    }

    return (
        <ThemeVideoCard
            videoUrl={theme.videoUrl}
            fallbackUrls={theme.fallbackUrls}
            label={theme.label}
        />
    );
}

export function ThemesRow({ themes }: ThemesRowProps) {
    if (!themes || themes.length === 0) return null;

    return (
        <section>
            <h2 className="mb-3 text-lg font-semibold">Openings y Endings</h2>
            <div className="flex gap-3 overflow-x-auto pb-2">
                {themes.map((theme) => (
                    <ThemeCard key={theme.id} theme={theme} />
                ))}
            </div>
        </section>
    );
}
