// Copyright 2026 Minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { createLogger } from '../logging/log.std.ts';
import { resetNodeLlamaCppLoader } from './loadNodeLlamaCpp.main.ts';
import {
  createLocalLlmRuntimeCache,
  LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS,
  type LocalLlmGpuOption,
  type LocalLlmRuntimeStatus,
} from './localLlmProbe.std.ts';
import { probeLocalLlmInProcess } from './localLlmProbeProcess.main.ts';

const log = createLogger('minutes/localLlmRuntime');

// Never call getLlama() in the main process before this probe proved which
// binding is safe: a crashing GPU driver would take the whole app down.
const runtimeCache = createLocalLlmRuntimeCache(
  gpu => probeLocalLlmInProcess(gpu),
  status => {
    if (!status.ready) {
      log.warn(`local LLM runtime unavailable: ${status.error ?? ''}`);
    } else if (status.error) {
      log.warn(
        `local LLM GPU probe failed, falling back to CPU: ${status.error}`
      );
    } else {
      log.info(
        `node-llama-cpp runtime is available (${status.mode}${status.gpuBackend ? `: ${status.gpuBackend}` : ''})`
      );
    }
  },
  process.platform
);

export function resetLocalLlmRuntimeCheck(): void {
  runtimeCache.reset();
  resetNodeLlamaCppLoader();
}

export function checkLocalLlmRuntime(): Promise<LocalLlmRuntimeStatus> {
  return runtimeCache.get();
}

/** gpu option for getLlama() in the main process; throws when unavailable. */
export async function getLocalLlmGpuOption(): Promise<LocalLlmGpuOption> {
  const status = await checkLocalLlmRuntime();
  if (!status.ready || status.gpuOption === undefined) {
    throw new Error(status.message ?? LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS);
  }
  return status.gpuOption;
}
