export interface AnnouncementPart {
  text: string;
  /** Page of the site ("/changelog") or https address. Absent for plain text. */
  href?: string;
}

/** Splits a message at its links, written as [label](/page) or [label](https://example.com). */
export function parseAnnouncement(message: string): AnnouncementPart[] {
  const parts: AnnouncementPart[] = [];
  let end = 0;
  for (const match of message.matchAll(/\[([^\]]+)\]\((\/(?!\/)[^\s)]*|https:\/\/[^\s)]+)\)/g)) {
    if (match.index > end) parts.push({ text: message.slice(end, match.index) });
    parts.push({ text: match[1], href: match[2] });
    end = match.index + match[0].length;
  }
  if (end < message.length) parts.push({ text: message.slice(end) });
  return parts;
}
