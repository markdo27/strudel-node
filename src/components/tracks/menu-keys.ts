import { useEffect, useRef } from 'react';

/** Closes an open menu when a pointer goes down anywhere outside the returned element. */
export function useCloseOnOutside<T extends HTMLElement = HTMLDivElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, close]);
  return ref;
}

/** Arrow keys walk an open menu, wrapping at the ends. Disabled items are skipped. */
export function moveMenuFocus(menu: HTMLElement | null, step: 1 | -1): void {
  if (!menu) return;
  const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')].filter(
    (item) => !(item as HTMLButtonElement).disabled,
  );
  if (items.length === 0) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  items[(index + step + items.length) % items.length].focus();
}

/** Focus the first item that can take it once a menu has opened. */
export function focusFirstMenuItem(menu: HTMLElement | null): void {
  menu?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')?.focus();
}
