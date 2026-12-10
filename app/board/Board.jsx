'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';

const Jersey = dynamic(() => import('../../components/Player3DShowcase'), { ssr: false });

export default function Board() {
  const [mount, setMount] = useState(null);
  useEffect(() => {
    import('./ui.mjs').then(m => m.start());

    // Keep one WebGL context when the original board redraws its tabs.
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;inset:0';
    const sync = () => {
      const target = document.querySelector('#pp [data-jersey]');
      if (target && host.parentNode !== target) target.append(host);
      const key=target?.dataset.jersey;
      setMount(old=>old?.key===key ? old : key ? {host,key,player:JSON.parse(key)} : null);
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.getElementById('view'), {childList:true,subtree:true});
    sync();
    return () => {observer.disconnect(); host.remove();};
  }, []);
  return mount ? createPortal(<Jersey player={mount.player} />, mount.host) : null;
}
