'use client';
import { useState } from 'react';

// Starts the GitHub Actions live job (app/api/admin/refresh). The job takes
// about a minute; the page reloads after that so Recent jobs shows it.
const WAIT_S = 90;

export default function RefreshButton() {
  const [state, setState] = useState({ busy: false, msg: '' });
  async function go() {
    setState({ busy: true, msg: 'Starting the update…' });
    try {
      const r = await fetch('/api/admin/refresh', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setState({ busy: false, msg: d.error || 'Refresh failed.' }); return; }
      setState({ busy: true, msg: `Started on GitHub: new box scores, injuries and rankings in about a minute. This page reloads in ${WAIT_S} s.` });
      setTimeout(() => window.location.reload(), WAIT_S * 1000);
    } catch {
      setState({ busy: false, msg: 'Refresh failed. Check your connection.' });
    }
  }
  return (
    <div className="row">
      <button className="btn pri" onClick={go} disabled={state.busy}>{state.busy ? 'Updating…' : 'Refresh data and rankings'}</button>
      <span className="mute" role="status">{state.msg}</span>
    </div>
  );
}
