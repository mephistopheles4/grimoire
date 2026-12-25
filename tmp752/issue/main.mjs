import { Worker } from 'node:worker_threads'
import { once } from 'node:events'

const worker = new Worker(new URL('./parent.mjs', import.meta.url))
await once(worker, 'message')
await worker.terminate()
console.log('terminated without crashing')
