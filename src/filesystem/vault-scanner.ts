import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { isReservedOrIgnoredPath } from '../domain/path-policy.js';

export interface VaultFileEntry {
  readonly path: string;
  readonly size: number;
  readonly mtime: number;
  readonly contentSha256: string;
}

export interface ScanWarning {
  readonly path: string;
  readonly reason: string;
}

export interface ScanResult {
  readonly files: Map<string, VaultFileEntry>;
  /**
   * Upstream compatibility (obsidian-livesync@1.0.45): files that could not be
   * read (permissions, transient I/O errors) are reported as warnings instead
   * of being silently treated as absent — and one unreadable file no longer
   * aborts the whole scan. Callers that require a fully successful scan should
   * fail closed when `warnings` is non-empty.
   */
  readonly warnings: readonly ScanWarning[];
}

export class VaultScanner {
  async scanVault(vaultRoot: string): Promise<Map<string, VaultFileEntry>> {
    const result = await this.scanVaultWithWarnings(vaultRoot);
    if (result.warnings.length > 0) {
      const first = result.warnings[0];
      throw new Error(
        `Vault scan failed: cannot read '${first.path}' (${first.reason}). ` +
          `Fix file permissions or exclude the path before syncing.`
      );
    }
    return result.files;
  }

  /**
   * Scan the vault, skipping files that cannot be read and collecting them as
   * warnings. Unreadable files are NOT treated as absent: the caller decides
   * whether to proceed, per upstream 1.0.45 CLI behaviour ("NFC file lookups
   * and directory scans report permission and I/O failures. Unreadable files
   * are no longer treated as absent, and incomplete scans no longer count as
   * successful.").
   */
  async scanVaultWithWarnings(vaultRoot: string): Promise<ScanResult> {
    const results = new Map<string, VaultFileEntry>();
    const warnings: ScanWarning[] = [];
    const rootAbs = path.resolve(vaultRoot);

    const walk = async (currentDir: string): Promise<void> => {
      let entries: import('node:fs').Dirent[];
      try {
        entries = await fs.readdir(currentDir, { withFileTypes: true });
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          return;
        }
        if (code === 'EACCES' || code === 'EPERM') {
          const relDir = path.relative(rootAbs, currentDir).split(path.sep).join('/');
          warnings.push({
            path: relDir === '' ? '.' : relDir,
            reason: `directory unreadable (${code})`,
          });
          return;
        }
        throw err;
      }

      for (const entry of entries) {
        const name = entry.name;
        // Ignore hidden / system directories and files (.obsidian, .git, .trash, etc.)
        if (name.startsWith('.')) {
          continue;
        }

        const fullPath = path.join(currentDir, name);
        const relPath = path.relative(rootAbs, fullPath).split(path.sep).join('/');

        if (isReservedOrIgnoredPath(relPath) || isReservedOrIgnoredPath(name)) {
          continue;
        }

        if (entry.isDirectory()) {
          await walk(fullPath);
        } else if (entry.isFile()) {
          let stat: import('node:fs').Stats;
          let buffer: Buffer;
          try {
            stat = await fs.stat(fullPath);
            buffer = await fs.readFile(fullPath);
          } catch (err) {
            const code = (err as NodeJS.ErrnoException).code;
            if (code === 'ENOENT') {
              // File vanished mid-scan (editor atomic-replace race): treat as
              // absent rather than failing the scan.
              continue;
            }
            warnings.push({
              path: relPath,
              reason: `file unreadable (${code ?? 'unknown error'})`,
            });
            continue;
          }
          const hash = crypto.createHash('sha256').update(new Uint8Array(buffer)).digest('hex');

          results.set(relPath, {
            path: relPath,
            size: stat.size,
            mtime: Math.floor(stat.mtimeMs),
            contentSha256: hash,
          });
        }
      }
    };

    await walk(rootAbs);
    return { files: results, warnings };
  }
}
