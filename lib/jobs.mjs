// One job at a time, up to maxPending normal jobs waiting; a job that throws never stops the queue.
// Background jobs wait in their own lane (up to maxBackground), behind every normal job, and never count against maxPending.
export function createJobs({ maxPending = 3, maxBackground = 6 } = {}) {
  const waiting = [];
  const waitingBg = [];
  let running = null; // { key, ctl, done, background }
  let closed = false;

  function pump() {
    if (running || closed || !(waiting.length || waitingBg.length)) return;
    const background = !waiting.length;
    const { key, fn } = background ? waitingBg.shift() : waiting.shift();
    const ctl = new AbortController();
    const done = Promise.resolve().then(() => fn(ctl.signal)).catch(() => {}).then(() => { running = null; pump(); });
    running = { key, ctl, done, background };
  }

  const has = (key) => running?.key === key || waiting.some((w) => w.key === key) || waitingBg.some((w) => w.key === key);
  const canAccept = (background = false) => !closed && (background ? waitingBg.length < maxBackground : !running || waiting.length < maxPending);

  return {
    submit(key, fn, { background = false } = {}) {
      if (closed) return 'full';
      if (has(key)) return 'duplicate';
      if (!canAccept(background)) return 'full';
      const started = !running;
      (background ? waitingBg : waiting).push({ key, fn });
      pump();
      return started ? 'started' : 'queued';
    },
    canAccept, has,
    size: () => waiting.length + waitingBg.length + (running ? 1 : 0),
    busy: () => running !== null,
    lanes: () => ({ normal: waiting.length + (running && !running.background ? 1 : 0), background: waitingBg.length + (running?.background ? 1 : 0) }),
    async shutdown() {
      closed = true;
      waiting.length = 0; waitingBg.length = 0;
      if (running) { running.ctl.abort(); await running.done; }
    },
  };
}
