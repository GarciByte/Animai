"use client";

import { useState, useEffect, useCallback } from "react";
import { animeService } from "@/services/anime.service";
import { ApiError, toApiError } from "@/lib/api";
import { AnimeDetailResponse } from "@/types/anime.types";

interface DetailState {
  id: number; // anime al que pertenece este resultado
  anime: AnimeDetailResponse | null;
  failure: ApiError | null;
}

export function useAnimeDetail(id: number) {
  const [state, setState] = useState<DetailState | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Mientras el resultado guardado no sea de este id, estamos cargando
  const isLoading = state?.id !== id;
  const anime = state?.id === id ? state.anime : null;
  const failure = state?.id === id ? state.failure : null;
  const error = failure?.message ?? null;

  useEffect(() => {
    let cancelled = false;

    animeService
      .getAnimeDetail(id)
      .then((result) => {
        if (!cancelled) setState({ id, anime: result, failure: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          id,
          anime: null,
          failure: toApiError(err, "Error al cargar el anime"),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  // Recarga completa tras un error
  const refetch = useCallback(() => {
    setState(null);
    setAttempt((n) => n + 1);
  }, []);

  // Vuelve a pedir el detalle conservando lo que se está viendo
  const retry = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const result = await animeService.getAnimeDetail(id);
      setState({ id, anime: result, failure: null });
    } catch {
      // Mantenemos el detalle actual
    } finally {
      setIsRefreshing(false);
    }
  }, [id]);

  return {
    anime,
    isLoading,
    isRefreshing,
    error,
    failure,
    refetch,
    retry,
  } as const;
}
