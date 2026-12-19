import { useState, useCallback } from "react";

export interface ViewerState {
  zoom: number;
  fullscreen: boolean;
  loading: boolean;
  error: string | null;
}

export function useViewerState() {
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const zoomIn = useCallback(() => setZoom((z) => Math.min(z + 0.25, 4)), []);
  const zoomOut = useCallback(() => setZoom((z) => Math.max(z - 0.25, 0.5)), []);
  const resetZoom = useCallback(() => setZoom(1), []);
  const toggleFullscreen = useCallback(() => setFullscreen((f) => !f), []);
  const setLoadingState = useCallback((v: boolean) => setLoading(v), []);
  const setErrorState = useCallback((e: string | null) => setError(e), []);

  return {
    zoom, fullscreen, loading, error,
    zoomIn, zoomOut, resetZoom, toggleFullscreen,
    setLoading: setLoadingState, setError: setErrorState,
  };
}
