// Jest 27 can't resolve react-router v7 package exports; point at the CJS builds directly
jest.mock('react-router-dom', () => jest.requireActual('../../node_modules/react-router-dom/dist/index.js'), { virtual: true });
jest.mock('react-router/dom', () => jest.requireActual('../../node_modules/react-router/dist/development/dom-export.js'), { virtual: true });
jest.mock('react-router', () => jest.requireActual('../../node_modules/react-router/dist/development/index.js'), { virtual: true });
jest.mock('@/components/ui/calendar', () => ({ Calendar: () => <div data-testid="calendar-grid">calendar</div> }), { virtual: true });
jest.mock('@/components/ui/popover', () => jest.requireActual('../components/ui/popover.jsx'), { virtual: true });
jest.mock('@/components/ui/button', () => jest.requireActual('../components/ui/button.jsx'), { virtual: true });
jest.mock('@/lib/utils', () => jest.requireActual('../lib/utils.js'), { virtual: true });

import { act } from 'react';
import { createRoot } from 'react-dom/client';

const { TextEncoder, TextDecoder } = require('util');
Object.assign(global, { TextEncoder, TextDecoder });
global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { BrowserRouter, useLocation, useNavigate } = require('react-router-dom');
const { useAndroidBack } = require('./useAndroidBack');
const { DatePicker } = require('../components/ui/date-picker.jsx');
const { Dialog, DialogContent, DialogTitle, DialogDescription } = require('../components/ui/dialog.jsx');

let nav; let loc;
const Probe = ({ children }) => {
  useAndroidBack(true);
  nav = useNavigate();
  loc = useLocation();
  return children;
};

let root; let container;
const mount = async (ui) => {
  window.history.replaceState(null, '', '/app');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<BrowserRouter><Probe>{ui}</Probe></BrowserRouter>));
  await act(async () => nav('/predictor'));
};
const settle = () => act(async () => new Promise(r => setTimeout(r, 200)));
const back = async () => { let r; await act(async () => { r = window.cycleCoachHandleBack(); }); await settle(); return r; };

afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ''; });

test('Phase Predictor calendar: 1st Back closes calendar and stays, 2nd Back returns to dashboard', async () => {
  await mount(<DatePicker value="" onChange={() => {}} testId="prediction-date-input" />);
  const trigger = document.querySelector('[data-testid="prediction-date-input"]');
  await act(async () => {
    trigger.click();
  });
  expect(document.querySelector('[data-testid="calendar-grid"]')).not.toBeNull();

  expect(await back()).toBe(true);
  expect(document.querySelector('[data-testid="calendar-grid"]')).toBeNull();
  expect(loc.pathname).toBe('/predictor');

  expect(await back()).toBe(true);
  expect(loc.pathname).toBe('/app');
});

test('Open dialog: 1st Back closes it and stays, 2nd Back navigates', async () => {
  const Wrapped = () => {
    const [open, setOpen] = require('react').useState(true);
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="test-dialog"><DialogTitle>t</DialogTitle><DialogDescription>d</DialogDescription></DialogContent>
      </Dialog>
    );
  };
  await mount(<Wrapped />);
  expect(document.querySelector('[data-testid="test-dialog"]')).not.toBeNull();
  await back();
  expect(document.querySelector('[data-testid="test-dialog"]')).toBeNull();
  expect(loc.pathname).toBe('/predictor');
  await back();
  expect(loc.pathname).toBe('/app');
});

test.each(['menu', 'listbox'])('Open %s (dropdown/select) is dismissed before navigating', async (role) => {
  const onEsc = jest.fn();
  await mount(<div role={role} data-state="open" />);
  document.addEventListener('keydown', e => e.key === 'Escape' && onEsc());
  await back();
  expect(onEsc).toHaveBeenCalledTimes(1);
  expect(loc.pathname).toBe('/predictor');
});

test('Custom overlay marked data-back-dismiss is dismissed before navigating', async () => {
  const onEsc = jest.fn();
  await mount(<div data-back-dismiss />);
  document.addEventListener('keydown', e => e.key === 'Escape' && onEsc());
  await back();
  expect(onEsc).toHaveBeenCalledTimes(1);
  expect(loc.pathname).toBe('/predictor');
});

test('Closed overlays do not block navigation', async () => {
  await mount(<><div role="dialog" data-state="closed" /><div role="listbox" data-state="closed" /></>);
  await back();
  expect(loc.pathname).toBe('/app');
});
