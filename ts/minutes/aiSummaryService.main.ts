// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import {
  DEFAULT_AI_SUMMARY_STYLE,
  getAiProviderDefinition,
  type AiProvider,
  type AiSummaryStyle,
} from './aiSettings.std.ts';
import {
  generateAnthropicSummary,
  testAnthropicConnection,
} from './anthropicSummary.main.ts';
import {
  generateGeminiSummary,
  listGeminiModels,
  testGeminiConnection,
} from './geminiSummary.main.ts';
import {
  generateClaudeCliText,
  testClaudeCliConnection,
} from './claudeCliSummary.main.ts';
import {
  generateLocalLlmSummary,
  testLocalLlmConnection,
} from './localLlmExtension.main.ts';
import {
  generateOpenAiChatCompletion,
  testOpenAiConnection,
} from './openaiSummary.main.ts';
import {
  generatePerplexitySummary,
  testPerplexityConnection,
} from './perplexitySummary.main.ts';
import {
  AI_OPINION_MAX_TOKENS,
  buildAiOpinionPrompts,
} from './aiOpinionPrompts.std.ts';
import {
  buildChatSummaryPrompts,
  buildUnreadConversationPrompts,
  getAiChatSummaryLimits,
  sanitizeAiChatSummary,
} from './aiSummaryPrompts.std.ts';

export async function generateUnreadConversationSummaryForProvider(options: {
  provider: AiProvider;
  apiKey: string;
  model: string;
  outputLanguage: string;
  conversationTitle: string;
  unreadCount: number;
  transcript: string;
}): Promise<string> {
  const { systemPrompt, userPrompt } = buildUnreadConversationPrompts(options);

  const raw = await generateAiTextForProvider({
    provider: options.provider,
    apiKey: options.apiKey,
    model: options.model,
    systemPrompt,
    userPrompt,
    temperature: 0.2,
    maxTokens: 900,
  });

  return raw.trim() === 'SKIP' ? raw.trim() : sanitizeAiChatSummary(raw);
}

export async function generateAiSummaryForProvider(options: {
  provider: AiProvider;
  apiKey: string;
  model: string;
  outputLanguage: string;
  conversationTitle: string;
  scopeLabel: string;
  transcript: string;
  style?: AiSummaryStyle;
  customInstructions?: string;
  systemPromptOverride?: string;
  userPromptOverride?: string;
}): Promise<string> {
  const style = options.style ?? DEFAULT_AI_SUMMARY_STYLE;
  const limits = getAiChatSummaryLimits(style);
  const { systemPrompt, userPrompt } =
    options.systemPromptOverride && options.userPromptOverride
      ? {
          systemPrompt: options.systemPromptOverride,
          userPrompt: options.userPromptOverride,
        }
      : buildChatSummaryPrompts({
          outputLanguage: options.outputLanguage,
          conversationTitle: options.conversationTitle,
          scopeLabel: options.scopeLabel,
          transcript: options.transcript,
          style,
          customInstructions: options.customInstructions,
        });

  const raw = await generateAiTextForProvider({
    provider: options.provider,
    apiKey: options.apiKey,
    model: options.model,
    systemPrompt,
    userPrompt,
    temperature: 0.2,
    maxTokens: limits.maxTokens,
  });

  return sanitizeAiChatSummary(raw, limits);
}

export async function generateAiOpinionForProvider(options: {
  provider: AiProvider;
  apiKey: string;
  model: string;
  outputLanguage: string;
  conversationTitle: string;
  messageAuthorLabel: string;
  messageText: string;
  isNoteToSelf: boolean;
}): Promise<string> {
  const { systemPrompt, userPrompt } = buildAiOpinionPrompts({
    outputLanguage: options.outputLanguage,
    conversationTitle: options.conversationTitle,
    messageAuthorLabel: options.messageAuthorLabel,
    messageText: options.messageText,
    isNoteToSelf: options.isNoteToSelf,
  });

  return generateAiTextForProvider({
    provider: options.provider,
    apiKey: options.apiKey,
    model: options.model,
    systemPrompt,
    userPrompt,
    temperature: 0.35,
    maxTokens: AI_OPINION_MAX_TOKENS,
  });
}

export async function generateAiTextForProvider(options: {
  provider: AiProvider;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
}): Promise<string> {
  const maxTokens = options.maxTokens ?? 2000;
  const temperature = options.temperature ?? 0.2;

  switch (options.provider) {
    case 'google':
      return generateGeminiSummary({
        apiKey: options.apiKey,
        model: options.model,
        systemPrompt: options.systemPrompt,
        userPrompt: options.userPrompt,
        maxOutputTokens: maxTokens,
        temperature,
      });
    case 'anthropic':
      return generateAnthropicSummary({
        apiKey: options.apiKey,
        model: options.model,
        systemPrompt: options.systemPrompt,
        userPrompt: options.userPrompt,
        maxTokens,
        temperature,
      });
    case 'perplexity':
      return generatePerplexitySummary({
        apiKey: options.apiKey,
        model: options.model,
        systemPrompt: options.systemPrompt,
        userPrompt: options.userPrompt,
        maxTokens,
        temperature,
      });
    case 'claude-cli':
      return generateClaudeCliText({
        model: options.model,
        systemPrompt: options.systemPrompt,
        userPrompt: options.userPrompt,
      });
    case 'local':
      return generateLocalLlmSummary({
        modelFileName: options.model,
        systemPrompt: options.systemPrompt,
        userPrompt: options.userPrompt,
        maxTokens,
        temperature,
      });
    case 'openai':
    default:
      return generateOpenAiChatCompletion({
        apiKey: options.apiKey,
        model: options.model,
        systemPrompt: options.systemPrompt,
        userPrompt: options.userPrompt,
        temperature,
        maxTokens,
      });
  }
}

export async function testAiConnectionForProvider(options: {
  provider: AiProvider;
  apiKey: string;
  model: string;
}): Promise<string> {
  switch (options.provider) {
    case 'google':
      return testGeminiConnection(options);
    case 'anthropic':
      return testAnthropicConnection(options);
    case 'perplexity':
      return testPerplexityConnection(options);
    case 'local':
      return testLocalLlmConnection({ modelFileName: options.model });
    case 'claude-cli':
      return testClaudeCliConnection({ model: options.model });
    case 'openai':
    default:
      return testOpenAiConnection(options);
  }
}

/**
 * Vrátí seznam modelů pro UI. U Google Gemini se při dostupném klíči
 * doplní živý výpis z API; jinak kurátorovaný fallback.
 */
export async function listAiModelsForProvider(options: {
  provider: AiProvider;
  apiKey?: string | null;
}): Promise<ReadonlyArray<string>> {
  if (options.provider === 'google') {
    return listGeminiModels({ apiKey: options.apiKey });
  }
  return getAiProviderDefinition(options.provider).models;
}
