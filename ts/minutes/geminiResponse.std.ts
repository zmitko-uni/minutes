// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

export type GeminiResponsePart = Readonly<{
  text?: string;
  /** Thinking models (Gemini 2.5+/3) can return thought summaries as parts. */
  thought?: boolean;
}>;

export type GeminiCandidate = Readonly<{
  content?: { parts?: ReadonlyArray<GeminiResponsePart> };
  finishReason?: string;
}>;

/**
 * Gemini 2.5+/3 models spend "thinking" tokens out of `maxOutputTokens`.
 * With a tight limit (e.g. 1100 for brief chat summaries) the thinking eats
 * almost the whole budget and the visible answer stops mid-word at a point
 * that varies with how long the model thought (#85). Output length is still
 * bounded by the prompt rules and `sanitizeAiChatSummary`.
 */
export const GEMINI_THINKING_TOKEN_HEADROOM = 8192;

export function getGeminiMaxOutputTokens(requested: number): number {
  return requested + GEMINI_THINKING_TOKEN_HEADROOM;
}

export class GeminiTruncatedResponseError extends Error {
  override name = 'GeminiTruncatedResponseError';
}

export type GeminiCandidateText = Readonly<{
  text: string;
  finishReason: string | undefined;
}>;

/** Joins every visible text part; a response is often split across parts. */
export function getGeminiCandidateText(
  candidate: GeminiCandidate | undefined
): GeminiCandidateText {
  const text = (candidate?.content?.parts ?? [])
    .filter(part => !part.thought && typeof part.text === 'string')
    .map(part => part.text)
    .join('')
    .trim();
  return { text, finishReason: candidate?.finishReason };
}

/**
 * Returns the full answer, or throws instead of handing back an answer that
 * was cut off by the output token limit.
 */
export function requireCompleteGeminiText(
  candidate: GeminiCandidate | undefined
): string {
  const { text, finishReason } = getGeminiCandidateText(candidate);
  if (finishReason === 'MAX_TOKENS') {
    throw new GeminiTruncatedResponseError(
      'Gemini odpověď byla useknuta limitem výstupních tokenů. Zkuste to znovu nebo zvolte jiný model.'
    );
  }
  if (!text) {
    throw new Error('Gemini returned an empty summary');
  }
  return text;
}
