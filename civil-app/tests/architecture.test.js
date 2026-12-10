import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createApp} from '../src/App.js';
test('controller composes all existing views, shell and shared UI without a backend',()=>{
  const previous=globalThis.window;
  globalThis.window={localStorage:{getItem:()=>null}};
  try {
    const App=createApp(React);
    const instance=new App({});
    for(const name of ['home','categoryPage','expertsPage','expertPage','request','orders','tracking','market','cartPage','favorites','messages','conversation','profile','ai','estimatePage','management','header','sheets','nav','avatar','roleTracking','roleConversation'])assert.equal(typeof instance[name],'function',name);
    const html=renderToStaticMarkup(instance.render());
    for(const token of ['site-header','bottom-nav','hero-photo','service-grid','project-overview','assistant-entry','expert-strip','CIVIL'])assert.ok(html.includes(token),token);
  } finally {if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});
