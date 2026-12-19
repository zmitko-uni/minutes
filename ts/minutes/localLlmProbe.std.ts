// Copyright 2026 Minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * node-llama-cpp loads a native binding (Vulkan/CUDA/Metal or CPU) on the
 * first getLlama(). A broken GPU driver can segfault while loading it, which
 * would take down the Electron main process. Minutes therefore probes the
 * runtime in a throwaway utility process first: GPU auto-detection, then a
 * CPU-only fallback. The main process only ever calls getLlama with the gpu
 * option the probe proved safe.
 */

export const LOCAL_LLM_PROBE_TIMEOUT_MS = 60_000;

/** Value passed to node-llama-cpp `getLlama({ gpu })`. */
export type LocalLlmGpuOption = 'auto' | false;

export type LocalLlmProbeResult =
  | Readonly<{ kind: 'ok'; gpu: string | false }>
  | Readonly<{ kind: 'failed'; reason: string }>;

export type LocalLlmRuntimeStatus = Readonly<{
  ready: boolean;
  /** `gpu` when a GPU binding loaded, `cpu` for the CPU-only binding. */
  mode?: 'gpu' | 'cpu';
  /** gpu option the main process may use; absent when not ready. */
  gpuOption?: LocalLlmGpuOption;
  /** Name of the GPU backend (vulkan, cuda, metal) when mode is gpu. */
  gpuBackend?: string;
  /** Czech, user-facing note (CPU fallback reason or unavailability). */
  message?: string;
  /** Technical reasons from the failed probes, for the log. */
  error?: string;
}>;

export const LOCAL_LLM_CPU_FALLBACK_MESSAGE_CS =
  'GPU pro lokální model nelze ověřit — model poběží na CPU (pomaleji).';
export const LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS =
  'Lokální model na tomto počítači nejde spustit (načtení node-llama-cpp selhalo i bez GPU). Použijte AI poskytovatele v cloudu.';
/**
 * node-llama-cpp's Windows binaries need a recent Visual C++ runtime; with an
 * old system msvcp140.dll (e.g. 14.28) loading them crashes even on CPU.
 */
export const LOCAL_LLM_WINDOWS_VC_RUNTIME_HINT_CS =
  'Na Windows obvykle pomůže nainstalovat aktuální Microsoft Visual C++ Redistributable (x64) a restartovat Minutes.';

export function getLocalLlmUnavailableMessage(platform: string): string {
  return platform === 'win32'
    ? `${LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS} ${LOCAL_LLM_WINDOWS_VC_RUNTIME_HINT_CS}`
    : LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS;
}

export type LocalLlmProbeRunner = (
  gpu: LocalLlmGpuOption
) => Promise<LocalLlmProbeResult>;

/** GPU auto-detection first, then CPU only; never throws. */
export async function resolveLocalLlmRuntime(
  runProbe: LocalLlmProbeRunner,
  platform = ''
): Promise<LocalLlmRuntimeStatus> {
  const auto = await safeProbe(runProbe, 'auto');
  if (auto.kind === 'ok') {
    return auto.gpu === false
      ? { ready: true, mode: 'cpu', gpuOption: false }
      : { ready: true, mode: 'gpu', gpuOption: 'auto', gpuBackend: auto.gpu };
  }

  const cpu = await safeProbe(runProbe, false);
  if (cpu.kind === 'ok') {
    return {
      ready: true,
      mode: 'cpu',
      gpuOption: false,
      message: LOCAL_LLM_CPU_FALLBACK_MESSAGE_CS,
      error: `GPU: ${auto.reason}`,
    };
  }

  return {
    ready: false,
    message: getLocalLlmUnavailableMessage(platform),
    error: `GPU: ${auto.reason}; CPU: ${cpu.reason}`,
  };
}

async function safeProbe(
  runProbe: LocalLlmProbeRunner,
  gpu: LocalLlmGpuOption
): Promise<LocalLlmProbeResult> {
  try {
    return await runProbe(gpu);
  } catch (error) {
    return {
      kind: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Runs the resolution once per app run and shares the result. */
export function createLocalLlmRuntimeCache(
  runProbe: LocalLlmProbeRunner,
  onResolved?: (status: LocalLlmRuntimeStatus) => void,
  platform = ''
): Readonly<{
  get: () => Promise<LocalLlmRuntimeStatus>;
  reset: () => void;
}> {
  let pending: Promise<LocalLlmRuntimeStatus> | null = null;
  return {
    get: () => {
      if (!pending) {
        pending = resolveLocalLlmRuntime(runProbe, platform).then(status => {
          onResolved?.(status);
          return status;
        });
      }
      return pending;
    },
    reset: () => {
      pending = null;
    },
  };
}
