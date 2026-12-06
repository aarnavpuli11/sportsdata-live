'use client';
import { useState } from 'react';
import LocalTime from '../LocalTime.jsx';

// Paste a post -> suggested cards -> edit -> confirm. Nothing changes on the
// site until "Save". players: [[id, name, tricode]].
const STATUSES = ['', 'Healthy', 'Probable', 'Questionable', 'Doubtful', 'Out', 'Min restriction', 'Rest'];
const TAGS = [['starting', 'Starting'], ['bench', 'Moved to bench'], ['min_up', 'Minutes up'], ['min_down', 'Minutes down']];
let seq = 0;
const blank = () => ({ k: ++seq, player_id: '', status: '', return_date: '', return_confirmed: false, games: '', game_only: false, cap: '', tags: [], evidence: [], match: 'manual' });

async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed.');
  return d;
}

export default function NewsInbox({ players, recent }) {
  const [text, setText] = useState('');
  const [src, setSrc] = useState(null);      // { handle, tier, url }
  const [cards, setCards] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const byId = new Map(players.map((p) => [p[0], p]));
  const label = (p) => `${p[1]} · ${p[2] ?? 'FA'}`;
  const byLabel = new Map(players.map((p) => [label(p), p[0]]));

  async function read() {
    setBusy(true); setMsg('');
    try {
      const d = await post('/api/admin/news/parse', { text });
      setSrc({ handle: d.handle ?? '', tier: d.tier ?? 3, url: d.url ?? '' });
      setCards(d.players.length ? d.players.map((p) => ({ ...blank(), ...p, return_date: p.return_date ?? '', return_confirmed: false, games: p.games ?? '', cap: p.cap ?? '', status: p.status ?? '' })) : [blank()]);
      if (!d.players.length) setMsg('No player found. Pick one on the card below.');
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }
  const edit = (i, patch) => setCards((cs) => cs.map((c, k) => (k === i ? { ...c, ...patch } : c)));

  async function save() {
    setBusy(true); setMsg('');
    try {
      const d = await post('/api/admin/news/save', {
        text, handle: src.handle.replace(/^@/, ''), tier: Number(src.tier), url: src.url,
        cards: cards.map(({ k, evidence, match, name, ...c }) => c),
      });
      setMsg(`Saved ${d.saved.length} card(s); ${d.apply.changed} status change(s); re-ranked ${d.rank.players} players.`);
      setText(''); setCards([]); setSrc(null);
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }
  async function withdraw(id) {
    if (!window.confirm('Withdraw this post? Its status and tags stop counting.')) return;
    try { await post('/api/admin/news/withdraw', { id }); window.location.reload(); } catch (e) { setMsg(e.message); }
  }

  return (
    <div className="inbox">
      <label className="af">Paste a post (text and its x.com link)
        <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Nikola Jokic will be re-evaluated in two weeks… https://x.com/ShamsCharania/status/…" />
      </label>
      <div className="row"><button className="btn pri" onClick={read} disabled={busy || !text.trim()}>Read post</button><span className="mute" role="status">{msg}</span></div>

      {src && (
        <>
          <div className="row src">
            <label>Source handle<input value={src.handle} onChange={(e) => setSrc({ ...src, handle: e.target.value })} placeholder="ShamsCharania" /></label>
            <label>Tier<select value={src.tier} onChange={(e) => setSrc({ ...src, tier: e.target.value })}>
              <option value={1}>1 · National insider</option><option value={2}>2 · Beat writer</option><option value={3}>3 · Aggregator / unknown</option>
            </select></label>
            <label className="grow">Link<input value={src.url} onChange={(e) => setSrc({ ...src, url: e.target.value })} placeholder="https://x.com/…/status/…" /></label>
          </div>
          <datalist id="pl">{players.map((p) => <option key={p[0]} value={label(p)} />)}</datalist>
          {cards.map((c, i) => {
            const p = byId.get(Number(c.player_id));
            return (
              <div className="card cc" key={c.k}>
                <div className="row">
                  <label className="grow">Player
                    <input list="pl" defaultValue={p ? label(p) : ''} onChange={(e) => edit(i, { player_id: byLabel.get(e.target.value) ?? '' })} placeholder="Type a name" />
                  </label>
                  {c.match === 'last' && <span className="warn">Matched by last name only: check it</span>}
                  <button className="btn" onClick={() => setCards((cs) => cs.filter((_, k) => k !== i))}>Remove</button>
                </div>
                <div className="row">
                  <label>Status<select value={c.status} onChange={(e) => edit(i, { status: e.target.value })}>
                    {STATUSES.map((s) => <option key={s} value={s}>{s || 'No change'}</option>)}
                  </select></label>
                  {c.status === 'Out' && <>
                    <label>Back on (date)<input type="date" value={c.return_date} onChange={(e) => edit(i, { return_date: e.target.value, games: '', game_only: false })} /></label>
                    {c.return_date && <label className="tog"><input type="checkbox" checked={c.return_confirmed} onChange={(e) => edit(i, { return_confirmed: e.target.checked })} />Source states this date</label>}
                    <label>or games out<input type="number" min="1" max="82" value={c.games} onChange={(e) => edit(i, { games: e.target.value, return_date: '', game_only: false })} style={{ width: 70 }} /></label>
                    <label className="tog"><input type="checkbox" checked={c.game_only} onChange={(e) => edit(i, { game_only: e.target.checked, return_date: '', games: '' })} />Next game only</label>
                    {!c.return_date && !c.games && !c.game_only && <span className="warn">No date: counts as out for the season</span>}
                    {c.return_date && !c.return_confirmed && <span className="warn">Estimate: used for the ranking, shown as “return not confirmed”</span>}
                  </>}
                  {c.status === 'Min restriction' && <label>Cap (min)<input type="number" min="1" max="47" value={c.cap} onChange={(e) => edit(i, { cap: e.target.value })} style={{ width: 70 }} /></label>}
                </div>
                <div className="row">{TAGS.map(([t, l]) => (
                  <label className="tog" key={t}><input type="checkbox" checked={c.tags.includes(t)} onChange={(e) => edit(i, { tags: e.target.checked ? [...c.tags, t] : c.tags.filter((x) => x !== t) })} />{l}</label>
                ))}</div>
                {c.evidence?.length > 0 && <p className="mute ev">“{c.evidence.join(' … ')}”</p>}
              </div>
            );
          })}
          <div className="row">
            <button className="btn" onClick={() => setCards((cs) => [...cs, blank()])}>Add a player</button>
            <button className="btn pri" onClick={save} disabled={busy || !cards.length}>Save and re-rank</button>
          </div>
        </>
      )}

      <h3>Recent posts</h3>
      {recent.length ? <div className="tw"><table>
        <thead><tr><th>When</th><th>Player</th><th>Status</th><th>Tags</th><th>Source</th><th /></tr></thead>
        <tbody>{recent.map((r) => (
          <tr key={r.id} className={r.withdrawn ? 'mute' : ''}>
            <td><LocalTime at={r.when} /></td><td>{r.full_name}</td>
            <td>{r.status ? `${r.status}${r.return_date ? ` until ${r.return_date}${r.return_confirmed ? '' : ' (est.)'}` :r.status === 'Out' ? ' (season)' : ''}${r.cap ? ` · ${r.cap} min` : ''}` : '–'}</td>
            <td>{r.tags.join(', ') || '–'}</td>
            <td>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.source}</a> : r.source} · T{r.tier}</td>
            <td>{r.withdrawn ? 'Withdrawn' : r.expired ? 'Expired' : <button className="btn" onClick={() => withdraw(r.id)}>Withdraw</button>}</td>
          </tr>
        ))}</tbody>
      </table></div> : <p className="mute">No posts yet.</p>}
    </div>
  );
}
