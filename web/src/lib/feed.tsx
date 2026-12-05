'use client';

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityFeed, type FeedState } from './activity-feed';

const FeedContext = createContext<ActivityFeed | null>(null);

const SERVER_STATE: FeedState = {
  items: [],
  status: 'connecting',
  loaded: false,
  loadFailed: false,
};

/**
 * One live feed for the whole app: the ticker tape and the activity page share a single SSE
 * connection. `create` is replaceable in tests.
 */
export function FeedProvider({
  children,
  create = () => new ActivityFeed(),
}: {
  children: React.ReactNode;
  create?: () => ActivityFeed;
}) {
  const [feed] = useState(create);
  useEffect(() => {
    feed.start();
    return () => feed.stop();
  }, [feed]);
  return <FeedContext.Provider value={feed}>{children}</FeedContext.Provider>;
}

export function useFeed(): FeedState {
  const feed = useContext(FeedContext);
  if (!feed) throw new Error('useFeed needs a FeedProvider');
  return useSyncExternalStore(feed.subscribe, feed.getSnapshot, () => SERVER_STATE);
}
