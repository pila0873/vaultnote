import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CryptoGate } from './features/crypto/CryptoGate';
import { Toast } from './components/Toast';
import './styles.css';
import './a11y.css';

const container = document.getElementById('root');
if (!container) throw new Error('#root not found in index.html');

createRoot(container).render(
  <StrictMode>
    <App />
    <CryptoGate />
    <Toast />
  </StrictMode>,
);
