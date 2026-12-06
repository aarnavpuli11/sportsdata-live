'use client';
import { useEffect, useState } from 'react';
import { etStamp, localStamp } from '../lib/et.mjs';

// A timestamp in the viewer's own time zone ("Dec 6, 2:02 AM MST"). The
// server can't know that zone, so it renders Eastern first and the browser
// swaps in local time right after hydration (no mismatch warning).
export default function LocalTime({ at }) {
  const [text, setText] = useState(() => etStamp(at));
  useEffect(() => { setText(localStamp(at)); }, [at]);
  return <time dateTime={at ? new Date(at).toISOString() : undefined}>{text}</time>;
}
