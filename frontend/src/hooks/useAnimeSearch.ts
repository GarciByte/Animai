"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { animeService } from "@/services/anime.service";
import { ApiError, toApiError } from "@/lib/api";
import { AnimeListItem, SearchAnimeParams } from "@/types/anime.types";

const DEFAULT_FILTERS: SearchAnimeParams = {
  sort: "TRENDING_DESC",
  perPage: 20,
};

const FILTER_DEBOUNCE_MS = 600;

export function useAnimeSearch() {
  const [items, setItems] = useState<AnimeListItem[]>([]);
  const [filters, setFilters] = useState<SearchAnimeParams>(DEFAULT_FILTERS);
  const [isLoading, setIsLoading] = useState(false);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  // Guardamos el error completo (lleva retryAfter para el reintento automático)
  const [failure, setFailure] = useState<ApiError | null>(null);
  const error = failure?.message ?? null;

  // Contador de peticiones: solo la última tiene derecho a actualizar la pantalla
  const requestIdRef = useRef(0);
  // Temporizador del debounce de los filtros
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingSearch = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  // Al desmontar, no dejar un temporizador colgando
  useEffect(() => cancelPendingSearch, [cancelPendingSearch]);

  // Refleja siempre el estado `filters` más reciente, de forma síncrona.
  // applyFilter/updateQuery lo usan para calcular el "next" sin
  // depender de closures que podrían estar desactualizadas.
  const filtersRef = useRef<SearchAnimeParams>(DEFAULT_FILTERS);

  // Snapshot de los filtros con los que se hizo la ÚLTIMA petición real.
  // loadMore pagina siempre sobre estos, nunca sobre texto a medio
  // escribir en el buscador de nombre que aún no se ha "buscado".
  const activeFiltersRef = useRef<SearchAnimeParams>(DEFAULT_FILTERS);

  const isInitialLoading = isLoading && items.length === 0;

  const performSearch = useCallback(
    async (params: SearchAnimeParams) => {
      cancelPendingSearch();
      const requestId = ++requestIdRef.current;
      activeFiltersRef.current = params;

      setIsLoading(true);
      setFailure(null);
      setItems([]);
      setCurrentPage(1);
      setHasNextPage(false);

      try {
        const result = await animeService.searchAnime({ ...params, page: 1 });
        if (requestId !== requestIdRef.current) return; // llegó tarde: hay una búsqueda más nueva
        setItems(result.data);
        setHasNextPage(result.pageInfo.hasNextPage);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        setFailure(toApiError(err, "Error inesperado al cargar los animes"));
      } finally {
        // Solo la petición vigente apaga el indicador de carga
        if (requestId === requestIdRef.current) setIsLoading(false);
      }
    },
    [cancelPendingSearch],
  );

  // Carga inicial / recarga manteniendo los filtros tal cual están.
  // La usa solo el useEffect de montaje en HomeView.
  const search = useCallback(
    () => performSearch(filtersRef.current),
    [performSearch],
  );

  // Botón "Buscar" del buscador por nombre: fuerza orden por Popularidad.
  const searchByName = useCallback(() => {
    const next: SearchAnimeParams = {
      ...filtersRef.current,
      sort: "POPULARITY_DESC",
    };
    filtersRef.current = next;
    setFilters(next);
    return performSearch(next);
  }, [performSearch]);

  // Cambiar cualquier filtro (vista rápida, orden, temporada, año,
  // formato, estado, género): actualiza el estado Y busca tras una pausa.
  const applyFilter = useCallback(
    <K extends keyof SearchAnimeParams>(
      key: K,
      value: SearchAnimeParams[K],
    ) => {
      const next = { ...filtersRef.current, [key]: value };
      filtersRef.current = next;
      setFilters(next); // el filtro se ve marcado al instante

      // La búsqueda espera a que el usuario deje de tocar filtros
      cancelPendingSearch();
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        void performSearch(next);
      }, FILTER_DEBOUNCE_MS);
    },
    [performSearch, cancelPendingSearch],
  );

  // Solo actualiza el texto del buscador por nombre, SIN buscar todavía.
  // Sigue requiriendo el botón "Buscar" o Enter.
  const updateQuery = useCallback((value: string | undefined) => {
    const next = { ...filtersRef.current, query: value };
    filtersRef.current = next;
    setFilters(next);
  }, []);

  const loadMore = useCallback(async () => {
    if (isLoading || !hasNextPage) return;

    const requestId = requestIdRef.current; // búsqueda vigente cuando empieza
    const nextPage = currentPage + 1;
    setIsLoading(true);
    setFailure(null);

    try {
      const result = await animeService.searchAnime({
        ...activeFiltersRef.current,
        page: nextPage,
      });
      if (requestId !== requestIdRef.current) return; // los filtros cambiaron mientras tanto

      setItems((prev) => {
        const existingIds = new Set(prev.map((item) => item.id));
        const newItems = result.data.filter(
          (item) => !existingIds.has(item.id),
        );
        return [...prev, ...newItems];
      });
      setHasNextPage(result.pageInfo.hasNextPage);
      setCurrentPage(nextPage);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setFailure(toApiError(err, "Error al cargar más animes"));
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  }, [currentPage, hasNextPage, isLoading]);

  const resetFilters = useCallback(() => {
    filtersRef.current = DEFAULT_FILTERS;
    setFilters(DEFAULT_FILTERS);
  }, []);

  return {
    items,
    filters,
    isLoading,
    isInitialLoading,
    hasNextPage,
    error,
    failure,
    search,
    searchByName,
    loadMore,
    applyFilter,
    updateQuery,
    resetFilters,
  } as const;
}
