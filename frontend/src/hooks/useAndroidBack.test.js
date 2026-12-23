// Jest 27 can't resolve react-router v7 package exports; point at the CJS builds directly
jest.mock('react-router-dom', () => jest.requireActual('../../node_modules/react-router-dom/dist/index.js'), { virtual: true });
jest.mock('react-router/dom', () => jest.requireActual('../../node_modules/react-router/dist/development/dom-export.js'), { virtual: true });
jest.mock('react-router', () => jest.requireActual('../../node_modules/react-router/dist/development/index.js'), { virtual: true });
import { act } from 'react';
import { createRoot } from 'react-dom/client';
const { TextEncoder, TextDecoder } = require('util');
Object.assign(global, { TextEncoder, TextDecoder });
const { BrowserRouter, useLocation, useNavigate } = require('react-router-dom');
const { useAndroidBack } = require('./useAndroidBack');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let nav; let loc;
const Probe = ({ member }) => {
  useAndroidBack(member);
  nav = useNavigate();
  loc = useLocation();
  return null;
};

let root; let container;
const mount = async (member, path) => {
  window.history.replaceState(null, '', path);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<BrowserRouter><Probe member={member} /></BrowserRouter>));
};
const back = async () => { let r; await act(async () => { r = window.cycleCoachHandleBack(); }); return r; };

afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ''; });

test('Predictor opened from dashboard: Back returns to dashboard, then Back on dashboard exits', async () => {
  await mount(true, '/app');
  await act(async () => nav('/predictor'));
  expect(await back()).toBe(true);
  await act(async () => new Promise(r => setTimeout(r, 200)));
  expect(loc.pathname).toBe('/app');
  expect(await back()).toBe(false);
});

test('Deep-linked in-app page with no history goes to dashboard instead of exiting', async () => {
  await mount(true, '/privacy');
  expect(await back()).toBe(true);
  expect(loc.pathname).toBe('/app');
});

test('Open dialog is closed by Back before any navigation', async () => {
  await mount(true, '/predictor');
  const dlg = document.createElement('div');
  dlg.setAttribute('role', 'dialog'); dlg.setAttribute('data-state', 'open');
  document.body.appendChild(dlg);
  const esc = jest.fn();
  document.addEventListener('keydown', e => e.key === 'Escape' && esc());
  expect(await back()).toBe(true);
  expect(esc).toHaveBeenCalled();
  expect(loc.pathname).toBe('/predictor');
});

test('Signed-out: Back from login goes home, exits from home', async () => {
  await mount(false, '/');
  await act(async () => nav('/login'));
  expect(await back()).toBe(true);
  await act(async () => new Promise(r => setTimeout(r, 200)));
  expect(loc.pathname).toBe('/');
  expect(await back()).toBe(false);
});

test('Handler is removed on unmount', async () => {
  await mount(true, '/app');
  await act(async () => root.unmount());
  expect(window.cycleCoachHandleBack).toBeUndefined();
  root = createRoot(container);
});
