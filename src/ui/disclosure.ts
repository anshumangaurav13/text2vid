/**
 * Smoothly animates native `<details>` open and close transitions using the Web Animations API
 * while preserving native `open` semantics and respecting `prefers-reduced-motion`.
 */
export function attachSmoothDisclosure(details: HTMLDetailsElement): void {
  const summary = details.querySelector<HTMLElement>("summary");
  const content = details.querySelector<HTMLElement>(".cadence-body");
  if (!summary || !content) {
    return;
  }

  let activeAnimation: Animation | null = null;
  let state: "idle" | "opening" | "closing" = "idle";

  const prefersReducedMotion = () =>
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const cancelCurrent = () => {
    if (activeAnimation) {
      activeAnimation.cancel();
      activeAnimation = null;
    }
    details.style.overflow = "";
    details.style.height = "";
    state = "idle";
  };

  summary.addEventListener("click", (e) => {
    if (prefersReducedMotion()) {
      return;
    }
    e.preventDefault();
    details.style.overflow = "hidden";

    if (state === "closing" || !details.open) {
      if (activeAnimation) {
        activeAnimation.cancel();
      }
      state = "opening";
      const startHeight = `${details.offsetHeight}px`;
      details.open = true;
      const endHeight = `${details.scrollHeight}px`;

      activeAnimation = details.animate(
        { height: [startHeight, endHeight] },
        { duration: 240, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
      content.animate(
        [
          { opacity: 0, transform: "translateY(-4px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );

      activeAnimation.onfinish = () => {
        cancelCurrent();
      };
      activeAnimation.oncancel = () => {
        activeAnimation = null;
      };
    } else {
      if (activeAnimation) {
        activeAnimation.cancel();
      }
      state = "closing";
      const startHeight = `${details.offsetHeight}px`;
      const endHeight = `${summary.offsetHeight + 16}px`;

      activeAnimation = details.animate(
        { height: [startHeight, endHeight] },
        { duration: 190, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
      );
      content.animate(
        [
          { opacity: 1, transform: "translateY(0)" },
          { opacity: 0, transform: "translateY(-4px)" },
        ],
        { duration: 150, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
      );

      activeAnimation.onfinish = () => {
        details.open = false;
        cancelCurrent();
      };
      activeAnimation.oncancel = () => {
        activeAnimation = null;
      };
    }
  });
}
