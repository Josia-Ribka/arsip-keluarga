import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './sim/llm'; // registers the optional Claude hooks (inactive until a key is set)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.DEV) {
  void Promise.all([import('./store'), import('./render/bridge')]).then(([s, b]) => {
    Object.assign(window, { __ui: s.useUI, __bridge: b.bridge, __project: b.project });
  });
}
