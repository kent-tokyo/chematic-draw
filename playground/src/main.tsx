// Both browser URLs mount the same viewer and drawing workspace.
import { mountApp } from '../../web/src/App.tsx';

// Set here and not in the page: the page's security policy allows no inline scripts.
window.__CHEMATIC_PLAYGROUND__ = true;
mountApp();

// Keep the app usable without a network after the first visit (built site only).
if (import.meta.env.PROD && window.parent === window && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const script = new URL(window.location.pathname.includes('/playground') ? '../sw.js' : './sw.js', window.location.href);
    navigator.serviceWorker.register(script).catch((error: unknown) => console.warn('Offline support is unavailable:', error));
  });
}
