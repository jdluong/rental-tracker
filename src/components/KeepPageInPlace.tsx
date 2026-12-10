"use client";

import { useEffect } from "react";

/**
 * The page itself never scrolls; `main` does. But iOS Safari scrolls the whole page to keep a
 * focused field above the keyboard, and when the keyboard closes it leaves the page scrolled: the
 * add form's sticky Add listing bar then sits mid-screen with blank, scrollable space under it.
 * Whenever no keyboard is open, this puts the page back at the top and keeps it there.
 */
export function KeepPageInPlace() {
  useEffect(() => {
    const vv = window.visualViewport;
    // The keyboard is open when the visible part is shorter than the page's layout height.
    const keyboardOpen = () => !!vv && vv.height < document.documentElement.clientHeight - 1;
    const settle = () => {
      if (keyboardOpen()) return;
      if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
    };
    vv?.addEventListener("resize", settle);
    window.addEventListener("scroll", settle);
    // Leaving a field may close the keyboard; check once it has.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onFocusOut = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, 300);
    };
    document.addEventListener("focusout", onFocusOut);
    return () => {
      vv?.removeEventListener("resize", settle);
      window.removeEventListener("scroll", settle);
      document.removeEventListener("focusout", onFocusOut);
      clearTimeout(timer);
    };
  }, []);
  return null;
}
