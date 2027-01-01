import { describe, expect, it } from 'vitest';
import {
  VISIT_GAP_MS,
  firstSeenIndex,
  openRecentList,
  parseRecentVisit,
  seenUntilAt,
} from '../../src/model/recentVisit';

describe('recent visit', () => {
  it('has no limit during the first visit', () => {
    const first = openRecentList(null, 100, 1000);
    expect(first.seenUntil).toBeNull();
    expect(openRecentList(first, 200, 2000).seenUntil).toBeNull();
  });

  it('keeps the limit when the list is opened again shortly after', () => {
    const first = openRecentList(null, 100, 1000);
    const second = openRecentList(first, 200, 1000 + VISIT_GAP_MS);
    expect(second.seenUntil).toBe(100);
    const reload = openRecentList(second, 300, second.activeAt + VISIT_GAP_MS - 1);
    expect(reload.seenUntil).toBe(100);
    expect(openRecentList(reload, 300, reload.activeAt + VISIT_GAP_MS).seenUntil).toBe(300);
  });

  it('keeps the newest date when the newest post was deleted', () => {
    const first = openRecentList(null, 100, 1000);
    expect(openRecentList(first, 50, 2000).newest).toBe(100);
  });

  it('starts a new visit when the clock was set back', () => {
    expect(seenUntilAt({ seenUntil: 1, newest: 2, activeAt: 5000 }, 4000)).toBe(2);
  });

  it('finds the first post that was already there', () => {
    const at = (ms: number) => ({ published_at: new Date(ms).toISOString() });
    const posts = [at(300), at(200), at(100)];
    expect(firstSeenIndex(posts, 200)).toBe(1);
    expect(firstSeenIndex(posts, 300)).toBe(0);
    expect(firstSeenIndex(posts, 50)).toBe(-1);
    expect(firstSeenIndex(posts, null)).toBe(-1);
  });

  it('ignores stored data that it cannot read', () => {
    const visit = { seenUntil: null, newest: 1, activeAt: 2 };
    expect(parseRecentVisit(JSON.stringify(visit))).toEqual(visit);
    for (const stored of [null, '', '{', '3', '{}', '{"newest":1,"activeAt":2}']) {
      expect(parseRecentVisit(stored)).toBeNull();
    }
  });
});
