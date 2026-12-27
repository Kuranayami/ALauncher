import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyThemeToDom, getStoredTheme } from './themes';
import './index.css';
import App from './App';

applyThemeToDom(getStoredTheme());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
