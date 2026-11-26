// This worker only parses PDF data. No viewer, document script or remote resource runs.
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
  console[method] = () => {}
globalThis.fetch = () => Promise.reject(new Error('LOCAL_EXTRACTION_ONLY'))
await import('pdfjs-dist/build/pdf.worker.mjs')
globalThis.postMessage({ documentWorkerReady: true })
export {}
