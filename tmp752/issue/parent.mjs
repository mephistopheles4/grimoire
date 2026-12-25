import { parentPort } from 'node:worker_threads'
import './tla.mjs'

parentPort.postMessage('running')
const end = Date.now() + 3000
while (Date.now() < end);
