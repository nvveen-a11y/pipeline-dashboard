import { useState } from 'react';
import { useAccount } from '../lib/account';
import { storageGet, storageSet, tourUrl } from '../lib/profile';

/** Home page, for someone who has not logged anything yet: a short welcome and the tour. */
export function TourNudge() {
  const { eventCount, firstName, userId, profile } = useAccount();
  const key = `oe-pipeline.tour-nudge.${userId}`;
  const [hidden, setHidden] = useState(() => storageGet(key) === 'hidden');
  if (eventCount !== 0 || hidden) return null;
  return (
    <section className="card tour-nudge" aria-labelledby="tour-nudge-title">
      <div>
        <h2 id="tour-nudge-title">{firstName ? `Welcome, ${firstName}` : 'Welcome'} — your dashboard is ready</h2>
        <p>
          It is still empty: everything fills in as soon as you log your first call with the HubSpot card. Take the tour to see what each page does.
        </p>
      </div>
      <div className="tour-nudge-actions">
        <a className="btn btn-primary" href={tourUrl(profile?.display_name)}>
          Take the tour
        </a>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            storageSet(key, 'hidden');
            setHidden(true);
          }}
        >
          Not now
        </button>
      </div>
    </section>
  );
}
