import { effectsCss, lightTheme, themeCss } from '@diagram/render';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './styles.css';

// The design tokens shared with the SVG renderer, as CSS variables (light, and dark when the
// operating system prefers it).
const tokens = document.createElement('style');
// Then the animation effects (flow, pulse), the same rules exported SVGs carry.
tokens.textContent = `${themeCss()}\n${effectsCss(lightTheme)}`;
document.head.append(tokens);

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
