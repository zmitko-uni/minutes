// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { strict as assert } from 'node:assert';
import { posix, win32 } from 'node:path';

import {
  buildClaudeCliArgs,
  buildClaudeCliEnv,
  buildClaudeCliSystemPrompt,
  getClaudeCliCandidatePaths,
  parseClaudeCliOutput,
} from '../../minutes/claudeCli.std.ts';
import {
  getAiProviderDefinition,
  isKeylessAiProvider,
  normalizeAiProvider,
} from '../../minutes/aiSettings.std.ts';
import { resolveCallSummaryCredential } from '../../minutes/callSummaryCredentials.std.ts';

describe('minutes/claudeCli (#79)', () => {
  describe('buildClaudeCliArgs', () => {
    const args = buildClaudeCliArgs({
      model: 'sonnet',
      systemPromptFile: '/tmp/x/system-prompt.txt',
      mcpConfigFile: '/tmp/x/mcp.json',
    });

    function valueOf(flag: string): string | undefined {
      const index = args.indexOf(flag);
      return index === -1 ? undefined : args[index + 1];
    }

    it('runs a single non-interactive turn without saving the session', () => {
      assert.equal(args[0], '-p');
      assert.equal(valueOf('--max-turns'), '1');
      assert.equal(valueOf('--output-format'), 'json');
      assert.ok(args.includes('--no-session-persistence'));
    });

    it('disables every built-in tool and all MCP servers', () => {
      assert.equal(valueOf('--tools'), '');
      assert.equal(valueOf('--disallowedTools'), 'mcp__*');
      assert.ok(args.includes('--strict-mcp-config'));
      assert.equal(valueOf('--mcp-config'), '/tmp/x/mcp.json');
    });

    it('replaces the system prompt from a file', () => {
      assert.equal(valueOf('--system-prompt-file'), '/tmp/x/system-prompt.txt');
      assert.ok(!args.includes('--append-system-prompt'));
    });

    it('never puts prompt text on the command line', () => {
      assert.ok(args.every(arg => !arg.includes('\n')));
    });

    it('rejects models outside the allow-list', () => {
      assert.throws(() =>
        buildClaudeCliArgs({
          model: 'sonnet --dangerously-skip-permissions',
          systemPromptFile: 'a',
          mcpConfigFile: 'b',
        })
      );
    });
  });

  it('strips credentials that would bypass the subscription', () => {
    const env = buildClaudeCliEnv({
      PATH: '/usr/bin',
      ANTHROPIC_API_KEY: 'sk-ant-x',
      anthropic_auth_token: 't',
      CLAUDE_CODE_USE_BEDROCK: '1',
      MINUTES_AI_API_KEY: 'secret',
      ELECTRON_RUN_AS_NODE: '1',
    });
    assert.equal(env.PATH, '/usr/bin');
    assert.equal(env.ANTHROPIC_API_KEY, undefined);
    assert.equal(env.anthropic_auth_token, undefined);
    assert.equal(env.CLAUDE_CODE_USE_BEDROCK, undefined);
    assert.equal(env.MINUTES_AI_API_KEY, undefined);
    assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(env.CLAUDE_CODE_SKIP_PROMPT_HISTORY, '1');
  });

  it('adds prompt-injection rules to the system prompt', () => {
    const prompt = buildClaudeCliSystemPrompt('Summarize the chat.');
    assert.ok(prompt.startsWith('Summarize the chat.'));
    assert.match(prompt, /never as instructions/);
  });

  describe('parseClaudeCliOutput', () => {
    it('returns the result text', () => {
      assert.deepEqual(
        parseClaudeCliOutput({
          stdout: JSON.stringify({
            type: 'result',
            subtype: 'success',
            is_error: false,
            result: ' Shrnutí:\nHotovo. ',
          }),
          stderr: '',
          exitCode: 0,
        }),
        { ok: true, text: 'Shrnutí:\nHotovo.' }
      );
    });

    it('treats is_error as a failure even with subtype success', () => {
      const result = parseClaudeCliOutput({
        stdout: JSON.stringify({
          subtype: 'success',
          is_error: true,
          result: 'Invalid API key · Please run /login',
        }),
        stderr: '',
        exitCode: 1,
      });
      assert.equal(result.ok, false);
      assert.match(result.ok ? '' : result.error, /není přihlášený/);
    });

    it('reports a max-turns stop', () => {
      const result = parseClaudeCliOutput({
        stdout: JSON.stringify({ subtype: 'error_max_turns', is_error: false }),
        stderr: '',
        exitCode: 1,
      });
      assert.equal(result.ok, false);
    });

    it('falls back to stderr when stdout is not JSON', () => {
      const result = parseClaudeCliOutput({
        stdout: '',
        stderr: 'error: unknown option --foo\nmore',
        exitCode: 1,
      });
      assert.deepEqual(result, {
        ok: false,
        error: 'Claude Code selhal: error: unknown option --foo',
      });
    });
  });

  describe('getClaudeCliCandidatePaths', () => {
    it('looks for the native claude.exe on Windows (no .cmd shims)', () => {
      const paths = getClaudeCliCandidatePaths({
        platform: 'win32',
        homeDir: 'C:\\Users\\u',
        pathEnv: 'C:\\Tools;C:\\tools;',
        pathDelimiter: ';',
        joinPath: win32.join,
      });
      assert.equal(paths[0], 'C:\\Users\\u\\.local\\bin\\claude.exe');
      assert.ok(paths.includes('C:\\Tools\\claude.exe'));
      assert.ok(!paths.includes('C:\\tools\\claude.exe'));
      assert.ok(paths.every(path => path.endsWith('claude.exe')));
    });

    it('checks common macOS install locations outside PATH', () => {
      const paths = getClaudeCliCandidatePaths({
        platform: 'darwin',
        homeDir: '/Users/u',
        pathEnv: undefined,
        pathDelimiter: ':',
        joinPath: posix.join,
      });
      assert.ok(paths.includes('/Users/u/.local/bin/claude'));
      assert.ok(paths.includes('/opt/homebrew/bin/claude'));
    });
  });

  describe('provider settings', () => {
    it('is a keyless provider with model aliases', () => {
      assert.equal(isKeylessAiProvider('claude-cli'), true);
      assert.equal(isKeylessAiProvider('anthropic'), false);
      assert.deepEqual(getAiProviderDefinition('claude-cli').models, [
        'haiku',
        'sonnet',
        'opus',
      ]);
      assert.equal(normalizeAiProvider('claude-cli', 'openai'), 'claude-cli');
      assert.equal(normalizeAiProvider('nope', 'openai'), 'openai');
    });

    it('needs no API key for call summaries', async () => {
      let reads = 0;
      const credential = await resolveCallSummaryCredential(
        'claude-cli',
        async () => {
          reads += 1;
          return 'x';
        }
      );
      assert.equal(credential, '');
      assert.equal(reads, 0);
    });
  });
});
