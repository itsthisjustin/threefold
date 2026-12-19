// Inside a worker thread: the browser worker globals, then the worker module.
import { register } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
register('./hooks.mjs', import.meta.url);
await import('./env.mjs');
const self = globalThis;
self.self = self;
const listeners = [];
self.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn); };
self.postMessage = (data, transfer) => parentPort.postMessage(data, Array.isArray(transfer) ? transfer : transfer?.transfer);
parentPort.on('message', (data) => {
  const ev = { data };
  if (typeof self.onmessage === 'function') self.onmessage(ev);
  for (const fn of listeners) fn(ev);
});
await import(workerData.url);
