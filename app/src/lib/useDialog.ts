import { useLayoutEffect, useRef } from "react";

export function useDialog(onClose: () => void, busy = false) {
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement);
  const latest = useRef({ onClose, busy });
  latest.current = { onClose, busy };

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const controls = () => Array.from(element.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex='0']"
    )).filter(control => control.getClientRects().length > 0);
    element.tabIndex = -1;
    (controls()[0] || element).focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation();
        if (!latest.current.busy) latest.current.onClose();
      } else if (event.key === "Tab") {
        const items = controls();
        const index = items.indexOf(document.activeElement as HTMLElement);
        if (!items.length || event.shiftKey && index <= 0 || !event.shiftKey && (index < 0 || index === items.length - 1)) {
          event.preventDefault(); event.stopPropagation();
          (items[event.shiftKey ? items.length - 1 : 0] || element).focus();
        }
      }
    };
    element.addEventListener("keydown", keydown);
    return () => {
      element.removeEventListener("keydown", keydown);
      if ((element.contains(document.activeElement) || document.activeElement === document.body)
        && opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);
  return root;
}
