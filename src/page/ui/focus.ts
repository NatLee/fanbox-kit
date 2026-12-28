import { useLayoutEffect, useRef } from 'preact/hooks';

/** Focuses the element while it exists, then gives the focus back. */
export function useBorrowedFocus<E extends HTMLElement>() {
  const element = useRef<E>(null);
  useLayoutEffect(() => {
    // Elements inside the island are only visible to its own root.
    const { activeElement } = element.current!.getRootNode() as ShadowRoot;
    element.current!.focus();
    return () => {
      if (activeElement?.isConnected) (activeElement as HTMLElement).focus();
    };
  }, []);
  return element;
}

/** Which of `count` tabs a key leads to, or null if it does not concern them. */
export function tabAfter(key: string, current: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowLeft':
      return (current + count - 1) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
