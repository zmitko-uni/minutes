// Copyright 2026 Minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { join } from 'node:path';

import { utilityProcess } from 'electron';

import { getAppRootDir } from '../util/appRootDir.main.ts';
import {
  LOCAL_LLM_PROBE_TIMEOUT_MS,
  type LocalLlmGpuOption,
  type LocalLlmProbeResult,
} from './localLlmProbe.std.ts';
import type {
  LocalLlmProbeMessage,
  LocalLlmProbeRequest,
} from './localLlmProbeWorker.node.ts';

const PROBE_SCRIPT_PATH = [
  'bundles',
  'workers',
  'minutesLocalLlmProbe.js',
] as const;

/**
 * Loads node-llama-cpp with the given gpu option in a throwaway utility
 * process. A segfault, error or hang there resolves to `failed`.
 */
export function probeLocalLlmInProcess(
  gpu: LocalLlmGpuOption,
  timeoutMs = LOCAL_LLM_PROBE_TIMEOUT_MS
): Promise<LocalLlmProbeResult> {
  return new Promise<LocalLlmProbeResult>(resolve => {
    let child: ReturnType<typeof utilityProcess.fork>;
    try {
      child = utilityProcess.fork(
        join(getAppRootDir(), ...PROBE_SCRIPT_PATH),
        [],
        { serviceName: 'minutes-local-llm-probe' }
      );
    } catch (error) {
      resolve({
        kind: 'failed',
        reason: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    let settled = false;
    const finish = (result: LocalLlmProbeResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      child.kill();
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish({
        kind: 'failed',
        reason: `sonda node-llama-cpp neodpověděla do ${timeoutMs} ms`,
      });
    }, timeoutMs);

    child.on('message', (message: LocalLlmProbeMessage) => {
      if (message.type === 'llama-ready') {
        finish({ kind: 'ok', gpu: message.gpu });
      } else {
        finish({ kind: 'failed', reason: message.message });
      }
    });
    child.once('exit', code => {
      finish({
        kind: 'failed',
        reason: `sonda node-llama-cpp skončila neočekávaně (kód ${String(code)})`,
      });
    });

    const request: LocalLlmProbeRequest = { type: 'probe-llama', gpu };
    child.postMessage(request);
  });
}
