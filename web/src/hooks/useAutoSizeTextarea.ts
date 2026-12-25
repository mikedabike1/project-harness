import { useEffect, type RefObject } from 'react';

interface AutoSizeOptions {
  minHeight?: number;
  maxViewportFraction?: number;
}

export function sizeTextareaElement(
  el: HTMLTextAreaElement,
  { minHeight = 52, maxViewportFraction }: AutoSizeOptions = {}
) {
  el.style.height = 'auto';
  const maxHeight =
    maxViewportFraction !== undefined ? Math.floor(window.innerHeight * maxViewportFraction) : Infinity;
  const needed = Math.max(minHeight, el.scrollHeight);
  if (needed > maxHeight) {
    el.style.height = `${maxHeight}px`;
    el.style.overflowY = 'auto';
  } else {
    el.style.height = `${needed}px`;
    el.style.overflowY = 'hidden';
  }
}

export function useAutoSizeTextarea(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  options: AutoSizeOptions = {}
) {
  const { minHeight = 52, maxViewportFraction } = options;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    sizeTextareaElement(el, { minHeight, maxViewportFraction });
  }, [ref, value, minHeight, maxViewportFraction]);

  useEffect(() => {
    const onResize = () => {
      const el = ref.current;
      if (el) sizeTextareaElement(el, { minHeight, maxViewportFraction });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [ref, minHeight, maxViewportFraction]);
}
