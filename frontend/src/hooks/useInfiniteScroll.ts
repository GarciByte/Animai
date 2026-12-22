"use client";

import { useRef, useCallback, useEffect } from "react";

interface UseInfiniteScrollOptions {
  hasNextPage: boolean;
  isLoading: boolean;
  hasError: boolean;
  onLoadMore: () => void;
  rootMargin?: string;
}

export function useInfiniteScroll({
  hasNextPage,
  isLoading,
  hasError,
  onLoadMore,
  rootMargin = "200px",
}: UseInfiniteScrollOptions) {
  const observerRef = useRef<IntersectionObserver | null>(null);

  const sentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }

      if (!node || isLoading || hasError || !hasNextPage) return;

      observerRef.current = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            onLoadMore();
          }
        },
        { rootMargin },
      );

      observerRef.current.observe(node);
    },
    [hasNextPage, isLoading, hasError, onLoadMore, rootMargin],
  );

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
    };
  }, []);

  return { sentinelRef };
}
