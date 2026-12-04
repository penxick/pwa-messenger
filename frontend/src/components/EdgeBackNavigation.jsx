import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

function parentRoute(location) {
  if (/^\/chats\/\d+$/.test(location.pathname)) return '/chats';
  if (/^\/users\/\d+$/.test(location.pathname)) {
    const chatId = location.state?.chatId;
    return /^\d+$/.test(String(chatId || '')) ? `/chats/${chatId}` : '/chats';
  }
  if (['/profile', '/theme', '/chat-theme'].includes(location.pathname)) return '/settings';
  return null;
}

export default function EdgeBackNavigation() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    let start = null;
    const parent = parentRoute(location);
    const canBack = () => {
      const event = new Event('penx:edge-can-back', { cancelable: true });
      document.dispatchEvent(event);
      if (event.defaultPrevented) return true;
      const dialog = [...document.querySelectorAll('[role="dialog"]')].some(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
      return !dialog && Boolean(parent);
    };
    const onStart = event => {
      start = null;
      if (!window.matchMedia('(max-width: 849px)').matches || event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (touch.clientX > 24 || window.getSelection()?.toString()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,select,button,a,video,audio,[contenteditable="true"],[role="slider"]')) return;
      for (let node = target; node && node !== document.body; node = node.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(node).overflowX) && node.scrollWidth > node.clientWidth + 1) return;
      }
      if (!canBack()) return;
      start = { x: touch.clientX, y: touch.clientY, id: touch.identifier, time: Date.now() };
    };
    const onMove = event => {
      if (!start || event.touches.length !== 1) { start = null; return; }
      const touch = event.touches[0];
      if (touch.identifier !== start.id) { start = null; return; }
      const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
      if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
      if (dx > 16 && dx > Math.abs(dy) * 1.5 && event.cancelable) event.preventDefault();
    };
    const onEnd = event => {
      if (!start) return;
      const touch = [...event.changedTouches].find(item => item.identifier === start.id);
      const dx = touch ? touch.clientX - start.x : 0, dy = touch ? touch.clientY - start.y : 0;
      const valid = dx >= 60 && dx > Math.abs(dy) * 1.5 && Date.now() - start.time < 1200;
      start = null;
      if (!valid || !canBack()) return;
      const back = new Event('penx:edge-back', { cancelable: true });
      document.dispatchEvent(back);
      if (!back.defaultPrevented && parent) navigate(parent, { replace: true });
    };
    const onCancel = () => { start = null; };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
    };
  }, [location, navigate]);
  return null;
}
