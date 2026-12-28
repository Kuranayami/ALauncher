import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyThemeToDom, getStoredTheme } from './themes';
import './index.css';
import App from './App';

applyThemeToDom(getStoredTheme());

// Detect Linux so WebKit2GTK uses guaranteed-installed crisp system fonts instead of broken webfont/ui-monospace fallbacks
if (typeof navigator !== 'undefined' && /linux/i.test(`${navigator.platform} ${navigator.userAgent}`)) {
  document.documentElement.dataset.platform = 'linux';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
