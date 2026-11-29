import { useEffect } from "react";

export function useDraftGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const discard = (event: Event) => {
      if (!window.confirm("有未保存的草稿，离开后将丢失。确定离开？"))
        event.preventDefault();
    };
    const link = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("a[href]") &&
        !event.target.closest('a[target="_blank"]') &&
        !event.target.closest('a[href^="#"]')
      )
        discard(event);
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", link, true);
    window.addEventListener("radishnexus-before-discard", discard);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", link, true);
      window.removeEventListener("radishnexus-before-discard", discard);
    };
  }, [dirty]);
}
