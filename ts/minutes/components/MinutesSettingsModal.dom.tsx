// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { ipcRenderer } from 'electron';

import { AxoButton } from '../../axo/AxoButton.dom.tsx';
import { AxoDialog } from '../../axo/AxoDialog.dom.tsx';
import { AxoSelect } from '../../axo/menus/AxoSelect.dom.tsx';
import { AxoSwitch } from '../../axo/AxoSwitch.dom.tsx';
import { tw } from '../../axo/tw.dom.tsx';
import { drop } from '../../util/drop.std.ts';
import { openLinkInWebBrowser } from '../../util/openLinkInWebBrowser.dom.ts';
import { formatAppDialogTitle } from '../branding.std.ts';
import {
  AI_PROVIDER_DEFINITIONS,
  AI_OUTPUT_LANGUAGE_OPTIONS,
  DEFAULT_AI_SETTINGS,
  getAiProviderDefinition,
  isKeylessAiProvider,
  normalizeAiOutputLanguage,
  normalizeAiSummaryStyle,
  type AiProvider,
  type AiProviderDefinition,
  type AiSettingsPublic,
  type AiSummaryStyle,
} from '../aiSettings.std.ts';
import { AI_LOCAL_MODEL_SAVE_BLOCKED_MESSAGE_CS } from '../aiUserMessages.std.ts';
import { formatUserFacingError } from '../friendlyError.std.ts';
import { MinutesSummaryStyleFields } from './MinutesSummaryStyleFields.dom.tsx';
import {
  getAiSettings,
  listAiModels,
  saveAiSettings,
  testAiSettings,
} from '../aiSettingsService.preload.ts';
import {
  getLocalLlmExtensionState,
  isLocalLlmExtensionActive,
} from '../localLlmExtensionService.preload.ts';
import { localLlmExtensionEvents } from '../localLlmExtensionEvents.std.ts';
import { MinutesDraggableDialogHeader } from './MinutesDraggableSurface.dom.tsx';
import { MinutesLocalLlmPanel } from './MinutesLocalLlmPanel.dom.tsx';
import {
  MINUTES_FORM_CONTROL_CLASS,
  MINUTES_FORM_FIELDSET_BORDER_CLASS,
} from './minutesFormControls.dom.ts';
import { useDialogBodyMaxHeight } from './useDialogBodyMaxHeight.dom.ts';

type Props = Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>;

type ApiKeyDrafts = Partial<Record<AiProvider, string>>;
type RemoveKeyFlags = Partial<Record<AiProvider, boolean>>;

/**
 * Test posílá modelu jen „Reply with exactly: OK“, takže jeho odpověď sama
 * uživateli nic neřekne. Hlásíme proto poskytovatele, model a dobu odezvy.
 */
function formatSummaryTestResult(options: {
  providerLabel: string;
  model: string;
  durationMs: number;
  reply: string;
}): string {
  const seconds = (options.durationMs / 1000).toFixed(1).replace('.', ',');
  const base = `Sumarizace funguje — ${options.providerLabel}, model ${options.model} odpověděl za ${seconds} s.`;
  const reply = options.reply.trim();
  if (reply.length === 0 || /\bok\b/i.test(reply)) {
    return base;
  }
  return `${base} Odpověď modelu: „${reply}“`;
}

function resolveModelForProvider(
  settings: AiSettingsPublic,
  nextProvider: AiProvider,
  availableModels?: ReadonlyArray<string>
): string {
  const def = getAiProviderDefinition(nextProvider);
  const saved = settings.modelsByProvider[nextProvider];
  const known = availableModels ?? def.models;
  if (saved && (known.includes(saved) || nextProvider !== 'local')) {
    if (nextProvider === 'local' && !known.includes(saved)) {
      return def.defaultModel;
    }
    return saved;
  }
  return def.defaultModel;
}

function providerOptionSuffix(
  def: AiProviderDefinition,
  loaded: AiSettingsPublic
): string {
  if (def.id === 'local') {
    return getLocalLlmExtensionState().activated ? ' ✓' : '';
  }
  if (def.id === 'claude-cli') {
    return loaded.provider === 'claude-cli' && loaded.hasApiKey ? ' ✓' : '';
  }
  return loaded.keyStatusByProvider[def.id]?.hasApiKey ? ' ✓' : '';
}

type ProviderApiKeyFieldProps = Readonly<{
  def: AiProviderDefinition;
  loaded: AiSettingsPublic;
  draft: string;
  markedForRemoval: boolean;
  onDraftChange: (value: string) => void;
  onMarkRemove: () => void;
  onUnmarkRemove: () => void;
}>;

function ProviderApiKeyField({
  def,
  loaded,
  draft,
  markedForRemoval,
  onDraftChange,
  onMarkRemove,
  onUnmarkRemove,
}: ProviderApiKeyFieldProps): JSX.Element {
  const keyStatus = loaded.keyStatusByProvider[def.id];
  const hasSavedKey = keyStatus?.hasApiKey ?? false;

  let placeholder = def.keyPlaceholder;
  if (markedForRemoval) {
    placeholder = 'Klíč bude po uložení odstraněn';
  } else if (hasSavedKey && draft.length === 0) {
    placeholder = `Uloženo (${keyStatus?.apiKeyMasked ?? '••••'})`;
  }

  return (
    <label className={tw('flex flex-col gap-1')}>
      <span>{def.keyLabel}</span>
      <input
        type="password"
        autoComplete="off"
        className={tw(
          MINUTES_FORM_CONTROL_CLASS,
          'w-full not-forced-colors:outline-none focus:border-tertiary'
        )}
        placeholder={placeholder}
        value={draft}
        disabled={markedForRemoval}
        onChange={event => onDraftChange(event.target.value)}
      />
      <span className={tw('text-label-small opacity-70')}>
        Klíč získáte na{' '}
        <button
          type="button"
          className={tw('underline')}
          onClick={() => {
            openLinkInWebBrowser(def.keyHelpUrl);
          }}
        >
          {def.keyHelpLabel}
        </button>
        . Prázdné pole = ponechat stávající klíč.
        {hasSavedKey && !markedForRemoval && (
          <>
            {' '}
            <button
              type="button"
              className={tw('underline')}
              onClick={onMarkRemove}
            >
              Odstranit uložený klíč
            </button>
          </>
        )}
        {markedForRemoval && (
          <>
            {' '}
            <button
              type="button"
              className={tw('underline')}
              onClick={onUnmarkRemove}
            >
              Zrušit odstranění
            </button>
          </>
        )}
      </span>
    </label>
  );
}

export function MinutesSettingsModal({
  open,
  onOpenChange,
}: Props): JSX.Element | null {
  const [loaded, setLoaded] = useState<AiSettingsPublic>(DEFAULT_AI_SETTINGS);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [provider, setProvider] = useState<AiProvider>(
    DEFAULT_AI_SETTINGS.provider
  );
  const [model, setModel] = useState(DEFAULT_AI_SETTINGS.model);
  const [outputLanguage, setOutputLanguage] = useState(
    DEFAULT_AI_SETTINGS.outputLanguage
  );
  const [transcriptCorrectionEnabled, setTranscriptCorrectionEnabled] =
    useState(DEFAULT_AI_SETTINGS.transcriptCorrectionEnabled);
  const [summaryStyle, setSummaryStyle] = useState<AiSummaryStyle>(
    DEFAULT_AI_SETTINGS.summaryStyle
  );
  const [customSummaryInstructions, setCustomSummaryInstructions] = useState(
    DEFAULT_AI_SETTINGS.customSummaryInstructions
  );
  const [apiKeyDrafts, setApiKeyDrafts] = useState<ApiKeyDrafts>({});
  const [removeKeyFlags, setRemoveKeyFlags] = useState<RemoveKeyFlags>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [localLlmState, setLocalLlmState] = useState(
    getLocalLlmExtensionState()
  );
  const [availableModels, setAvailableModels] = useState<ReadonlyArray<string>>(
    () => getAiProviderDefinition(DEFAULT_AI_SETTINGS.provider).models
  );
  const dialogBodyMaxHeight = useDialogBodyMaxHeight(open);
  const [isLoadingModels, setIsLoadingModels] = useState(false);

  const providerDef = useMemo(
    () => getAiProviderDefinition(provider),
    [provider]
  );

  const refreshAvailableModels = useCallback(
    async (options: {
      nextProvider: AiProvider;
      draftApiKey?: string;
      preferSavedModel?: boolean;
      loadedSettings: AiSettingsPublic;
    }) => {
      const {
        nextProvider,
        draftApiKey,
        preferSavedModel = true,
        loadedSettings,
      } = options;
      if (isKeylessAiProvider(nextProvider)) {
        const models = getAiProviderDefinition(nextProvider).models;
        setAvailableModels(models);
        if (nextProvider !== 'local') {
          setModel(
            resolveModelForProvider(loadedSettings, nextProvider, models)
          );
        }
        return models;
      }

      setIsLoadingModels(true);
      try {
        const models = await listAiModels({
          provider: nextProvider,
          apiKey:
            draftApiKey && draftApiKey.trim().length > 0
              ? draftApiKey.trim()
              : undefined,
        });
        setAvailableModels(models);
        if (preferSavedModel) {
          setModel(
            resolveModelForProvider(loadedSettings, nextProvider, models)
          );
        } else {
          setModel(prev =>
            models.includes(prev) ? prev : (models[0] ?? prev)
          );
        }
        return models;
      } catch {
        const fallback = getAiProviderDefinition(nextProvider).models;
        setAvailableModels(fallback);
        return fallback;
      } finally {
        setIsLoadingModels(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    drop(
      (async () => {
        const settings = await getAiSettings();
        setLoaded(settings);
        setAiEnabled(settings.aiEnabled);
        setProvider(settings.provider);
        setModel(settings.model);
        setOutputLanguage(normalizeAiOutputLanguage(settings.outputLanguage));
        setTranscriptCorrectionEnabled(settings.transcriptCorrectionEnabled);
        setSummaryStyle(normalizeAiSummaryStyle(settings.summaryStyle));
        setCustomSummaryInstructions(settings.customSummaryInstructions);
        setApiKeyDrafts({});
        setRemoveKeyFlags({});
        setStatusMessage(null);

        await refreshAvailableModels({
          nextProvider: settings.provider,
          loadedSettings: settings,
        });
      })()
    );
  }, [open, refreshAvailableModels]);

  useEffect(() => {
    return localLlmExtensionEvents.on(setLocalLlmState);
  }, []);

  const localModelReady =
    localLlmState.activated &&
    localLlmState.modelReady &&
    localLlmState.runtimeReady &&
    localLlmState.modelFileName === model;
  const cannotEnableAiWithLocal =
    provider === 'local' && aiEnabled && !localModelReady;

  const handleProviderChange = useCallback(
    (nextProvider: AiProvider) => {
      setProvider(nextProvider);
      drop(
        refreshAvailableModels({
          nextProvider,
          draftApiKey: apiKeyDrafts[nextProvider],
          loadedSettings: loaded,
        })
      );
    },
    [apiKeyDrafts, loaded, refreshAvailableModels]
  );

  const handleRefreshModels = useCallback(() => {
    setStatusMessage(null);
    drop(
      (async () => {
        const models = await refreshAvailableModels({
          nextProvider: provider,
          draftApiKey: apiKeyDrafts[provider],
          preferSavedModel: false,
          loadedSettings: loaded,
        });
        setStatusMessage(
          provider === 'google'
            ? `Seznam modelů obnoven (${models.length}).`
            : `Seznam modelů: ${models.length}.`
        );
      })()
    );
  }, [apiKeyDrafts, loaded, provider, refreshAvailableModels]);

  const buildApiKeysPayload = useCallback((): Partial<
    Record<AiProvider, string | undefined>
  > => {
    const apiKeys: Partial<Record<AiProvider, string | undefined>> = {};
    for (const def of AI_PROVIDER_DEFINITIONS) {
      if (removeKeyFlags[def.id]) {
        apiKeys[def.id] = '';
        continue;
      }
      const draft = apiKeyDrafts[def.id];
      if (draft !== undefined && draft.trim().length > 0) {
        apiKeys[def.id] = draft.trim();
      }
    }
    return apiKeys;
  }, [apiKeyDrafts, removeKeyFlags]);

  const handleSave = useCallback(() => {
    if (cannotEnableAiWithLocal) {
      setStatusMessage(AI_LOCAL_MODEL_SAVE_BLOCKED_MESSAGE_CS);
      return;
    }

    setIsBusy(true);
    setStatusMessage(null);
    drop(
      (async () => {
        try {
          const saved = await saveAiSettings({
            aiEnabled,
            provider,
            model,
            outputLanguage,
            transcriptCorrectionEnabled,
            summaryStyle,
            customSummaryInstructions,
            apiKeys: buildApiKeysPayload(),
          });
          setLoaded(saved);
          setApiKeyDrafts({});
          setStatusMessage('Nastavení uloženo.');
          onOpenChange(false);
        } catch (error) {
          setStatusMessage(formatUserFacingError(error));
        } finally {
          setIsBusy(false);
        }
      })()
    );
  }, [
    aiEnabled,
    buildApiKeysPayload,
    cannotEnableAiWithLocal,
    model,
    onOpenChange,
    outputLanguage,
    provider,
    summaryStyle,
    customSummaryInstructions,
    transcriptCorrectionEnabled,
  ]);

  const handleTest = useCallback(() => {
    if (provider === 'local' && !isLocalLlmExtensionActive(model)) {
      setStatusMessage(AI_LOCAL_MODEL_SAVE_BLOCKED_MESSAGE_CS);
      return;
    }

    setIsBusy(true);
    setStatusMessage(null);
    drop(
      (async () => {
        try {
          const draftKey = apiKeyDrafts[provider]?.trim();
          const startedAt = Date.now();
          const result = await testAiSettings({
            provider,
            model,
            apiKey: draftKey && draftKey.length > 0 ? draftKey : undefined,
          });
          setStatusMessage(
            formatSummaryTestResult({
              providerLabel: getAiProviderDefinition(provider).label,
              model,
              durationMs: Date.now() - startedAt,
              reply: result.message,
            })
          );
        } catch (error) {
          setStatusMessage(formatUserFacingError(error));
        } finally {
          setIsBusy(false);
        }
      })()
    );
  }, [apiKeyDrafts, model, provider]);

  if (!open) {
    return null;
  }

  const providerDraft = apiKeyDrafts[provider] ?? '';
  const providerMarkedForRemoval = removeKeyFlags[provider] ?? false;

  return (
    <AxoDialog.Root open={open} onOpenChange={onOpenChange}>
      <AxoDialog.Content size="lg" escape="cancel-is-noop">
        <MinutesDraggableDialogHeader positionKey="ai-settings">
          <AxoDialog.Title>
            {formatAppDialogTitle('Nastavení AI')}
          </AxoDialog.Title>
          <AxoDialog.Close />
        </MinutesDraggableDialogHeader>
        <AxoDialog.Body maxHeight={dialogBodyMaxHeight}>
          <AxoDialog.Description>
            <p className={tw('text-label-medium mb-4 opacity-90')}>
              Nastavte, jak Minutes vytváří AI shrnutí chatů a hovorů. Cloud
              poskytovatelé vyžadují API klíč; lokální Gemma běží jen na vašem
              počítači; Claude Code CLI použije vaše předplatné Claude.
            </p>
          </AxoDialog.Description>

          <div className={tw('flex flex-col gap-5')}>
            <label className={tw('flex items-center justify-between gap-3')}>
              <span>Povolit AI shrnutí</span>
              <AxoSwitch.Root
                checked={aiEnabled}
                onCheckedChange={checked => {
                  if (
                    checked &&
                    provider === 'local' &&
                    !isLocalLlmExtensionActive(model)
                  ) {
                    setStatusMessage(AI_LOCAL_MODEL_SAVE_BLOCKED_MESSAGE_CS);
                    return;
                  }
                  setAiEnabled(checked);
                }}
              />
            </label>

            <label className={tw('flex items-center justify-between gap-3')}>
              <span>Opravit přepis hovoru pomocí AI</span>
              <AxoSwitch.Root
                checked={transcriptCorrectionEnabled}
                disabled={!aiEnabled}
                onCheckedChange={setTranscriptCorrectionEnabled}
              />
            </label>
            <p className={tw('text-label-small -mt-2 opacity-70')}>
              Po lokálním Whisper přepisu opraví zjevné chyby rozpoznání řeči.
              Použije stejného poskytovatele jako shrnutí níže.
            </p>

            <fieldset
              className={tw(
                'm-0 flex flex-col gap-4 rounded-md border border-solid p-4',
                MINUTES_FORM_FIELDSET_BORDER_CLASS
              )}
            >
              <legend className={tw('text-label-medium px-1 font-medium')}>
                Aktivní poskytovatel pro sumarizaci
              </legend>

              <label className={tw('flex flex-col gap-1')}>
                <span>Jazyk shrnutí</span>
                <AxoSelect.Root
                  value={outputLanguage}
                  onValueChange={value =>
                    setOutputLanguage(normalizeAiOutputLanguage(value))
                  }
                >
                  <AxoSelect.Trigger width="full" placeholder="Jazyk shrnutí" />
                  <AxoSelect.Content position="dropdown">
                    {AI_OUTPUT_LANGUAGE_OPTIONS.map(option => (
                      <AxoSelect.Item
                        key={option.code}
                        value={option.code}
                        textValue={option.label}
                      >
                        <AxoSelect.ItemText>{option.label}</AxoSelect.ItemText>
                      </AxoSelect.Item>
                    ))}
                  </AxoSelect.Content>
                </AxoSelect.Root>
                <span className={tw('text-label-small opacity-70')}>
                  Jazyk, ve kterém AI sepíše shrnutí chatů a hovorů.
                </span>
              </label>

              <MinutesSummaryStyleFields
                outputLanguage={outputLanguage}
                summaryStyle={summaryStyle}
                customInstructions={customSummaryInstructions}
                onSummaryStyleChange={setSummaryStyle}
                onCustomInstructionsChange={setCustomSummaryInstructions}
              />

              <label className={tw('flex flex-col gap-1')}>
                <span>Poskytovatel</span>
                <AxoSelect.Root
                  value={provider}
                  onValueChange={value =>
                    handleProviderChange(value as AiProvider)
                  }
                >
                  <AxoSelect.Trigger width="full" placeholder="Poskytovatel" />
                  <AxoSelect.Content position="dropdown">
                    {AI_PROVIDER_DEFINITIONS.map(def => (
                      <AxoSelect.Item
                        key={def.id}
                        value={def.id}
                        textValue={def.label}
                      >
                        <AxoSelect.ItemText>
                          {def.label}
                          {providerOptionSuffix(def, loaded)}
                        </AxoSelect.ItemText>
                      </AxoSelect.Item>
                    ))}
                  </AxoSelect.Content>
                </AxoSelect.Root>
                <span className={tw('text-label-small opacity-70')}>
                  {providerDef.billingNote}
                </span>
              </label>

              {provider === 'local' ? (
                <>
                  <MinutesLocalLlmPanel
                    embedded
                    selectedModelFileName={model}
                    onSelectedModelChange={setModel}
                  />
                  {aiEnabled && !localModelReady && (
                    <p className={tw('text-label-small text-label-primary')}>
                      {AI_LOCAL_MODEL_SAVE_BLOCKED_MESSAGE_CS}
                    </p>
                  )}
                </>
              ) : (
                <div className={tw('flex flex-col gap-4')}>
                  <label className={tw('flex flex-col gap-1')}>
                    <span>Model</span>
                    <AxoSelect.Root
                      disabled={isLoadingModels}
                      value={
                        availableModels.includes(model)
                          ? model
                          : (availableModels[0] ?? model)
                      }
                      onValueChange={setModel}
                    >
                      <AxoSelect.Trigger width="full" placeholder="Model" />
                      <AxoSelect.Content position="dropdown">
                        {(availableModels.includes(model)
                          ? availableModels
                          : [model, ...availableModels]
                        ).map(option => (
                          <AxoSelect.Item
                            key={option}
                            value={option}
                            textValue={option}
                          >
                            <AxoSelect.ItemText>{option}</AxoSelect.ItemText>
                          </AxoSelect.Item>
                        ))}
                      </AxoSelect.Content>
                    </AxoSelect.Root>
                    <span className={tw('text-label-small opacity-70')}>
                      {provider === 'google' ? (
                        <>
                          U Gemini lze seznam modelů obnovit z API (klíč musí
                          být vyplněný nebo už uložený).{' '}
                          <button
                            type="button"
                            className={tw('underline')}
                            disabled={isBusy || isLoadingModels}
                            onClick={handleRefreshModels}
                          >
                            {isLoadingModels
                              ? 'Načítám…'
                              : 'Obnovit seznam modelů'}
                          </button>
                        </>
                      ) : (
                        'Levnější modely jsou v seznamu výše.'
                      )}
                    </span>
                  </label>

                  {provider === 'claude-cli' ? (
                    <p className={tw('text-label-small opacity-70')}>
                      Nainstalujte Claude Code (nativní instalátor z{' '}
                      {providerDef.keyHelpLabel}) a jednou spusťte v terminálu
                      příkaz <code>claude</code> pro přihlášení účtem s
                      předplatným. Minutes pak Claude Code volá bez přístupu k
                      souborům, příkazům i MCP; přepis chatu dostane jen jako
                      text. Funkci ověříte tlačítkem Otestovat summarizaci.
                    </p>
                  ) : (
                    <ProviderApiKeyField
                      def={providerDef}
                      loaded={loaded}
                      draft={providerDraft}
                      markedForRemoval={providerMarkedForRemoval}
                      onDraftChange={value => {
                        setApiKeyDrafts(prev => ({
                          ...prev,
                          [provider]: value,
                        }));
                        if (value.length > 0) {
                          setRemoveKeyFlags(prev => ({
                            ...prev,
                            [provider]: false,
                          }));
                        }
                      }}
                      onMarkRemove={() => {
                        setRemoveKeyFlags(prev => ({
                          ...prev,
                          [provider]: true,
                        }));
                        setApiKeyDrafts(prev => ({
                          ...prev,
                          [provider]: '',
                        }));
                      }}
                      onUnmarkRemove={() => {
                        setRemoveKeyFlags(prev => ({
                          ...prev,
                          [provider]: false,
                        }));
                      }}
                    />
                  )}
                </div>
              )}

              <div className={tw('flex flex-wrap gap-2')}>
                <AxoButton.Root
                  variant="strong-secondary"
                  size="sm"
                  disabled={isBusy}
                  onClick={handleTest}
                >
                  Otestovat summarizaci
                </AxoButton.Root>
              </div>
            </fieldset>

            <p className={tw('text-label-small opacity-70')}>
              Klíče u ostatních poskytovatelů zůstávají uložené — přepněte
              poskytovatele výše a doplňte klíč, pokud ho chcete používat
              později. Uložení probíhá šifrovaně přes safeStorage OS.
            </p>
          </div>
        </AxoDialog.Body>
        <AxoDialog.Footer>
          {statusMessage && (
            <AxoDialog.FooterContent>
              <p className={tw('text-label-small')} role="status">
                {statusMessage}
              </p>
            </AxoDialog.FooterContent>
          )}
          <AxoDialog.Actions>
            <AxoDialog.Action
              variant="strong-primary"
              disabled={isBusy || cannotEnableAiWithLocal}
              onClick={handleSave}
            >
              Uložit
            </AxoDialog.Action>
          </AxoDialog.Actions>
        </AxoDialog.Footer>
      </AxoDialog.Content>
    </AxoDialog.Root>
  );
}

export function MinutesSettingsHost(): JSX.Element {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handler = (): void => {
      setOpen(true);
    };
    ipcRenderer.on('minutes:open-settings', handler);
    return () => {
      ipcRenderer.removeListener('minutes:open-settings', handler);
    };
  }, []);

  return <MinutesSettingsModal open={open} onOpenChange={setOpen} />;
}
