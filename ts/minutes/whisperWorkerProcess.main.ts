// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { join } from 'node:path';

import { utilityProcess } from 'electron';

import { getAppRootDir } from '../util/appRootDir.main.ts';
import {
  onTranscriptionJobCancelled,
  TranscriptionCancelledError,
} from './transcriptionCancel.main.ts';
import type {
  WhisperWorkerMessage,
  WhisperWorkerProbeMessage,
  WhisperWorkerProbeRequest,
  WhisperWorkerRequest,
  WhisperWorkerSegment,
} from './whisperWorker.node.ts';
import {
  WHISPER_GPU_PROBE_TIMEOUT_MS,
  type WhisperGpuProbeOutcome,
} from './whisperGpuProbe.std.ts';

export type WhisperWorkerResult = Readonly<{
  segments: ReadonlyArray<WhisperWorkerSegment>;
  language?: string;
}>;

const WORKER_SCRIPT_PATH = ['bundles', 'workers', 'minutesWhisper.js'] as const;

/**
 * Enumerates whisper GPU devices in a throwaway utility process. A crashing
 * GPU driver (segfault) or a hang only ends that process; the outcome is then
 * `failed` and the caller falls back to CPU.
 */
export function probeWhisperGpuDevicesInProcess(
  timeoutMs = WHISPER_GPU_PROBE_TIMEOUT_MS
): Promise<WhisperGpuProbeOutcome> {
  return new Promise<WhisperGpuProbeOutcome>(resolve => {
    let child: ReturnType<typeof utilityProcess.fork>;
    try {
      child = utilityProcess.fork(
        join(getAppRootDir(), ...WORKER_SCRIPT_PATH),
        [],
        { serviceName: 'minutes-whisper-gpu-probe' }
      );
    } catch (error) {
      resolve({
        kind: 'failed',
        reason: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    let settled = false;
    const finish = (outcome: WhisperGpuProbeOutcome): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      child.kill();
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      finish({
        kind: 'failed',
        reason: `GPU sonda neodpověděla do ${timeoutMs} ms`,
      });
    }, timeoutMs);

    child.on('message', (message: WhisperWorkerProbeMessage) => {
      if (message.type === 'gpu-devices') {
        finish({ kind: 'ok', devices: message.devices });
      } else if (message.type === 'gpu-unsupported') {
        finish({ kind: 'unsupported' });
      } else {
        finish({ kind: 'failed', reason: message.message });
      }
    });
    child.once('exit', code => {
      finish({
        kind: 'failed',
        reason: `GPU sonda skončila neočekávaně (kód ${String(code)})`,
      });
    });

    const request: WhisperWorkerProbeRequest = { type: 'probe-gpu' };
    child.postMessage(request);
  });
}

/**
 * Runs one whisper transcription in a separate utility process. Calling
 * `cancelTranscriptionJob(jobId)` kills that process immediately, so a running
 * transcription stops without waiting for the current decode step to finish.
 */
export function runWhisperTranscribeInProcess(options: {
  jobId: string | undefined;
  request: Omit<WhisperWorkerRequest, 'type' | 'pcmf32'>;
  pcmf32: Float32Array;
  onProgress?: (percent: number) => void;
}): Promise<WhisperWorkerResult> {
  return new Promise<WhisperWorkerResult>((resolve, reject) => {
    const child = utilityProcess.fork(
      join(getAppRootDir(), ...WORKER_SCRIPT_PATH),
      [],
      { serviceName: 'minutes-whisper' }
    );

    let settled = false;
    let unsubscribeCancel: () => void = () => undefined;

    const finish = (settle: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      unsubscribeCancel();
      child.kill();
      settle();
    };

    unsubscribeCancel = onTranscriptionJobCancelled(options.jobId, () => {
      finish(() => reject(new TranscriptionCancelledError()));
    });

    child.on('message', (message: WhisperWorkerMessage) => {
      if (message.type === 'progress') {
        options.onProgress?.(message.percent);
        return;
      }
      if (message.type === 'done') {
        finish(() =>
          resolve({ segments: message.segments, language: message.language })
        );
        return;
      }
      finish(() => reject(new Error(message.message)));
    });

    child.once('exit', code => {
      finish(() =>
        reject(
          new Error(`Whisper proces skončil neočekávaně (kód ${String(code)}).`)
        )
      );
    });

    const request: WhisperWorkerRequest = {
      ...options.request,
      type: 'transcribe',
      pcmf32: options.pcmf32,
    };
    // Electron's utilityProcess.postMessage can only transfer MessagePorts, so
    // the PCM is structured-cloned to the worker.
    child.postMessage(request);
  });
}
