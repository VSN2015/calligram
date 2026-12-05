// One job at a time, up to maxPending waiting; a job that throws never stops the queue.
export function createJobs({ maxPending = 3 } = {}) {
  const waiting = [];
  let running = null; // { key, ctl, done }
  let closed = false;

  function pump() {
    if (running || closed || !waiting.length) return;
    const { key, fn } = waiting.shift();
    const ctl = new AbortController();
    const done = Promise.resolve().then(() => fn(ctl.signal)).catch(() => {}).then(() => { running = null; pump(); });
    running = { key, ctl, done };
  }

  const has = (key) => running?.key === key || waiting.some((w) => w.key === key);
  const canAccept = () => !closed && (!running || waiting.length < maxPending);

  return {
    submit(key, fn) {
      if (closed) return 'full';
      if (has(key)) return 'duplicate';
      if (!canAccept()) return 'full';
      const started = !running;
      waiting.push({ key, fn });
      pump();
      return started ? 'started' : 'queued';
    },
    canAccept, has,
    size: () => waiting.length + (running ? 1 : 0),
    busy: () => running !== null,
    async shutdown() {
      closed = true;
      waiting.length = 0;
      if (running) { running.ctl.abort(); await running.done; }
    },
  };
}
