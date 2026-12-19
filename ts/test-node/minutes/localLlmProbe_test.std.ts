// Copyright 2026 Minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { assert } from 'chai';

import {
  createLocalLlmRuntimeCache,
  LOCAL_LLM_CPU_FALLBACK_MESSAGE_CS,
  LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS,
  LOCAL_LLM_WINDOWS_VC_RUNTIME_HINT_CS,
  resolveLocalLlmRuntime,
  type LocalLlmGpuOption,
  type LocalLlmProbeResult,
} from '../../minutes/localLlmProbe.std.ts';

function runner(
  results: Partial<Record<'auto' | 'cpu', LocalLlmProbeResult | Error>>
): {
  calls: Array<LocalLlmGpuOption>;
  run: (gpu: LocalLlmGpuOption) => Promise<LocalLlmProbeResult>;
} {
  const calls: Array<LocalLlmGpuOption> = [];
  return {
    calls,
    run: async gpu => {
      calls.push(gpu);
      const result = results[gpu === false ? 'cpu' : 'auto'];
      if (result instanceof Error) {
        throw result;
      }
      if (!result) {
        throw new Error(`unexpected probe ${String(gpu)}`);
      }
      return result;
    },
  };
}

const CRASH: LocalLlmProbeResult = {
  kind: 'failed',
  reason: 'sonda node-llama-cpp skončila neočekávaně (kód 3221225477)',
};

describe('localLlmProbe', () => {
  it('uses the GPU binding when auto-detection loads one', async () => {
    const probe = runner({ auto: { kind: 'ok', gpu: 'vulkan' } });
    const status = await resolveLocalLlmRuntime(probe.run);
    assert.deepEqual(status, {
      ready: true,
      mode: 'gpu',
      gpuOption: 'auto',
      gpuBackend: 'vulkan',
    });
    assert.deepEqual(probe.calls, ['auto']);
  });

  it('reports CPU mode without a warning when auto-detection finds no GPU', async () => {
    const probe = runner({ auto: { kind: 'ok', gpu: false } });
    const status = await resolveLocalLlmRuntime(probe.run);
    assert.deepEqual(status, { ready: true, mode: 'cpu', gpuOption: false });
    assert.deepEqual(probe.calls, ['auto']);
  });

  it('falls back to CPU when the GPU probe process crashes', async () => {
    const probe = runner({ auto: CRASH, cpu: { kind: 'ok', gpu: false } });
    const status = await resolveLocalLlmRuntime(probe.run);
    assert.isTrue(status.ready);
    assert.strictEqual(status.mode, 'cpu');
    assert.strictEqual(status.gpuOption, false);
    assert.strictEqual(status.message, LOCAL_LLM_CPU_FALLBACK_MESSAGE_CS);
    assert.include(status.error ?? '', '3221225477');
    assert.deepEqual(probe.calls, ['auto', false]);
  });

  it('falls back to CPU when the GPU probe times out', async () => {
    const probe = runner({
      auto: { kind: 'failed', reason: 'sonda neodpověděla do 60000 ms' },
      cpu: { kind: 'ok', gpu: false },
    });
    const status = await resolveLocalLlmRuntime(probe.run);
    assert.strictEqual(status.gpuOption, false);
    assert.include(status.error ?? '', '60000 ms');
  });

  it('marks the runtime unavailable when the CPU probe fails too', async () => {
    const probe = runner({ auto: CRASH, cpu: new Error('fork failed') });
    const status = await resolveLocalLlmRuntime(probe.run);
    assert.isFalse(status.ready);
    assert.isUndefined(status.gpuOption);
    assert.strictEqual(status.message, LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS);
    assert.include(status.error ?? '', 'fork failed');
  });

  it('adds the Visual C++ runtime hint on Windows', async () => {
    const probe = runner({ auto: CRASH, cpu: CRASH });
    const status = await resolveLocalLlmRuntime(probe.run, 'win32');
    assert.isFalse(status.ready);
    assert.include(status.message ?? '', LOCAL_LLM_RUNTIME_UNAVAILABLE_MESSAGE_CS);
    assert.include(status.message ?? '', LOCAL_LLM_WINDOWS_VC_RUNTIME_HINT_CS);
  });

  it('probes once per app run and can be reset', async () => {
    const probe = runner({ auto: { kind: 'ok', gpu: 'cuda' } });
    let resolvedCount = 0;
    const cache = createLocalLlmRuntimeCache(probe.run, () => {
      resolvedCount += 1;
    });
    const [first, second] = await Promise.all([cache.get(), cache.get()]);
    assert.strictEqual(first, second);
    assert.deepEqual(probe.calls, ['auto']);
    assert.strictEqual(resolvedCount, 1);

    cache.reset();
    await cache.get();
    assert.deepEqual(probe.calls, ['auto', 'auto']);
  });
});
