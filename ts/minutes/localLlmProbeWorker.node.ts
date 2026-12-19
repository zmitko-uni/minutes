// Copyright 2026 Minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

// Utility-process entry: loads node-llama-cpp's native binding with the
// requested gpu option. If the GPU driver crashes while loading it, only this
// process dies (see localLlmProbe.std.ts).

import type { LocalLlmGpuOption } from './localLlmProbe.std.ts';

export type LocalLlmProbeRequest = Readonly<{
  type: 'probe-llama';
  gpu: LocalLlmGpuOption;
}>;

export type LocalLlmProbeMessage =
  | Readonly<{ type: 'llama-ready'; gpu: string | false }>
  | Readonly<{ type: 'error'; message: string }>;

function post(message: LocalLlmProbeMessage): void {
  process.parentPort.postMessage(message);
}

async function probe(gpu: LocalLlmGpuOption): Promise<void> {
  const { getLlama } = await import('node-llama-cpp');
  const llama = await getLlama({ gpu });
  const loadedGpu = llama.gpu;
  post({ type: 'llama-ready', gpu: loadedGpu === false ? false : loadedGpu });
  await llama.dispose().catch(() => undefined);
}

process.parentPort.on('message', event => {
  const request = event.data as LocalLlmProbeRequest | undefined;
  if (request?.type !== 'probe-llama') {
    return;
  }
  probe(request.gpu).catch((error: unknown) => {
    post({
      type: 'error',
      message:
        error instanceof Error ? error.message : 'node-llama-cpp se nenačetl.',
    });
  });
});
