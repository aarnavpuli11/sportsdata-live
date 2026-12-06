'use client';
import { useState } from 'react';

export default function RefreshButton() {
  const [state, setState] = useState({ busy: false, msg: '' });
  async function go() {
    setState({ busy: true, msg: 'Refreshing… this takes up to a minute.' });
    try {
      const r = await fetch('/api/admin/refresh', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      setState({ busy: false, msg: r.ok ? `Done: ${d.ingest?.boxscores ?? 0} box scores checked, ${d.rank?.players ?? 0} players re-ranked.` : d.error || 'Refresh failed.' });
      if (r.ok) setTimeout(() => window.location.reload(), 1200);
    } catch {
      setState({ busy: false, msg: 'Refresh failed. Check your connection.' });
    }
  }
  return (
    <div className="row">
      <button className="btn pri" onClick={go} disabled={state.busy}>{state.busy ? 'Refreshing…' : 'Refresh data and rankings'}</button>
      <span className="mute" role="status">{state.msg}</span>
    </div>
  );
}
