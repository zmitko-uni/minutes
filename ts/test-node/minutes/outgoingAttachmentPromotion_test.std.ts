// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import { strict as assert } from 'node:assert';

import type {
  AttachmentDraftType,
  AttachmentType,
} from '../../types/Attachment.std.ts';
import { IMAGE_PNG, stringToMIMEType } from '../../types/MIME.std.ts';
import {
  OutgoingAttachmentPromotionError,
  promoteOutgoingAutomationAttachments,
  type OutgoingAttachmentPromotionDeps,
} from '../../minutes/automation/outgoingAttachmentPromotion.std.ts';

function draft(
  path: string,
  extra: Partial<Extract<AttachmentDraftType, { pending: false }>> = {}
): AttachmentDraftType {
  return {
    pending: false,
    path,
    clientUuid: `uuid-${path}`,
    contentType: stringToMIMEType('text/x-patch'),
    fileName: `${path}.patch`,
    size: 10,
    ...extra,
  } as AttachmentDraftType;
}

function makeDeps(
  overrides: Partial<{
    promoted: Map<string, AttachmentType | undefined>;
    existing: Set<string>;
  }> = {}
): OutgoingAttachmentPromotionDeps & { deleted: Array<string> } {
  const deleted = new Array<string>();
  const existing = overrides.existing;
  return {
    deleted,
    promoteDraftAttachment: async d => {
      if (overrides.promoted?.has(d.path ?? '')) {
        return overrides.promoted.get(d.path ?? '');
      }
      return {
        ...(d as AttachmentType),
        path: `att/${d.path}`,
      };
    },
    deleteDraftFile: async path => {
      deleted.push(path);
    },
    attachmentFileExists: async path => existing?.has(path) ?? true,
  };
}

describe('minutes/automation/outgoingAttachmentPromotion (#84)', () => {
  it('returns attachments that point into the attachments directory', async () => {
    const deps = makeDeps();
    const result = await promoteOutgoingAutomationAttachments(
      [draft('a1'), draft('b2')],
      deps
    );
    assert.deepEqual(
      result.map(a => a.path),
      ['att/a1', 'att/b2']
    );
    assert.deepEqual(deps.deleted.sort(), ['a1', 'b2']);
  });

  it('also cleans up screenshot drafts', async () => {
    const deps = makeDeps();
    await promoteOutgoingAutomationAttachments(
      [
        draft('video', {
          screenshot: {
            path: 'shot',
            contentType: IMAGE_PNG,
          },
        }),
      ],
      deps
    );
    assert.deepEqual(deps.deleted.sort(), ['shot', 'video']);
  });

  it('refuses to queue when the promoted file is missing', async () => {
    const deps = makeDeps({ existing: new Set(['att/a1']) });
    await assert.rejects(
      promoteOutgoingAutomationAttachments([draft('a1'), draft('b2')], deps),
      OutgoingAttachmentPromotionError
    );
    assert.deepEqual(deps.deleted.sort(), ['a1', 'b2']);
  });

  it('refuses to queue when promotion yields no file', async () => {
    const deps = makeDeps({ promoted: new Map([['a1', undefined]]) });
    await assert.rejects(
      promoteOutgoingAutomationAttachments([draft('a1')], deps),
      /could not be prepared/
    );
    assert.deepEqual(deps.deleted, ['a1']);
  });

  it('ignores draft deletion failures', async () => {
    const deps = {
      ...makeDeps(),
      deleteDraftFile: async () => {
        throw new Error('locked');
      },
    };
    const result = await promoteOutgoingAutomationAttachments(
      [draft('a1')],
      deps
    );
    assert.equal(result.length, 1);
  });
});
