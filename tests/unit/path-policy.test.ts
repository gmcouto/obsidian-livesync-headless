import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import {
  assertSafeVaultRelativePath,
  findCaseFoldCollisions,
  isReservedOrIgnoredPath,
} from '../../src/domain/path-policy.js';

describe('vault-relative path policy', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'livesync-path-policy-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('rejects traversal, absolute, drive-letter, and backslash paths', () => {
    expect(() => assertSafeVaultRelativePath('../escape')).toThrow();
    expect(() => assertSafeVaultRelativePath('/etc/passwd')).toThrow();
    expect(() => assertSafeVaultRelativePath('C:\\windows')).toThrow();
    expect(() => assertSafeVaultRelativePath('.hidden/../x')).toThrow();
    void tempDir;
  });

  it('treats reserved LiveSync flag names and livesync_log_ prefixes as ignored', () => {
    expect(isReservedOrIgnoredPath('redflag.md')).toBe(true);
    expect(isReservedOrIgnoredPath('redflag2.md')).toBe(true);
    expect(isReservedOrIgnoredPath('redflag3.md')).toBe(true);
    expect(isReservedOrIgnoredPath('flag_rebuild.md')).toBe(true);
    expect(isReservedOrIgnoredPath('flag_fetch.md')).toBe(true);
    expect(isReservedOrIgnoredPath('livesync_log_test.md')).toBe(true);
    expect(isReservedOrIgnoredPath('Welcome.md')).toBe(false);
    expect(isReservedOrIgnoredPath('folder/note.md')).toBe(false);
  });

  it('excludes file:-scheme paths from the vault (upstream 1.0.54, Commonlib PR #244)', async () => {
    const { isDisallowedVaultPathScheme } = await import('../../src/livesync/decode-adapter.js');
    expect(isDisallowedVaultPathScheme('file:data/notes.md')).toBe(true);
    expect(isDisallowedVaultPathScheme('FILE:C:/Windows/temp.txt')).toBe(true);
    expect(isDisallowedVaultPathScheme('File:C:/Windows/temp.txt')).toBe(true);
    expect(isDisallowedVaultPathScheme('file://home/user/note.md')).toBe(true);
    expect(isDisallowedVaultPathScheme('notes/file-formats.md')).toBe(false);
    expect(isDisallowedVaultPathScheme('profile.md')).toBe(false);

    // Scheme paths never enter or leave the vault through path policy.
    expect(isReservedOrIgnoredPath('file:data/notes.md')).toBe(true);
    expect(isReservedOrIgnoredPath('FILE:C:/Windows/temp.txt')).toBe(true);
    expect(isReservedOrIgnoredPath('notes/file-formats.md')).toBe(false);

    // And pull decode reports them as IGNORED, not as failures.
    const { decodeNoteLeaf } = await import('../../src/livesync/decode-adapter.js');
    const decoded = await decodeNoteLeaf({
      _id: 'note_file_test',
      _rev: '1-abc',
      type: 'plain',
      path: 'file:data/notes.md',
      children: [],
    });
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) {
      expect(decoded.code).toBe('IGNORED');
    }
  });

  it('finds case-fold collision pairs when caseInsensitive is true', () => {
    const collisions = findCaseFoldCollisions(['A.md', 'a.md', 'Welcome.md'], true);
    expect(collisions).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(['A.md', 'a.md']),
      ])
    );
    expect(findCaseFoldCollisions(['A.md', 'a.md'], false)).toEqual([]);
  });

  it('accepts valid vault-relative notes', () => {
    expect(assertSafeVaultRelativePath('Welcome.md')).toBe('Welcome.md');
    expect(assertSafeVaultRelativePath('folder/note.md')).toBe('folder/note.md');
  });
});
