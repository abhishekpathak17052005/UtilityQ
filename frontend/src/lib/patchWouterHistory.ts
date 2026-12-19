/**
 * Next.js App Router updates browser history inside `useInsertionEffect`.
 * Wouter's default monkey-patch dispatches synthetic `pushState` / `replaceState`
 * events synchronously, which triggers `useSyncExternalStore` updates inside
 * `useInsertionEffect` and violates React 19 invariants.
 *
 * Pre-registering `Symbol.for("wouter_v3")` with microtask-deferred event
 * dispatch preserves Wouter routing while preventing `useInsertionEffect`
 * update errors.
 */
const WOUTER_PATCH_KEY = Symbol.for("wouter_v3");

if (
  typeof window !== "undefined" &&
  typeof history !== "undefined" &&
  typeof (window as unknown as Record<symbol, unknown>)[WOUTER_PATCH_KEY] ===
    "undefined"
) {
  for (const type of ["pushState", "replaceState"] as const) {
    const original = history[type];
    history[type] = function (
      this: History,
      ...args: Parameters<History["pushState"]>
    ) {
      const result = original.apply(this, args);
      queueMicrotask(() => {
        const event = new Event(type) as Event & { arguments?: unknown[] };
        event.arguments = args;
        window.dispatchEvent(event);
      });
      return result;
    };
  }

  Object.defineProperty(window, WOUTER_PATCH_KEY, { value: true });
}
