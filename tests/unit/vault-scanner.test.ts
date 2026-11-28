import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { VaultScanner } from '../../src/filesystem/vault-scanner.js';

describe('VaultScanner', () => {
  let tempDir: string;
  let scanner: VaultScanner;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-scanner-test-'));
    scanner = new VaultScanner();
  });

  afterEach(async () => {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore
    }
  });

  it('recursively scans vault files and calculates correct SHA-256 hashes', async () => {
    await fs.mkdir(path.join(tempDir, 'Folder/Subfolder'), { recursive: true });

    const note1Content = 'Hello world from Note 1';
    const note1Hash = crypto.createHash('sha256').update(note1Content).digest('hex');
    await fs.writeFile(path.join(tempDir, 'RootNote.md'), note1Content);

    const note2Content = 'Nested file content';
    const note2Hash = crypto.createHash('sha256').update(note2Content).digest('hex');
    await fs.writeFile(path.join(tempDir, 'Folder/Subfolder/DeepNote.md'), note2Content);

    const files = await scanner.scanVault(tempDir);

    expect(files.size).toBe(2);

    const rootEntry = files.get('RootNote.md');
    expect(rootEntry).toBeDefined();
    expect(rootEntry?.contentSha256).toBe(note1Hash);
    expect(rootEntry?.size).toBe(Buffer.byteLength(note1Content));

    const deepEntry = files.get('Folder/Subfolder/DeepNote.md');
    expect(deepEntry).toBeDefined();
    expect(deepEntry?.contentSha256).toBe(note2Hash);
  });

  it('skips hidden directories (.obsidian, .git, .trash) and ignored files', async () => {
    await fs.mkdir(path.join(tempDir, '.obsidian/plugins'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.obsidian/app.json'), '{"theme":"dark"}');

    await fs.mkdir(path.join(tempDir, '.trash'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.trash/Deleted.md'), 'deleted');

    await fs.writeFile(path.join(tempDir, '.DS_Store'), 'ignored');
    await fs.writeFile(path.join(tempDir, 'Valid.md'), 'valid note');

    const files = await scanner.scanVault(tempDir);

    expect(files.size).toBe(1);
    expect(files.has('Valid.md')).toBe(true);
    expect(files.has('.obsidian/app.json')).toBe(false);
    expect(files.has('.trash/Deleted.md')).toBe(false);
    expect(files.has('.DS_Store')).toBe(false);
  });

  describe('scanVaultWithWarnings (upstream 1.0.45 compatibility)', () => {
    it('reports unreadable files as warnings instead of treating them as absent', async () => {
      await fs.writeFile(path.join(tempDir, 'Readable.md'), 'readable');
      const lockedPath = path.join(tempDir, 'Locked.md');
      await fs.writeFile(lockedPath, 'secret');
      await fs.chmod(lockedPath, 0o000);

      try {
        const result = await scanner.scanVaultWithWarnings(tempDir);

        // The readable file is still found; the unreadable one is not silently
        // missing — it is reported.
        expect(result.files.has('Readable.md')).toBe(true);
        expect(result.files.has('Locked.md')).toBe(false);
        expect(result.warnings.length).toBe(1);
        expect(result.warnings[0].path).toBe('Locked.md');
        expect(result.warnings[0].reason).toMatch(/unreadable|permission/i);
      } finally {
        await fs.chmod(lockedPath, 0o644);
      }
    });

    it('continues scanning other files when one file is unreadable', async () => {
      const lockedPath = path.join(tempDir, 'Locked.md');
      await fs.writeFile(lockedPath, 'secret');
      await fs.chmod(lockedPath, 0o000);

      await fs.mkdir(path.join(tempDir, 'Sub'), { recursive: true });
      await fs.writeFile(path.join(tempDir, 'Sub/After.md'), 'after locked');

      try {
        const result = await scanner.scanVaultWithWarnings(tempDir);
        expect(result.files.size).toBe(1);
        expect(result.files.has('Sub/After.md')).toBe(true);
      } finally {
        await fs.chmod(lockedPath, 0o644);
      }
    });

    it('scanVault throws (fails closed) when warnings are present', async () => {
      const lockedPath = path.join(tempDir, 'Locked.md');
      await fs.writeFile(lockedPath, 'secret');
      await fs.chmod(lockedPath, 0o000);

      try {
        await expect(scanner.scanVault(tempDir)).rejects.toThrow(/Locked\.md/);
      } finally {
        await fs.chmod(lockedPath, 0o644);
      }
    });

    it('reports unreadable directories as warnings without aborting the scan', async () => {
      const lockedDir = path.join(tempDir, 'LockedDir');
      await fs.mkdir(lockedDir, { recursive: true });
      await fs.writeFile(path.join(lockedDir, 'Hidden.md'), 'hidden');
      await fs.chmod(lockedDir, 0o000);

      await fs.writeFile(path.join(tempDir, 'Top.md'), 'top');

      try {
        const result = await scanner.scanVaultWithWarnings(tempDir);
        expect(result.files.has('Top.md')).toBe(true);
        expect(result.warnings.some((w) => w.path === 'LockedDir')).toBe(true);
      } finally {
        await fs.chmod(lockedDir, 0o755);
      }
    });
  });
});
