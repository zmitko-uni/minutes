// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import {
  DEFAULT_LOCAL_LLM_MODEL,
  LOCAL_LLM_MODEL_CATALOG,
  getLocalLlmModelLabel,
} from './localLlmSettings.std.ts';

export type AiProvider =
  | 'openai'
  | 'google'
  | 'anthropic'
  | 'perplexity'
  | 'local'
  | 'claude-cli';

export type AiProviderDefinition = Readonly<{
  id: AiProvider;
  label: string;
  keyLabel: string;
  keyPlaceholder: string;
  keyHelpUrl: string;
  keyHelpLabel: string;
  models: ReadonlyArray<string>;
  defaultModel: string;
  billingNote: string;
  /** Cloud poskytovatelé vyžadují API klíč; lokální ne. */
  requiresApiKey: boolean;
}>;

export const AI_PROVIDER_DEFINITIONS: ReadonlyArray<AiProviderDefinition> = [
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT)',
    keyLabel: 'OpenAI API klíč',
    keyPlaceholder: 'sk-…',
    keyHelpUrl: 'https://platform.openai.com/api-keys',
    keyHelpLabel: 'platform.openai.com/api-keys',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    defaultModel: 'gpt-4o-mini',
    billingNote:
      'Fakturace na OpenAI účtu. Pro nízké náklady doporučujeme gpt-4o-mini.',
    requiresApiKey: true,
  },
  {
    id: 'google',
    label: 'Google Gemini',
    keyLabel: 'Gemini API klíč',
    keyPlaceholder: 'AIza…',
    keyHelpUrl: 'https://aistudio.google.com/apikey',
    keyHelpLabel: 'aistudio.google.com/apikey',
    models: [
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3.1-flash-lite',
      'gemini-2.5-pro',
    ],
    defaultModel: 'gemini-3.5-flash-lite',
    billingNote:
      'Fakturace v Google AI Studio. Pro nízké náklady doporučujeme gemini-3.5-flash-lite. Seznam modelů lze obnovit z API klíče.',
    requiresApiKey: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    keyLabel: 'Anthropic API klíč',
    keyPlaceholder: 'sk-ant-…',
    keyHelpUrl: 'https://console.anthropic.com/settings/keys',
    keyHelpLabel: 'console.anthropic.com',
    models: [
      'claude-haiku-4-5',
      'claude-sonnet-5',
      'claude-sonnet-4-6',
      'claude-opus-5',
    ],
    defaultModel: 'claude-haiku-4-5',
    billingNote:
      'Fakturace na Anthropic účtu. Haiku je nejlevnější volba, Opus nejdražší.',
    requiresApiKey: true,
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    keyLabel: 'Perplexity API klíč',
    keyPlaceholder: 'pplx-…',
    keyHelpUrl: 'https://www.perplexity.ai/settings/api',
    keyHelpLabel: 'perplexity.ai → API',
    models: ['sonar', 'sonar-pro'],
    defaultModel: 'sonar',
    billingNote:
      'Fakturace v Perplexity API Portal (prepaid kredity). Pro sumarizaci chatu bez webu doporučujeme sonar.',
    requiresApiKey: true,
  },
  {
    id: 'local',
    label: 'Lokální LLM (Gemma)',
    keyLabel: '',
    keyPlaceholder: '',
    keyHelpUrl: '',
    keyHelpLabel: '',
    models: LOCAL_LLM_MODEL_CATALOG.map(model => model.fileName),
    defaultModel: DEFAULT_LOCAL_LLM_MODEL.fileName,
    billingNote:
      'Model běží lokálně na vašem počítači. Nejdřív stáhněte a aktivujte model níže.',
    requiresApiKey: false,
  },
  {
    id: 'claude-cli',
    label: 'Claude (předplatné, Claude Code CLI)',
    keyLabel: '',
    keyPlaceholder: '',
    keyHelpUrl: 'https://claude.com/product/claude-code',
    keyHelpLabel: 'claude.com/product/claude-code',
    models: ['haiku', 'sonnet', 'opus'],
    defaultModel: 'sonnet',
    billingNote:
      'Použije vaše předplatné Claude (Pro/Max) přes nainstalovaný Claude Code. Spouští se bez přístupu k souborům a nástrojům. Nejdřív se přihlaste příkazem claude v terminálu.',
    requiresApiKey: false,
  },
];

/** Poskytovatel nepoužívá API klíč (lokální model nebo předplatné přes CLI). */
export function isKeylessAiProvider(provider: AiProvider): boolean {
  return !getAiProviderDefinition(provider).requiresApiKey;
}

export function normalizeAiProvider(
  value: unknown,
  fallback: AiProvider
): AiProvider {
  return AI_PROVIDER_DEFINITIONS.some(def => def.id === value)
    ? (value as AiProvider)
    : fallback;
}

const DEFAULT_AI_PROVIDER = AI_PROVIDER_DEFINITIONS[0]!;

export type AiOutputLanguageOption = Readonly<{
  code: string;
  /** Popisek v UI (selectbox). */
  label: string;
  /** Název jazyka pro AI prompt. */
  promptLabel: string;
}>;

export const AI_OUTPUT_LANGUAGE_OPTIONS: ReadonlyArray<AiOutputLanguageOption> =
  [
    { code: 'cs', label: 'Česky', promptLabel: 'čeština' },
    { code: 'en', label: 'Anglicky', promptLabel: 'English' },
    { code: 'sk', label: 'Slovensky', promptLabel: 'slovenčina' },
    { code: 'de', label: 'Německy', promptLabel: 'Deutsch' },
    { code: 'pl', label: 'Polsky', promptLabel: 'polština' },
  ];

export function normalizeAiOutputLanguage(code: string): string {
  const normalized = code.trim().toLowerCase();
  if (!normalized) {
    return DEFAULT_AI_SETTINGS.outputLanguage;
  }
  const known = AI_OUTPUT_LANGUAGE_OPTIONS.find(
    option => option.code === normalized
  );
  return known?.code ?? DEFAULT_AI_SETTINGS.outputLanguage;
}

export function getAiOutputLanguageLabel(code: string): string {
  const normalized = normalizeAiOutputLanguage(code);
  const option = AI_OUTPUT_LANGUAGE_OPTIONS.find(
    item => item.code === normalized
  );
  return option?.promptLabel ?? normalized;
}

export function getAiOutputLanguageUiLabel(code: string): string {
  const normalized = normalizeAiOutputLanguage(code);
  const option = AI_OUTPUT_LANGUAGE_OPTIONS.find(
    item => item.code === normalized
  );
  return option?.label ?? normalized;
}

export function isCzechAiOutputLanguage(code: string): boolean {
  return normalizeAiOutputLanguage(code) === 'cs';
}

export type AiSummaryStyle = 'brief' | 'detailed' | 'smart' | 'custom';

export const DEFAULT_AI_SUMMARY_STYLE: AiSummaryStyle = 'brief';

export const AI_CUSTOM_SUMMARY_INSTRUCTIONS_MAX_CHARS = 4000;

export type AiSummaryStyleOption = Readonly<{
  id: AiSummaryStyle;
  label: string;
  description: string;
}>;

export const AI_SUMMARY_STYLE_OPTIONS: ReadonlyArray<AiSummaryStyleOption> = [
  {
    id: 'brief',
    label: 'Stručný',
    description:
      'Krátké shrnutí (pár vět) a jen explicitní úkoly — výchozí chování.',
  },
  {
    id: 'detailed',
    label: 'Detailní',
    description:
      'Pokryje průběh diskuze a u každého úkolu kdo, co a termín, pokud zazněl.',
  },
  {
    id: 'smart',
    label: 'Smart',
    description:
      'Délku a podrobnost zvolí podle rozsahu přepisu (krátký stand-up vs. dlouhý meeting).',
  },
  {
    id: 'custom',
    label: 'Vlastní',
    description:
      'Doplníte vlastní instrukce. Formát zprávy v Signalu zůstane stejný.',
  },
];

export function normalizeAiSummaryStyle(value: unknown): AiSummaryStyle {
  if (
    value === 'brief' ||
    value === 'detailed' ||
    value === 'smart' ||
    value === 'custom'
  ) {
    return value;
  }
  return DEFAULT_AI_SUMMARY_STYLE;
}

export function clampCustomSummaryInstructions(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.slice(0, AI_CUSTOM_SUMMARY_INSTRUCTIONS_MAX_CHARS);
}

export function getAiProviderDefinition(
  provider: AiProvider
): AiProviderDefinition {
  const found = AI_PROVIDER_DEFINITIONS.find(def => def.id === provider);
  if (!found) {
    return DEFAULT_AI_PROVIDER;
  }
  return found;
}

export function formatAiModelDisplayLabel(
  provider: AiProvider,
  model: string
): string {
  if (provider === 'local') {
    return getLocalLlmModelLabel(model);
  }
  return `${getAiProviderDefinition(provider).label} · ${model}`;
}

export function formatAiSummaryProgressMessage(
  provider: AiProvider,
  model: string
): string {
  return `Generuji AI shrnutí… (${formatAiModelDisplayLabel(provider, model)})`;
}

export type AiProviderKeyStatus = Readonly<{
  hasApiKey: boolean;
  apiKeyMasked: string | null;
}>;

export type AiSettingsPublic = Readonly<{
  aiEnabled: boolean;
  provider: AiProvider;
  model: string;
  outputLanguage: string;
  /** Aktivní poskytovatel — zda má klíč */
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  /** Stav klíčů pro všechny poskytovatele */
  keyStatusByProvider: Readonly<
    Partial<Record<AiProvider, AiProviderKeyStatus>>
  >;
  /** Naposledy zvolený model pro každého poskytovatele */
  modelsByProvider: Readonly<Partial<Record<AiProvider, string>>>;
  /** Po přepisu Whisperem opravit zjevné chyby rozpoznání pomocí AI */
  transcriptCorrectionEnabled: boolean;
  /** Výchozí režim AI shrnutí chatů a hovorů */
  summaryStyle: AiSummaryStyle;
  /** Doplňující instrukce pro režim Vlastní */
  customSummaryInstructions: string;
}>;

export type AiSettingsSaveInput = Readonly<{
  aiEnabled: boolean;
  provider: AiProvider;
  model: string;
  outputLanguage: string;
  transcriptCorrectionEnabled: boolean;
  summaryStyle: AiSummaryStyle;
  customSummaryInstructions: string;
  /**
   * Per-provider API keys.
   * - non-empty string = uložit nový klíč
   * - empty string = smazat uložený klíč
   * - undefined / absent = ponechat stávající
   */
  apiKeys?: Partial<Record<AiProvider, string | undefined>>;
  /** @deprecated use apiKeys */
  apiKey?: string;
}>;

export const DEFAULT_AI_SETTINGS: AiSettingsPublic = {
  aiEnabled: false,
  provider: 'openai',
  model: 'gpt-4o-mini',
  outputLanguage: 'cs',
  hasApiKey: false,
  apiKeyMasked: null,
  keyStatusByProvider: {},
  modelsByProvider: {},
  transcriptCorrectionEnabled: true,
  summaryStyle: DEFAULT_AI_SUMMARY_STYLE,
  customSummaryInstructions: '',
};

/** @deprecated use AI_PROVIDER_DEFINITIONS */
export const OPENAI_MODEL_OPTIONS = DEFAULT_AI_PROVIDER.models;

export type OpenAiModelOption = (typeof OPENAI_MODEL_OPTIONS)[number];
