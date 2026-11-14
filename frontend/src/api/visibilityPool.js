// Native observers are shared only while roots/targets have active subscribers.
export function createVisibilityPool(getObserver = () => globalThis.IntersectionObserver) {
  const roots = new Map();
  function disposeEmpty(root, rootMargin, margins, pool) {
    if (pool.targets.size) return;
    pool.observer.disconnect(); margins.delete(rootMargin);
    if (!margins.size) roots.delete(root);
  }
  return {
    observe(element, { root = null, rootMargin = '0px' }, callback) {
      const Observer = getObserver();
      if (typeof Observer !== 'function') {
        let active = true;
        queueMicrotask(() => { if (active) callback({ target: element, isIntersecting: true }); });
        return () => { active = false; };
      }
      let margins = roots.get(root);
      if (!margins) margins = new Map();
      let pool = margins.get(rootMargin);
      if (!pool) {
        pool = { targets: new Map() };
        pool.snapshot = entries => entries.map(entry => ({ entry, target: pool.targets.get(entry.target) }));
        pool.dispatch = notices => {
          if (roots.get(root)?.get(rootMargin) !== pool) return;
          for (const { entry, target } of notices) {
            if (!target || pool.targets.get(entry.target) !== target) continue;
            target.last = entry;
            for (const subscriber of [...target.subscribers]) {
              if (target.subscribers.has(subscriber)) subscriber.callback(entry);
            }
          }
        };
        pool.observer = new Observer(entries => pool.dispatch(pool.snapshot(entries)), { root, rootMargin });
        margins.set(rootMargin, pool);
        roots.set(root, margins);
      }
      let target = pool.targets.get(element);
      if (!target) {
        target = { subscribers: new Set(), last: null };
        pool.targets.set(element, target);
        try { pool.observer.observe(element); }
        catch (error) {
          pool.targets.delete(element); disposeEmpty(root, rootMargin, margins, pool); throw error;
        }
      }
      const subscriber = { callback };
      target.subscribers.add(subscriber);
      if (target.last) queueMicrotask(() => {
        if (pool.targets.get(element) === target && target.subscribers.has(subscriber)) callback(target.last);
      });
      return () => {
        if (!target.subscribers.delete(subscriber) || target.subscribers.size) return;
        // Drain native queued records before the same DOM node could subscribe again.
        // Keep other targets' records, bound to their current subscription generation.
        const pending = pool.snapshot(pool.observer.takeRecords?.() || []).filter(notice => notice.entry.target !== element);
        pool.observer.unobserve(element);
        pool.targets.delete(element);
        disposeEmpty(root, rootMargin, margins, pool);
        if (pending.length) queueMicrotask(() => pool.dispatch(pending));
      };
    },
  };
}

export const visibilityPool = createVisibilityPool();
