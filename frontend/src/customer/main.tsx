import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { configure, defaultApiBase } from '../api';
import { CustomerApp } from './App';
import { startOfflineWatch } from './offline';
import { registerServiceWorker } from './pwa';
import '../glass.css';
import './customer.css';

configure(defaultApiBase(), '', false);
startOfflineWatch();
registerServiceWorker();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CustomerApp />
  </StrictMode>,
);
