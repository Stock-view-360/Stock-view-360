import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {isNativeCapacitorRuntime} from './lib/apiBase.ts';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (isNativeCapacitorRuntime()) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if ('caches' in window) {
        void caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => {});
      }
    } else {
      void navigator.serviceWorker.register('/sw.js', {scope: '/'}).catch(() => {});
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);
