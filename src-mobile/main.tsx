import React from 'react';
import ReactDOM from 'react-dom/client';
import './mobile.css';
import { MobileApp } from './App';

ReactDOM.createRoot(document.getElementById('mobile-root')!).render(
  <React.StrictMode>
    <MobileApp />
  </React.StrictMode>
);
