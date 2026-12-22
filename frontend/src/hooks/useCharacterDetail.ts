"use client";

import { useReducer, useEffect, useCallback } from "react";
import { characterService } from "@/services/character.service";
import { ApiError, toApiError } from "@/lib/api";
import { CharacterDetailResponse } from "@/types/character.types";

type State = {
  character: CharacterDetailResponse | null;
  isLoading: boolean;
  failure: ApiError | null;
};

type Action =
  | { type: "START" }
  | { type: "SUCCESS"; character: CharacterDetailResponse }
  | { type: "ERROR"; failure: ApiError };

const initialState: State = { character: null, isLoading: true, failure: null };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "START":
      return { ...state, isLoading: true, failure: null };
    case "SUCCESS":
      return { character: action.character, isLoading: false, failure: null };
    case "ERROR":
      return { ...state, isLoading: false, failure: action.failure };
    default:
      return state;
  }
}

export function useCharacterDetail(id: number) {
  const [{ character, isLoading, failure }, dispatch] = useReducer(
    reducer,
    initialState,
  );
  const error = failure?.message ?? null;

  const fetchDetail = useCallback(async () => {
    dispatch({ type: "START" });
    try {
      const result = await characterService.getCharacterDetail(id);
      dispatch({ type: "SUCCESS", character: result });
    } catch (err) {
      dispatch({
        type: "ERROR",
        failure: toApiError(err, "Error al cargar el personaje"),
      });
    }
  }, [id]);

  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  return {
    character,
    isLoading,
    error,
    failure,
    refetch: fetchDetail,
  } as const;
}
