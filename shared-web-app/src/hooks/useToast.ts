"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LIMIT } from "@/lib/constants";

export type ToastTone = "ok" | "err" | "info";
export interface ToastState {
  tone: ToastTone;
  text: string;
}

/** 全站统一的轻提示通道 */
export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((tone: ToastTone, text: string) => {
    setToast({ tone, text });
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setToast(null), LIMIT.toastDuration);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return { toast, notify };
}
