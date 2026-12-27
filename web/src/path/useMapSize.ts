import { useLayoutEffect, useRef, useState } from "react";

/** The inside of an unpadded map window, in pixels, and the size of its em. */
export function useMapSize(enabled = true, besideForm = false) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, em: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const steps = besideForm ? element.parentElement?.nextElementSibling : null;
    const footer = besideForm ? element.closest(".app")?.querySelector(".legal") : null;
    const measure = () => {
      const style = getComputedStyle(element);
      if (steps && footer) {
        // The form can make its grid taller than the viewport. Use the same space the normal screen gives the map.
        const occupied = element.getBoundingClientRect().top + window.scrollY
          + steps.getBoundingClientRect().height + footer.getBoundingClientRect().height + parseFloat(style.marginBottom);
        element.style.height = window.innerWidth > 1000 ? `calc(max(100dvh, 640px) - ${occupied}px)` : "";
      }
      const { width: w, height: h } = element.getBoundingClientRect();
      const em = Number.parseFloat(style.fontSize);
      setSize((old) => (old.w === w && old.h === h && old.em === em ? old : { w, h, em }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (steps && footer) {
      observer.observe(steps);
      observer.observe(footer);
      window.addEventListener("resize", measure);
    }
    return () => {
      observer.disconnect();
      if (steps && footer) {
        window.removeEventListener("resize", measure);
        element.style.height = "";
      }
    };
  }, [enabled, besideForm]);
  return { ref, ...size };
}
