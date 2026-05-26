/**
 * Trailing-edge throttle. Useful for cursor / draw-update fire-hose events
 * that need to be rate-limited before hitting the socket.
 */
export function throttle<Args extends unknown[]>(
  fn: (...args: Args) => void,
  intervalMs: number
): {
  (...args: Args): void;
  flush: () => void;
  cancel: () => void;
} {
  let last = 0;
  let pending: Args | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const invoke = (args: Args) => {
    last = Date.now();
    pending = null;
    fn(...args);
  };

  const wrapped = ((...args: Args) => {
    const now = Date.now();
    const remaining = intervalMs - (now - last);
    if (remaining <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      invoke(args);
    } else {
      pending = args;
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          if (pending) invoke(pending);
        }, remaining);
      }
    }
  }) as {
    (...a: Args): void;
    flush: () => void;
    cancel: () => void;
  };

  wrapped.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending) invoke(pending);
  };
  wrapped.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  };

  return wrapped;
}

export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  waitMs: number
): {
  (...args: Args): void;
  flush: () => void;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Args | null = null;

  const wrapped = ((...args: Args) => {
    pending = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (pending) {
        const a = pending;
        pending = null;
        fn(...a);
      }
    }, waitMs);
  }) as {
    (...a: Args): void;
    flush: () => void;
    cancel: () => void;
  };

  wrapped.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending) {
      const a = pending;
      pending = null;
      fn(...a);
    }
  };
  wrapped.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  };
  return wrapped;
}
