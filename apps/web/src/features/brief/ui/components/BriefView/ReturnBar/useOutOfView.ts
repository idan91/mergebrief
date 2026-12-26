import { useEffect, useState } from "react";

/** Whether the element has left the viewport; false until the first report. */
export function useOutOfView(element: HTMLElement): boolean {
  const [out, setOut] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.at(-1);
      if (entry) {
        setOut(!entry.isIntersecting);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return out;
}
