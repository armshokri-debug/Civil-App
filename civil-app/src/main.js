import React from 'react';
import {createRoot} from 'react-dom/client';
import {createApp} from './App.js';
import {createPortal} from './Portal.js';
import './index.css';
import './architectural-minimal.css';
const root=createRoot(document.getElementById('root'));
if(import.meta.env.MODE==='cloud'){
  // Explicit build mode only. No live-to-demo fallback.
  import('./cloud-entry.js').then(({CloudEntry})=>root.render(React.createElement(CloudEntry))).catch(()=>root.render(React.createElement('p',{role:'alert'},'پیکربندی فضای عملیاتی سیویل نامعتبر است.')));
}else root.render(React.createElement(createPortal(React,createApp(React))));
