import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { openPrivateChat } from '../api/api';
import { sessionSignal } from '../api/session';
import './ChatMessageActions.css';

export default function PrivateChatIdentity({ currentUserId, targetUserId, children, onOpen }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!Number.isSafeInteger(currentUserId) || !Number.isSafeInteger(targetUserId)
      || targetUserId <= 0 || currentUserId === targetUserId) return children;

  async function openChat() {
    if (pending.current) return;
    const lifetime = sessionSignal();
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const chat = await openPrivateChat({ currentUserId, targetUserId });
      if (lifetime.aborted || window.location.pathname !== pathname) return;
      const chatId = chat.chatId ?? chat.id;
      if (!Number.isSafeInteger(chatId) || chatId <= 0) throw new Error('Missing chat ID');
      onOpen?.();
      const destination = '/chats/' + chatId;
      if (destination !== pathname) navigate(destination);
    } catch {
      if (!lifetime.aborted) setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="penx-private-chat-identity" disabled={busy} onClick={openChat}>{children}</button>
    {failed && <span className="penx-private-chat-error" role="alert">Не удалось открыть чат</span>}
  </>;
}
