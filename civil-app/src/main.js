import React from 'react';
import {createRoot} from 'react-dom/client';
import {createApp} from './App.js';
import {createPortal} from './Portal.js';
import './index.css';
import './architectural-minimal.css';
createRoot(document.getElementById('root')).render(React.createElement(createPortal(React,createApp(React))));
