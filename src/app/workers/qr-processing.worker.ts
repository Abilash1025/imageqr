/// <reference lib="webworker" />

/**
 * Reserved worker entry for heavy batch CRC / payload preparation.
 * The main thread currently yields with setTimeout between batches;
 * this worker can be expanded for larger offline jobs.
 */
addEventListener('message', (event: MessageEvent<{ type: string; payload?: unknown }>) => {
  const { type, payload } = event.data;
  switch (type) {
    case 'ping':
      postMessage({ type: 'pong', payload });
      break;
    default:
      postMessage({ type: 'error', payload: `Unknown worker message: ${type}` });
      break;
  }
});
