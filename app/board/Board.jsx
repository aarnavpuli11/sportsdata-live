'use client';
import { useEffect } from 'react';

// Starts the SportsData Live app (app/board/ui.mjs) once the shell is on the page.
export default function Board() {
  useEffect(() => {
    import('./ui.mjs').then((m) => m.start());
  }, []);
  return null;
}
