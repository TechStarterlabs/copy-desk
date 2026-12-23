// Loads Google Identity Services once (used for sign-in and for the Google Sheets export).
const GSI_SRC = 'https://accounts.google.com/gsi/client';
let gsiPromise = null;

export function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gsiPromise) {
    gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GSI_SRC;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        gsiPromise = null;
        reject(new Error('Could not load Google sign-in. Check your connection and reload the page.'));
      };
      document.head.appendChild(s);
    });
  }
  return gsiPromise;
}
