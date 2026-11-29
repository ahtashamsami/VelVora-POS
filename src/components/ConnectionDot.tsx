import React, { useEffect, useState } from 'react';
import { isServerReachable, pingServer, subscribeServerReachable } from '../lib/api.ts';

/** Green dot = connected to the POS database, red dot = offline (saving on this device). */
export const ConnectionDot: React.FC = () => {
  const [online, setOnline] = useState(() => isServerReachable());

  useEffect(() => {
    const unsub = subscribeServerReachable(setOnline);
    const check = () => {
      if (document.visibilityState === 'visible') void pingServer();
    };
    check();
    const timer = window.setInterval(check, 20000);
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      unsub();
      window.clearInterval(timer);
      window.removeEventListener('online', check);
      window.removeEventListener('offline', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  return (
    <span
      role="status"
      aria-label={online ? 'Online' : 'Offline'}
      title={online ? 'Online: connected to database' : 'Offline: bills are saved on this device'}
      className="inline-flex items-center gap-1.5 shrink-0 rounded-full border border-[#E9DFD9] bg-white px-2 py-2 sm:py-1 text-[11px] font-semibold text-[#2B1D1B]"
    >
      <span
        className={`w-2.5 h-2.5 rounded-full ${online ? 'bg-[#16A34A]' : 'bg-[#DC2626] animate-pulse'}`}
      />
      <span className="hidden sm:inline">{online ? 'Online' : 'Offline'}</span>
    </span>
  );
};
