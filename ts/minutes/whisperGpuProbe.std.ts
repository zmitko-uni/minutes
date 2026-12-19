// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import type {
  WhisperGpuAccelerationPublic,
  WhisperGpuDevicePublic,
} from './callSummaryExtension.std.ts';

/**
 * whisper-cpp-node's `getGpuDevices()` initialises Vulkan/CUDA natively. With
 * a broken GPU driver it segfaults, which no try/catch can stop; called in the
 * main process it killed Minutes right after start. The enumeration therefore
 * runs in the whisper utility process and its outcome is cached here.
 */
export const WHISPER_GPU_PROBE_TIMEOUT_MS = 10_000;

export type WhisperRawGpuDevice = Readonly<{
  index: number;
  name?: string;
  description?: string;
  type?: string;
  memory_total?: number;
}>;

export type WhisperGpuProbeOutcome =
  | Readonly<{ kind: 'ok'; devices: ReadonlyArray<WhisperRawGpuDevice> }>
  /** The native module has no getGpuDevices(); GPU use is not affected. */
  | Readonly<{ kind: 'unsupported' }>
  /** The probe process crashed, timed out or reported an error. */
  | Readonly<{ kind: 'failed'; reason: string }>;

export type WhisperGpuProbeRunner = () => Promise<WhisperGpuProbeOutcome>;

/** Runs the probe at most once per app run; concurrent callers share it. */
export function createWhisperGpuProbeCache(
  runProbe: WhisperGpuProbeRunner,
  onFailure?: (reason: string) => void
): () => Promise<WhisperGpuProbeOutcome> {
  let pending: Promise<WhisperGpuProbeOutcome> | undefined;
  return () => {
    pending ??= runProbe().then(
      outcome => {
        if (outcome.kind === 'failed') {
          onFailure?.(outcome.reason);
        }
        return outcome;
      },
      (error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        onFailure?.(reason);
        return { kind: 'failed', reason } as const;
      }
    );
    return pending;
  };
}

function formatGpuMemoryGb(bytes: number): string | null {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

export function toGpuDevicePublic(
  device: WhisperRawGpuDevice
): WhisperGpuDevicePublic {
  const description =
    device.description?.trim() || device.name?.trim() || 'Grafická karta';
  const type =
    device.type === 'gpu' || device.type === 'igpu' ? device.type : 'unknown';
  const memoryTotalBytes =
    typeof device.memory_total === 'number' &&
    Number.isFinite(device.memory_total)
      ? device.memory_total
      : 0;
  const typeLabel =
    type === 'igpu' ? 'iGPU' : type === 'gpu' ? 'GPU' : 'adapter';
  const memoryLabel = formatGpuMemoryGb(memoryTotalBytes);
  const label = memoryLabel
    ? `${description} (${typeLabel}, ${memoryLabel})`
    : `${description} (${typeLabel})`;

  return {
    index: device.index,
    name: device.name?.trim() || `GPU${device.index}`,
    description,
    type,
    memoryTotalBytes,
    label,
  };
}

export function emptyGpuAcceleration(
  useGpuRequested: boolean,
  statusLabel: string,
  selectedGpuDeviceIndex = 0
): WhisperGpuAccelerationPublic {
  return {
    useGpuRequested,
    gpuDeviceCount: 0,
    primaryGpuDescription: null,
    selectedGpuDeviceIndex,
    selectedGpuDescription: null,
    devices: [],
    statusLabel,
  };
}

export const WHISPER_GPU_PROBE_FAILED_LABEL =
  'CPU (stav GPU nelze ověřit — přepis poběží na CPU)';

export function buildWhisperGpuAcceleration(
  useGpuRequested: boolean,
  selectedGpuDeviceIndex: number,
  outcome: WhisperGpuProbeOutcome | undefined
): WhisperGpuAccelerationPublic {
  const requestedIndex = Math.max(0, Math.round(selectedGpuDeviceIndex));
  if (!useGpuRequested || outcome == null) {
    return emptyGpuAcceleration(
      false,
      'CPU (GPU vypnuto v nastavení)',
      requestedIndex
    );
  }
  if (outcome.kind === 'unsupported') {
    return emptyGpuAcceleration(
      true,
      'GPU (stav nelze ověřit)',
      requestedIndex
    );
  }
  if (outcome.kind === 'failed') {
    return {
      ...emptyGpuAcceleration(
        true,
        WHISPER_GPU_PROBE_FAILED_LABEL,
        requestedIndex
      ),
      gpuProbeFailed: true,
    };
  }

  const devices = outcome.devices.map(toGpuDevicePublic);
  if (devices.length === 0) {
    return emptyGpuAcceleration(
      true,
      'CPU (GPU nenalezena — zkontrolujte ovladač)',
      requestedIndex
    );
  }

  const selected =
    devices.find(device => device.index === requestedIndex) ?? devices[0]!;
  const primary = devices[0]!;
  const statusLabel =
    devices.length > 1
      ? `GPU — ${selected.description} (${devices.indexOf(selected) + 1}/${devices.length})`
      : `GPU — ${selected.description}`;

  return {
    useGpuRequested: true,
    gpuDeviceCount: devices.length,
    primaryGpuDescription: primary.description,
    selectedGpuDeviceIndex: selected.index,
    selectedGpuDescription: selected.description,
    devices,
    statusLabel,
  };
}

/** GPU decoding only when requested and the probe did not crash. */
export function shouldUseGpuForTranscription(
  useGpuRequested: boolean,
  gpuAcceleration: Pick<WhisperGpuAccelerationPublic, 'gpuProbeFailed'>
): boolean {
  return useGpuRequested && gpuAcceleration.gpuProbeFailed !== true;
}
