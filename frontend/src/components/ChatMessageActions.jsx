import { useEffect, useRef, useState } from 'react';
import { useChats } from '../api/queries';
import './ChatMessageActions.css';

export function MessageRow({ children, id, mine, selecting, selected, highlighted, onSelect, onMenu }) {
  const press = useRef(null);
  const suppressClick = useRef(false);

  function cancelHold() {
    clearTimeout(press.current?.timer);
    press.current = null;
  }

  useEffect(() => () => clearTimeout(press.current?.timer), []);

  function onPointerDown(event) {
    suppressClick.current = false;
    if (selecting || event.pointerType !== 'touch' || interactive(event.target)) return;
    const { clientX: x, clientY: y } = event;
    press.current = { x, y, timer: setTimeout(() => {
      suppressClick.current = true;
      onMenu();
    }, 480) };
  }

  function interactive(target) {
    return Boolean(target.closest('button, a, input, video, audio, [data-message-media]'));
  }

  return (
    <div
      className={`penx-message-row ${mine ? 'penx-message-row--mine' : ''} ${highlighted ? 'penx-message-row--highlighted' : ''}`}
      data-message-id={id}
      onContextMenu={event => {
        if (selecting || interactive(event.target)) return;
        event.preventDefault();
        cancelHold();
        onMenu();
      }}
      onPointerDown={onPointerDown}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onPointerMove={event => {
        if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 9) cancelHold();
      }}
      onClick={event => {
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        if (selecting && !interactive(event.target)) onSelect();
      }}
    >
      {selecting
        ? <input className="penx-message-select" type="checkbox" aria-label="Выбрать сообщение" checked={selected} onChange={onSelect} />
        : <button type="button" className="penx-message-more" aria-label="Действия с сообщением" onClick={onMenu}>⋯</button>}
      {children}
    </div>
  );
}

export function ActionDialog({ title, onClose, busy, children, menu = false }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={dialogRef} className={`penx-action-dialog ${menu ? 'penx-action-menu' : ''}`}
      aria-label={title}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={event => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}>
      <div className="penx-action-content">
        {!menu && <h2>{title}</h2>}
        {children}
      </div>
    </dialog>
  );
}

export function QuoteBar({ label, preview, onJump, onClose, closeLabel = 'Закрыть' }) {
  const content = <><strong>{label}</strong><span>{preview}</span></>;
  return (
    <div className="penx-quote-bar">
      {onJump
        ? <button type="button" className="penx-quote-body" onClick={onJump}>{content}</button>
        : <div className="penx-quote-body">{content}</div>}
      {onClose && <button type="button" className="penx-quote-close" onClick={onClose} aria-label={closeLabel}>×</button>}
    </div>
  );
}

export function ForwardRecipients({ userId, selected, onSelect, disabled }) {
  const { data, error, isPending } = useChats(userId);
  const [search, setSearch] = useState('');
  const names = chat => chat.groupName || chat.title || chat.otherUser?.username || chat.username || `Чат ${chat.chatId}`;
  const chats = (data || []).filter(chat => names(chat).toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      <input className="penx-recipient-search" aria-label="Поиск чатов" placeholder="Поиск чатов" value={search}
        onChange={event => setSearch(event.target.value)} disabled={disabled} />
      {isPending && <p>Загрузка чатов…</p>}
      {error && !data && <p role="alert">{error.message}</p>}
      {data && !chats.length && <p>Чаты не найдены</p>}
      <div className="penx-recipient-list">
        {chats.map(chat =>
          <label key={chat.chatId}>
            <input type="radio" name="penx-forward-recipient" checked={selected === chat.chatId}
              onChange={() => onSelect({ chatId: chat.chatId, name: names(chat) })} disabled={disabled} />
            {names(chat)}
          </label>
        )}
      </div>
    </>
  );
}
