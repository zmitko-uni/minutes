// Copyright 2026 Signal Messenger, LLC
// SPDX-License-Identifier: AGPL-3.0-only

import { isKeylessAiProvider, type AiProvider } from './aiSettings.std.ts';

type AiApiKeyReader = (provider: AiProvider) => Promise<string | null>;

export async function resolveCallSummaryCredential(
  provider: AiProvider,
  readApiKey: AiApiKeyReader
): Promise<string | null> {
  if (isKeylessAiProvider(provider)) {
    return '';
  }

  return readApiKey(provider);
}
