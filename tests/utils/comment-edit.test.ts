import { describe, expect, it } from 'vitest';
import { commentEditTimeLeft } from '../../src/utils/comment-edit';

const CREATED_AT = '2026-12-23T12:00:00+00:00';
const at = (time: string) => new Date(`2026-12-23T${time}Z`).getTime();

describe('commentEditTimeLeft', () => {
  it('counts down from 15 minutes', () => {
    expect(commentEditTimeLeft(CREATED_AT, at('12:00:00'))).toBe(15 * 60 * 1000);
    expect(commentEditTimeLeft(CREATED_AT, at('12:14:59'))).toBe(1000);
  });

  it('stays at 0 after the limit', () => {
    expect(commentEditTimeLeft(CREATED_AT, at('12:15:00'))).toBe(0);
    expect(commentEditTimeLeft(CREATED_AT, at('18:00:00'))).toBe(0);
  });
});
