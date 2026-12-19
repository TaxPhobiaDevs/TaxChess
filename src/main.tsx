import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { boardThemeCss, pieceSetCss } from '@/lib/appearance';
import App from './App';
import './styles.css';

const style = document.createElement('style');
style.textContent = `${pieceSetCss()}\n${boardThemeCss()}`;
document.head.appendChild(style);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
