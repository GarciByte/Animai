'use client';

import { useEffect } from 'react';
import { useCharacterSearch } from '@/hooks/useCharacterSearch';
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll';
import { useAutoRetry } from '@/hooks/useAutoRetry';
import { SearchBar } from '@/components/ui/SearchBar';
import { RetryNotice } from '@/components/ui/RetryNotice';
import { CharacterGrid } from '@/components/character/CharacterGrid';
import { CharacterSkeleton } from '@/components/character/CharacterSkeleton';

export function CharactersView() {
    const {
        items, query, isLoading, isInitialLoading,
        hasNextPage, error, failure, search, loadMore, setQuery,
    } = useCharacterSearch();

    // Carga inicial automática
    useEffect(() => {
        void search();
    }, [search]);

    const { sentinelRef } = useInfiniteScroll({
        hasNextPage,
        isLoading,
        hasError: Boolean(error),
        onLoadMore: loadMore,
    });

    const handleRetry = () => void (items.length > 0 ? loadMore() : search());
    const secondsLeft = useAutoRetry(failure, isLoading, handleRetry);

    const isLoadingMore = isLoading && items.length > 0;
    const showEmptyState = !isLoading && !error && items.length === 0;

    return (
        <div className="mx-auto max-w-6xl px-4 py-6">
            <div className="mb-6">
                <SearchBar
                    value={query}
                    onChange={setQuery}
                    onSearch={search}
                    isLoading={isLoading}
                    placeholder="Buscar personaje por nombre…"
                />
            </div>

            {isInitialLoading ? (
                <CharacterSkeleton />
            ) : showEmptyState ? (
                <p className="py-12 text-center text-sm text-muted">
                    No se encontraron personajes con ese nombre.
                </p>
            ) : (
                <CharacterGrid items={items} sentinelRef={sentinelRef} isLoadingMore={isLoadingMore} />
            )}

            {error && (
                <RetryNotice message={error} secondsLeft={secondsLeft} onRetry={handleRetry} />
            )}
        </div>
    );
}
