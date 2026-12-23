import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Open overlays that Back should dismiss first: dialogs, popovers/date pickers, menus, select lists, custom menus
const OVERLAY_SELECTOR = ['dialog', 'alertdialog', 'menu', 'listbox'].map(r => `[role="${r}"][data-state="open"]`).concat('[data-back-dismiss]').join(', ');
const openDialog = () => document.querySelector(OVERLAY_SELECTOR);

// Native Android Back (called from MainActivity). Returns true when handled; false lets the app exit.
export const useAndroidBack = (isMember) => {
  const navigate = useNavigate();
  const location = useLocation();
  const state = useRef({});
  state.current = { navigate, pathname: location.pathname, isMember };

  useEffect(() => {
    window.cycleCoachHandleBack = () => {
      const { navigate: go, pathname, isMember: member } = state.current;
      if (openDialog()) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return true;
      }
      const home = member ? '/app' : '/';
      const roots = member ? ['/app'] : ['/', '/info', '/pricing'];
      if (roots.includes(pathname)) return false;
      if ((window.history.state?.idx ?? 0) > 0) go(-1);
      else go(home, { replace: true });
      return true;
    };
    return () => { delete window.cycleCoachHandleBack; };
  }, []);
};
