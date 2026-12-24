// The entry of the worker, built by itself and embedded in the page.
import { createRunner } from './runner.js';

const receive = createRunner((reply) => self.postMessage(reply));
self.onmessage = (event) => receive(event.data);
self.postMessage({ type: 'ready' });
