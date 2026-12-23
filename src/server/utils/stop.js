// Stopping AI work. A person can stop a chat reply, a guideline job or an audit; the work's AbortSignal is passed
// down to the AI call (ai/llm.js) and the website reader (web/siteCrawler.js), which throw StoppedError.
export class StoppedError extends Error {
  constructor(message = 'Stopped.') {
    super(message);
    this.name = 'StoppedError';
    this.userFacing = true;
    this.stopped = true;
  }
}

export const isStopped = (e) => !!e?.stopped;

export function throwIfStopped(signal) {
  if (signal?.aborted) throw new StoppedError();
}
