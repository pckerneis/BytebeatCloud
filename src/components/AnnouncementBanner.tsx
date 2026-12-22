import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  dismissAnnouncement,
  getMyAnnouncement,
  type Announcement,
} from '../services/announcementsClient';
import { parseAnnouncement } from '../utils/announcement-links';

/** Mount with the user id as key, so that nothing remains from a previous user. */
export function AnnouncementBanner({ userId }: Readonly<{ userId: string }>) {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getMyAnnouncement().then((result) => {
      if (!cancelled) setAnnouncement(result);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!announcement) return null;

  const handleDismiss = () => {
    setAnnouncement(null);
    void dismissAnnouncement(userId, announcement.id);
  };

  return (
    <div className="announcement-banner" role="region" aria-label="Announcement">
      <p>
        {parseAnnouncement(announcement.message).map(({ text, href }, index) => {
          if (!href) return <span key={index}>{text}</span>;
          if (href.startsWith('/')) {
            return (
              <Link key={index} href={href}>
                {text}
              </Link>
            );
          }
          return (
            <a key={index} href={href} target="_blank" rel="noopener noreferrer">
              {text}
            </a>
          );
        })}
      </p>
      <button
        type="button"
        className="button small ghost"
        onClick={handleDismiss}
        aria-label="Dismiss announcement"
      >
        ✕
      </button>
    </div>
  );
}
