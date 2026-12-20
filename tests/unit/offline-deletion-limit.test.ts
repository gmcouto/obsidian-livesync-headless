import { describe, it, expect } from 'vitest';
import {
  assessOfflineDeletions,
  offlineDeletionLimit,
  OFFLINE_DELETION_LIMIT_MINIMUM,
} from '../../src/domain/offline-deletion-limit.js';

describe('offline deletion limit (upstream obsidian-livesync@1.0.57, Commonlib #78)', () => {
  it('limit is ten files or 10% of tracked files rounded up, whichever is greater', () => {
    expect(OFFLINE_DELETION_LIMIT_MINIMUM).toBe(10);
    expect(offlineDeletionLimit(0)).toBe(10);
    expect(offlineDeletionLimit(5)).toBe(10);
    expect(offlineDeletionLimit(10)).toBe(10);
    expect(offlineDeletionLimit(50)).toBe(10); // 10% of 50 = 5 -> floor of 10 applies
    expect(offlineDeletionLimit(101)).toBe(11); // ceil(10.1)
    expect(offlineDeletionLimit(1000)).toBe(100);
    expect(offlineDeletionLimit(1001)).toBe(101); // ceil(100.1)
  });

  it('does not exceed at or below the limit', () => {
    // 50 tracked, 10 missing = exactly the limit -> allowed
    const tracked = Array.from({ length: 50 }, (_, i) => `file-${i}.md`);
    const vault = new Set(tracked.slice(10));
    const check = assessOfflineDeletions(tracked, vault);
    expect(check.missingCount).toBe(10);
    expect(check.limit).toBe(10);
    expect(check.exceeded).toBe(false);
  });

  it('fails closed above the limit', () => {
    const tracked = Array.from({ length: 50 }, (_, i) => `file-${i}.md`);
    const vault = new Set(tracked.slice(11)); // 11 missing > limit 10
    const check = assessOfflineDeletions(tracked, vault);
    expect(check.missingCount).toBe(11);
    expect(check.exceeded).toBe(true);
  });

  it('scales the limit with the tracked file count', () => {
    const tracked = Array.from({ length: 1000 }, (_, i) => `file-${i}.md`);
    const vault = new Set(tracked.slice(100)); // 100 missing = ceil(10%) -> allowed
    expect(assessOfflineDeletions(tracked, vault).exceeded).toBe(false);

    const vault2 = new Set(tracked.slice(101)); // 101 missing > 100
    const check = assessOfflineDeletions(tracked, vault2);
    expect(check.exceeded).toBe(true);
    expect(check.limit).toBe(100);
  });

  it('reports a bounded diagnostic sample of missing paths', () => {
    const tracked = Array.from({ length: 200 }, (_, i) => `file-${i}.md`);
    const vault = new Set(tracked.slice(30)); // 30 missing
    const check = assessOfflineDeletions(tracked, vault);
    expect(check.exceeded).toBe(true);
    expect(check.sample).toHaveLength(10);
    expect(check.sample[0]).toBe('file-0.md');
    expect(check.sample[9]).toBe('file-9.md');
  });

  it('is vacuously satisfied when nothing is tracked or nothing is missing', () => {
    expect(assessOfflineDeletions([], new Set(['a.md'])).exceeded).toBe(false);
    const tracked = ['a.md', 'b.md'];
    expect(assessOfflineDeletions(tracked, new Set(tracked)).exceeded).toBe(false);
  });
});
