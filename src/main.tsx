import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { bootStudio } from './store/boot';

const stopAutosave = bootStudio();
if (import.meta.hot) import.meta.hot.dispose(stopAutosave);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
