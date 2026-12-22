'use client';

import { useEffect } from 'react';
import { useAnimeSearch } from '@/hooks/useAnimeSearch';
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll';
import { useAutoRetry } from '@/hooks/useAutoRetry';
import { SearchBar } from '@/components/ui/SearchBar';
import { RetryNotice } from '@/components/ui/RetryNotice';
import { AnimeFilters } from '@/components/anime/AnimeFilters';
import { AnimeGrid } from '@/components/anime/AnimeGrid';
import { AnimeSkeleton } from '@/components/anime/AnimeSkeleton';

export function HomeView() {
    const {
        items, filters, isLoading, isInitialLoading,
        hasNextPage, error, failure, search, searchByName, loadMore, applyFilter, updateQuery,
    } = useAnimeSearch();

    useEffect(() => {
        void search();
    }, [search]);

    const { sentinelRef } = useInfiniteScroll({
        hasNextPage,
        isLoading,
        hasError: Boolean(error),
        onLoadMore: loadMore,
    });

    // Con resultados en pantalla se reintenta la página siguiente; sin ellos, la búsqueda
    const handleRetry = () => void (items.length > 0 ? loadMore() : search());
    const secondsLeft = useAutoRetry(failure, isLoading, handleRetry);

    // isLoading es true tanto en la carga inicial como al cargar más
    // páginas; se diferencian por si ya hay items o no.
    const isLoadingMore = isLoading && items.length > 0;
    const showEmptyState = !isLoading && !error && items.length === 0;

    return (
        <div className="mx-auto max-w-6xl px-4 py-6">
            <div className="mb-6 flex flex-col gap-4">
                <SearchBar
                    value={filters.query ?? ''}
                    onChange={(value) => updateQuery(value || undefined)}
                    onSearch={searchByName}
                    isLoading={isLoading}
                    placeholder="Buscar anime por nombre…"
                />
                <AnimeFilters filters={filters} onApplyFilter={applyFilter} />
            </div>

            {isInitialLoading ? (
                <AnimeSkeleton />
            ) : showEmptyState ? (
                <p className="py-12 text-center text-sm text-muted">
                    No se encontraron animes con estos filtros. Prueba a cambiarlos.
                </p>
            ) : (
                <AnimeGrid items={items} sentinelRef={sentinelRef} isLoadingMore={isLoadingMore} />
            )}

            {error && (
                <RetryNotice message={error} secondsLeft={secondsLeft} onRetry={handleRetry} />
            )}
        </div>
    );
}
