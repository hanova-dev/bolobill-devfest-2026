import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

async function start() {
  if (import.meta.env.VITE_STANDALONE === '1') {
    const {installStandalone} = await import('./standalone/install.ts');
    await installStandalone();
  }
  createRoot(document.getElementById('root')!).render(<App />);
}

void start();
