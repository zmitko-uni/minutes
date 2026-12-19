// Copyright 2026 minutes contributors
// SPDX-License-Identifier: AGPL-3.0-only

import type {
  AttachmentDraftType,
  AttachmentType,
} from '../../types/Attachment.std.ts';

/**
 * `processAttachment()` writes into the drafts directory, but the send job
 * reads attachments from the attachments directory. The composer bridges the
 * two with `promoteDraftAttachment()`; MCP `send_message` must do the same, or
 * the upload fails with ENOENT and blocks the conversation's send queue
 * (issue #84).
 */
export type OutgoingAttachmentPromotionDeps = Readonly<{
  promoteDraftAttachment: (
    draft: AttachmentDraftType
  ) => Promise<AttachmentType | undefined>;
  /** Deletes a file relative to the drafts directory. */
  deleteDraftFile: (relativePath: string) => Promise<void>;
  /** Resolves whether a path relative to the attachments directory exists. */
  attachmentFileExists: (relativePath: string) => Promise<boolean>;
}>;

export class OutgoingAttachmentPromotionError extends Error {
  override name = 'OutgoingAttachmentPromotionError';
}

function draftRelativePaths(draft: AttachmentDraftType): Array<string> {
  const paths = new Set<string>();
  if (draft.path) {
    paths.add(draft.path);
  }
  if (draft.pending) {
    return [...paths];
  }
  if (draft.screenshot?.path) {
    paths.add(draft.screenshot.path);
  }
  if (draft.screenshotPath) {
    paths.add(draft.screenshotPath);
  }
  return [...paths];
}

/** Best effort: a leftover draft file must never fail the send. */
export async function deleteAutomationDraftFiles(
  drafts: ReadonlyArray<AttachmentDraftType>,
  deleteDraftFile: OutgoingAttachmentPromotionDeps['deleteDraftFile']
): Promise<void> {
  await Promise.all(
    drafts.flatMap(draft =>
      draftRelativePaths(draft).map(async path => {
        try {
          await deleteDraftFile(path);
        } catch {
          // ignore
        }
      })
    )
  );
}

/**
 * Promotes processed draft attachments into the attachments directory and
 * verifies every file the send job will read is on disk before anything is
 * queued. Draft copies are removed afterwards in every case.
 */
export async function promoteOutgoingAutomationAttachments(
  drafts: ReadonlyArray<AttachmentDraftType>,
  deps: OutgoingAttachmentPromotionDeps
): Promise<Array<AttachmentType>> {
  try {
    const promoted = new Array<AttachmentType>();
    for (const draft of drafts) {
      const label = draft.fileName ?? 'attachment';
      // oxlint-disable-next-line no-await-in-loop
      const attachment = await deps.promoteDraftAttachment(draft);
      if (attachment?.path == null) {
        throw new OutgoingAttachmentPromotionError(
          `Attachment could not be prepared for sending: ${label}`
        );
      }
      const required = [attachment.path];
      if (attachment.screenshot?.path) {
        required.push(attachment.screenshot.path);
      }
      for (const path of required) {
        // oxlint-disable-next-line no-await-in-loop
        if (!(await deps.attachmentFileExists(path))) {
          throw new OutgoingAttachmentPromotionError(
            `Attachment file is missing after preparation: ${label}`
          );
        }
      }
      promoted.push(attachment);
    }
    return promoted;
  } finally {
    await deleteAutomationDraftFiles(drafts, deps.deleteDraftFile);
  }
}
