"use client";

import { useState, useEffect, useCallback } from "react";
import { animeService } from "@/services/anime.service";
import { ApiError } from "@/lib/api";
import { AnimeDetailResponse } from "@/types/anime.types";

interface DetailState {
  id: number; // anime al que pertenece este resultado
  anime: AnimeDetailResponse | null;
  error: string | null;
}

export function useAnimeDetail(id: number) {
  const [state, setState] = useState<DetailState | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Sube cuando el usuario pide recargar tras un error
  const [attempt, setAttempt] = useState(0);

  // Mientras el resultado guardado no sea de este id, estamos cargando.
  const isLoading = state?.id !== id;
  const anime = state?.id === id ? state.anime : null;
  const error = state?.id === id ? state.error : null;

  useEffect(() => {
    let cancelled = false;

    animeService
      .getAnimeDetail(id)
      .then((result) => {
        if (!cancelled) setState({ id, anime: result, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          id,
          anime: null,
          error:
            err instanceof ApiError ? err.message : "Error al cargar el anime",
        });
      });

    // Si cambia el id (o se desmonta) antes de terminar, se ignora la respuesta
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  // Recarga completa (por ejemplo, tras un error): vuelve a mostrar la carga
  const refetch = useCallback(() => {
    setState(null);
    setAttempt((n) => n + 1);
  }, []);

  // Vuelve a pedir el detalle conservando lo que ya se está viendo
  // (lo usa el botón "Reintentar" del aviso de bloques no disponibles).
  const retry = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const result = await animeService.getAnimeDetail(id);
      setState({ id, anime: result, error: null });
    } catch {
      // Mantenemos el detalle actual
    } finally {
      setIsRefreshing(false);
    }
  }, [id]);

  return { anime, isLoading, isRefreshing, error, refetch, retry } as const;
}
