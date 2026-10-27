import { useState } from 'react';
import { disablePush, enablePush, supportedPush } from '../../api/push';

export default function PushSettings({ palette }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [enabled, setEnabled] = useState(() => supportedPush() && Notification.permission === 'granted');
  async function toggle() {
    setBusy(true); setMessage('');
    try {
      if (enabled) { await disablePush(); setEnabled(false); setMessage('Уведомления отключены на этом устройстве'); }
      else { await enablePush(); setEnabled(true); setMessage('Уведомления включены на этом устройстве'); }
    } catch (e) { setMessage(e.message || 'Ошибка настройки уведомлений'); }
    finally { setBusy(false); }
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <button type="button" disabled={busy || !supportedPush()} onClick={toggle}
        style={{ width: '100%', minHeight: 56, padding: '0 18px', textAlign: 'left', borderRadius: 14,
          border: `1px solid ${palette.border}`, color: palette.text, background: palette.cardBg,
          fontSize: 18, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
        {enabled ? '🔔 Уведомления: включены' : '🔕 Включить уведомления'}
      </button>
      {!supportedPush() && <p style={{ color: palette.muted, fontSize: 13 }}>Push недоступен в этом браузере. На iPhone добавьте приложение на экран «Домой».</p>}
      {message && <p role="status" style={{ color: palette.muted, fontSize: 13 }}>{message}</p>}
    </div>
  );
}
