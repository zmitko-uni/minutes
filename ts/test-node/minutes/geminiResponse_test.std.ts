// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { strict as assert } from 'node:assert';

import {
  GEMINI_THINKING_TOKEN_HEADROOM,
  GeminiTruncatedResponseError,
  getGeminiCandidateText,
  getGeminiMaxOutputTokens,
  requireCompleteGeminiText,
} from '../../minutes/geminiResponse.std.ts';

describe('minutes/geminiResponse (#85)', () => {
  it('joins every text part instead of only the first one', () => {
    const { text } = getGeminiCandidateText({
      content: {
        parts: [{ text: 'Shrnutí:\nTým řešil př' }, { text: 'echod na beta.' }],
      },
      finishReason: 'STOP',
    });
    assert.equal(text, 'Shrnutí:\nTým řešil přechod na beta.');
  });

  it('skips thought parts', () => {
    const text = requireCompleteGeminiText({
      content: {
        parts: [
          { text: 'Let me think about the transcript…', thought: true },
          { text: 'Shrnutí:\nHotovo.' },
        ],
      },
      finishReason: 'STOP',
    });
    assert.equal(text, 'Shrnutí:\nHotovo.');
  });

  it('refuses an answer cut off by the token limit', () => {
    assert.throws(
      () =>
        requireCompleteGeminiText({
          content: { parts: [{ text: 'Shrnutí:\nTým řešil př' }] },
          finishReason: 'MAX_TOKENS',
        }),
      GeminiTruncatedResponseError
    );
  });

  it('rejects an empty answer', () => {
    assert.throws(
      () => requireCompleteGeminiText({ content: { parts: [] } }),
      /empty summary/
    );
  });

  it('leaves room for thinking tokens', () => {
    assert.equal(
      getGeminiMaxOutputTokens(1100),
      1100 + GEMINI_THINKING_TOKEN_HEADROOM
    );
  });
});
