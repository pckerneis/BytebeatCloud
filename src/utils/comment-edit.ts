import { COMMENT_EDIT_MINUTES } from '../constants';

/** Milliseconds during which the author can still edit a comment, 0 when it is too late. */
export function commentEditTimeLeft(createdAt: string, now: number = Date.now()): number {
  const deadline = new Date(createdAt).getTime() + COMMENT_EDIT_MINUTES * 60 * 1000;
  return Math.max(0, deadline - now);
}
