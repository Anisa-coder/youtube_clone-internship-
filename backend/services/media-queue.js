export function createMediaQueue({ concurrency = 12, limit = 500 } = {}) {
  let active = 0, paidBudget = 4;
  const queues = { paid: [], free: [] };
  const metrics = { paid: { served: 0, waitMs: 0 }, free: { served: 0, waitMs: 0 }, rejected: 0 };

  function nextQueue() {
    if (queues.paid.length && (paidBudget > 0 || !queues.free.length)) { paidBudget--; return queues.paid; }
    if (queues.free.length) { paidBudget = 4; return queues.free; }
    if (queues.paid.length) { paidBudget = 3; return queues.paid; }
    return null;
  }
  function drain() {
    while (active < concurrency) {
      const queue = nextQueue();
      if (!queue) return;
      const item = queue.shift();
      if (item.cancelled) continue;
      active++;
      const kind = item.paid ? "paid" : "free";
      const waitMs = Date.now() - item.queuedAt;
      metrics[kind].served++;
      metrics[kind].waitMs += waitMs;
      let released = false;
      item.resolve({ waitMs, release: () => {
        if (released) return;
        released = true; active--; drain();
      } });
    }
  }
  function acquire(req, paid) {
    if (active >= concurrency && queues.paid.length + queues.free.length >= limit) {
      metrics.rejected++; return Promise.reject(Object.assign(new Error("Media server is busy"), { status: 503 }));
    }
    return new Promise((resolve, reject) => {
      const item = { paid, queuedAt: Date.now(), resolve, reject, cancelled: false };
      const cancel = () => { item.cancelled = true; reject(Object.assign(new Error("Request canceled"), { code: "REQUEST_CANCELED" })); };
      req.once("aborted", cancel);
      const originalResolve = item.resolve;
      item.resolve = grant => { req.removeListener("aborted", cancel); originalResolve(grant); };
      queues[paid ? "paid" : "free"].push(item); drain();
    });
  }
  function snapshot() {
    const average = kind => metrics[kind].served ? Math.round(metrics[kind].waitMs / metrics[kind].served) : 0;
    return { active, queuedPaid: queues.paid.length, queuedFree: queues.free.length, rejected: metrics.rejected,
      servedPaid: metrics.paid.served, servedFree: metrics.free.served, averagePaidWaitMs: average("paid"), averageFreeWaitMs: average("free") };
  }
  return { acquire, snapshot };
}
