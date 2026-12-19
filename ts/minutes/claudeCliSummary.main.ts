// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { createLogger } from '../logging/log.std.ts';
import {
  CLAUDE_CLI_EMPTY_MCP_CONFIG,
  CLAUDE_CLI_MAX_STDIN_BYTES,
  CLAUDE_CLI_TIMEOUT_MS,
  buildClaudeCliArgs,
  buildClaudeCliEnv,
  buildClaudeCliSystemPrompt,
  getClaudeCliCandidatePaths,
  parseClaudeCliOutput,
} from './claudeCli.std.ts';
import { AI_CLAUDE_CLI_NOT_FOUND_MESSAGE_CS } from './aiUserMessages.std.ts';

const log = createLogger('minutes/claudeCli');

const RESOLVE_CACHE_MS = 30_000;
let cachedExecutable: { path: string | null; at: number } | undefined;

async function isExecutableFile(path: string): Promise<boolean> {
  try {
    const info = await stat(path);
    if (!info.isFile()) {
      return false;
    }
    if (process.platform !== 'win32') {
      await access(path, constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

/** Absolute path of the native Claude Code executable, or null. */
export async function resolveClaudeCliExecutable(): Promise<string | null> {
  const now = Date.now();
  if (cachedExecutable && now - cachedExecutable.at < RESOLVE_CACHE_MS) {
    return cachedExecutable.path;
  }
  const candidates = getClaudeCliCandidatePaths({
    platform: process.platform,
    homeDir: homedir(),
    pathEnv: process.env.PATH ?? process.env.Path,
    pathDelimiter: delimiter,
    joinPath: join,
  });
  let found: string | null = null;
  for (const candidate of candidates) {
    // oxlint-disable-next-line no-await-in-loop
    if (await isExecutableFile(candidate)) {
      found = candidate;
      break;
    }
  }
  cachedExecutable = { path: found, at: now };
  return found;
}

function runProcess(options: {
  executable: string;
  args: ReadonlyArray<string>;
  cwd: string;
  stdin: string;
}): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(options.executable, [...options.args], {
      cwd: options.cwd,
      env: buildClaudeCliEnv(process.env),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout: Array<Buffer<ArrayBuffer>> = [];
    const stderr: Array<Buffer<ArrayBuffer>> = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(
          new Error('Claude Code neodpověděl včas (časový limit 5 minut).')
        );
      }
    }, CLAUDE_CLI_TIMEOUT_MS);

    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.on('error', error => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    child.on('close', exitCode => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        exitCode,
      });
    });
    child.stdin.on('error', () => {
      // The process may exit before reading stdin; 'close' reports it.
    });
    child.stdin.end(options.stdin, 'utf8');
  });
}

export async function generateClaudeCliText(options: {
  model: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<string> {
  const executable = await resolveClaudeCliExecutable();
  if (executable == null) {
    throw new Error(AI_CLAUDE_CLI_NOT_FOUND_MESSAGE_CS);
  }
  if (
    Buffer.byteLength(options.userPrompt, 'utf8') > CLAUDE_CLI_MAX_STDIN_BYTES
  ) {
    throw new Error('Text pro Claude Code je příliš dlouhý.');
  }

  // Empty, private working directory: nothing to read, no project settings,
  // no .mcp.json, no CLAUDE.md.
  const workDir = await mkdtemp(join(tmpdir(), 'minutes-claude-'));
  try {
    const systemPromptFile = join(workDir, 'system-prompt.txt');
    const mcpConfigFile = join(workDir, 'mcp.json');
    await writeFile(
      systemPromptFile,
      buildClaudeCliSystemPrompt(options.systemPrompt),
      { encoding: 'utf8', mode: 0o600 }
    );
    await writeFile(mcpConfigFile, CLAUDE_CLI_EMPTY_MCP_CONFIG, {
      encoding: 'utf8',
      mode: 0o600,
    });

    const result = await runProcess({
      executable,
      args: buildClaudeCliArgs({
        model: options.model,
        systemPromptFile,
        mcpConfigFile,
      }),
      cwd: workDir,
      stdin: options.userPrompt,
    });
    const parsed = parseClaudeCliOutput(result);
    if (!parsed.ok) {
      log.warn(
        `generateClaudeCliText failed (exit ${result.exitCode}): ${parsed.error}`
      );
      throw new Error(parsed.error);
    }
    return parsed.text;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function testClaudeCliConnection(options: {
  model: string;
}): Promise<string> {
  return generateClaudeCliText({
    model: options.model,
    systemPrompt: 'Reply briefly.',
    userPrompt: 'Reply with exactly: OK',
  });
}
