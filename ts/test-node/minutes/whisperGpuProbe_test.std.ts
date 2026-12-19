// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { strict as assert } from 'node:assert';

import {
  WHISPER_GPU_PROBE_FAILED_LABEL,
  buildWhisperGpuAcceleration,
  createWhisperGpuProbeCache,
  shouldUseGpuForTranscription,
  type WhisperGpuProbeOutcome,
} from '../../minutes/whisperGpuProbe.std.ts';

const GTX = {
  index: 0,
  name: 'Vulkan0',
  description: 'NVIDIA GeForce GTX 1060 6GB',
  type: 'gpu',
  memory_total: 6e9,
};

describe('minutes/whisperGpuProbe', () => {
  describe('createWhisperGpuProbeCache', () => {
    it('runs the probe only once per app run', async () => {
      let runs = 0;
      const get = createWhisperGpuProbeCache(async () => {
        runs += 1;
        return { kind: 'ok', devices: [GTX] };
      });
      const [a, b] = await Promise.all([get(), get()]);
      await get();
      assert.equal(runs, 1);
      assert.equal(a, b);
    });

    it('turns a crashed probe into a failed outcome and reports it', async () => {
      const reasons = new Array<string>();
      const get = createWhisperGpuProbeCache(
        async () => ({
          kind: 'failed',
          reason: 'GPU sonda skončila neočekávaně (kód 139)',
        }),
        reason => reasons.push(reason)
      );
      const outcome = await get();
      assert.equal(outcome.kind, 'failed');
      assert.deepEqual(reasons, ['GPU sonda skončila neočekávaně (kód 139)']);
    });

    it('treats a rejected probe (e.g. fork error) as failed', async () => {
      const get = createWhisperGpuProbeCache(async () => {
        throw new Error('fork failed');
      });
      assert.deepEqual(await get(), { kind: 'failed', reason: 'fork failed' });
    });
  });

  describe('buildWhisperGpuAcceleration', () => {
    it('does not need the probe when GPU is off', () => {
      const result = buildWhisperGpuAcceleration(false, 0, undefined);
      assert.equal(result.useGpuRequested, false);
      assert.equal(result.statusLabel, 'CPU (GPU vypnuto v nastavení)');
    });

    it('lists probed devices', () => {
      const result = buildWhisperGpuAcceleration(true, 0, {
        kind: 'ok',
        devices: [GTX],
      });
      assert.equal(result.gpuDeviceCount, 1);
      assert.equal(result.statusLabel, 'GPU — NVIDIA GeForce GTX 1060 6GB');
      assert.equal(result.gpuProbeFailed, undefined);
    });

    it('shows an unverifiable CPU state after a crash or timeout', () => {
      const failed: WhisperGpuProbeOutcome = {
        kind: 'failed',
        reason: 'GPU sonda neodpověděla do 10000 ms',
      };
      const result = buildWhisperGpuAcceleration(true, 0, failed);
      assert.equal(result.statusLabel, WHISPER_GPU_PROBE_FAILED_LABEL);
      assert.equal(result.gpuProbeFailed, true);
      assert.equal(result.devices.length, 0);
    });

    it('keeps GPU use when the module cannot enumerate devices', () => {
      const result = buildWhisperGpuAcceleration(true, 0, {
        kind: 'unsupported',
      });
      assert.equal(result.statusLabel, 'GPU (stav nelze ověřit)');
      assert.equal(shouldUseGpuForTranscription(true, result), true);
    });
  });

  describe('shouldUseGpuForTranscription', () => {
    it('falls back to CPU after a failed probe', () => {
      assert.equal(
        shouldUseGpuForTranscription(true, { gpuProbeFailed: true }),
        false
      );
    });

    it('respects the user setting otherwise', () => {
      assert.equal(shouldUseGpuForTranscription(true, {}), true);
      assert.equal(shouldUseGpuForTranscription(false, {}), false);
    });
  });
});
