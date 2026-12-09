'use client';
import { useEffect, useState } from 'react';
import { blogApi } from '@/lib/blog/api';

type Build = { status: 'PENDING' | 'RUNNING' | 'SUCCEED' | 'FAILED' | 'NONE'; jobId?: string; startedAt?: string };
const ACTIVE = ['PENDING', 'RUNNING'];
const TEXT: Partial<Record<Build['status'], string>> = { PENDING: 'Building…', RUNNING: 'Building…', SUCCEED: 'Live', FAILED: 'Build failed' };

/** Amplify build of the public site. Polls GET /admin/build every 10 s while a build is pending or running. */
export default function BuildStatus() {
  const [status, setStatus] = useState<Build['status'] | null>(null);
  useEffect(() => {
    let live = true, active = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await blogApi<Build>('/admin/build', { auth: true });
      if (!live) return;
      if (r.ok) { setStatus(r.data.status); active = ACTIVE.includes(r.data.status); }
      if (active) timer = setTimeout(tick, 10_000); // a failed poll keeps polling only while a build was running
    };
    void tick();
    return () => { live = false; clearTimeout(timer); };
  }, []);
  const text = status && TEXT[status];
  return (
    <p role="status" className="flex items-center gap-2 font-mono text-xs tracking-[0.15em]">
      {text && (
        <>
          <span aria-hidden className={`h-2 w-2 rounded-full ${status === 'FAILED' ? 'bg-copper-hi' : 'bg-signal'} ${status && ACTIVE.includes(status) ? 'motion-safe:animate-pulse' : ''}`} />
          <span className={status === 'FAILED' ? 'text-copper-hi' : 'text-signal'}>Site: {text}</span>
        </>
      )}
    </p>
  );
}
