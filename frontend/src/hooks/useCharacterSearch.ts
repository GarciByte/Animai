"use client";

import { useState, useCallback, useRef } from "react";
import { characterService } from "@/services/character.service";
import { ApiError, toApiError } from "@/lib/api";
import { CharacterListItem } from "@/types/character.types";

export function useCharacterSearch() {
  const [items, setItems] = useState<CharacterListItem[]>([]);
  const [query, setQueryState] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  // Guardamos el error completo (lleva retryAfter para el reintento automático)
  const [failure, setFailure] = useState<ApiError | null>(null);
  const error = failure?.message ?? null;

  // Refleja el texto del buscador de forma síncrona
  const queryRef = useRef("");
  // Snapshot de la query con la que se hizo la última petición real;
  // loadMore pagina siempre sobre esta, no sobre texto a medio escribir
  const activeQueryRef = useRef("");
  // Contador de peticiones: solo la última tiene derecho a actualizar la pantalla
  const requestIdRef = useRef(0);

  const isInitialLoading = isLoading && items.length === 0;

  const performSearch = useCallback(async (q: string) => {
    const requestId = ++requestIdRef.current;
    activeQueryRef.current = q;

    setIsLoading(true);
    setFailure(null);
    setItems([]);
    setCurrentPage(1);
    setHasNextPage(false);

    try {
      const result = await characterService.searchCharacters({
        query: q || undefined,
        page: 1,
        perPage: 20,
      });
      if (requestId !== requestIdRef.current) return; // llegó tarde: hay una búsqueda más nueva
      setItems(result.data);
      setHasNextPage(result.pageInfo.hasNextPage);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setFailure(toApiError(err, "Error inesperado al cargar los personajes"));
    } finally {
      // Solo la petición vigente apaga el indicador de carga
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  }, []);

  // Identidad estable: no depende de closures sobre `query`, así que
  // se puede meter en las deps de un useEffect de montaje sin riesgo.
  const search = useCallback(
    () => performSearch(queryRef.current),
    [performSearch],
  );

  const setQuery = useCallback((value: string) => {
    queryRef.current = value;
    setQueryState(value);
  }, []);

  const loadMore = useCallback(async () => {
    if (isLoading || !hasNextPage) return;

    const requestId = requestIdRef.current; // búsqueda vigente cuando empieza
    const nextPage = currentPage + 1;
    setIsLoading(true);
    setFailure(null);

    try {
      const result = await characterService.searchCharacters({
        query: activeQueryRef.current || undefined,
        page: nextPage,
        perPage: 20,
      });
      if (requestId !== requestIdRef.current) return; // la búsqueda cambió mientras tanto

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
      setFailure(toApiError(err, "Error al cargar más personajes"));
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  }, [currentPage, hasNextPage, isLoading]);

  return {
    items,
    query,
    isLoading,
    isInitialLoading,
    hasNextPage,
    error,
    failure,
    search,
    loadMore,
    setQuery,
  } as const;
}
