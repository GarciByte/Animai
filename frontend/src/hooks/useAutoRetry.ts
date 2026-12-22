"use client";

import { useState, useEffect, useRef } from "react";
import { ApiError } from "@/lib/api";

const MAX_ATTEMPTS = 2;

/** Devuelve los segundos que faltan para el reintento, o null si no habrá reintento. */
export function useAutoRetry(
  failure: ApiError | null,
  isLoading: boolean,
  onRetry: () => void,
): number | null {
  const [attempts, setAttempts] = useState(0);
  const [tick, setTick] = useState<{
    failure: ApiError;
    seconds: number;
  } | null>(null);
  const onRetryRef = useRef(onRetry);

  useEffect(() => {
    onRetryRef.current = onRetry;
  });

  // Tras una carga correcta, se reinicia el contador de intentos
  if (!failure && !isLoading && attempts > 0) setAttempts(0);

  // +1 s de margen sobre lo que pide el backend
  const wait = failure?.retryAfter ? failure.retryAfter + 1 : null;
  const active = wait !== null && attempts < MAX_ATTEMPTS;

  useEffect(() => {
    if (!failure || !active || wait === null) return;

    const deadline = Date.now() + wait * 1000;
    const timer = setInterval(() => {
      const left = Math.ceil((deadline - Date.now()) / 1000);
      if (left > 0) {
        setTick({ failure, seconds: left });
        return;
      }
      clearInterval(timer);
      setAttempts((n) => n + 1);
      onRetryRef.current();
    }, 1000);

    return () => clearInterval(timer);
  }, [failure, active, wait]);

  if (!active) return null;
  return tick && tick.failure === failure ? tick.seconds : wait;
}
