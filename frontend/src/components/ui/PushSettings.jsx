import { useEffect, useState } from 'react';
import { disablePush, enablePush, pushEnabled, supportedPush } from '../../api/push';

export default function PushSettings({ palette }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let active = true;
    pushEnabled().then(value => { if (active) setEnabled(value); })
      .catch(() => { if (active) setMessage('Не удалось проверить подписку уведомлений'); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);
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
      <button type="button" disabled={busy || checking || !supportedPush()} onClick={toggle}
        style={{ width: '100%', minHeight: 56, padding: '0 18px', textAlign: 'left', borderRadius: 14,
          border: `1px solid ${palette.border}`, color: palette.text, background: palette.cardBg,
          fontSize: 18, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
        {checking ? 'Проверка уведомлений…' : enabled ? '🔔 Уведомления: включены' : '🔕 Включить уведомления'}
      </button>
      {!supportedPush() && <p style={{ color: palette.muted, fontSize: 13 }}>Push недоступен в этом браузере. На iPhone добавьте приложение на экран «Домой».</p>}
      {message && <p role="status" style={{ color: palette.muted, fontSize: 13 }}>{message}</p>}
    </div>
  );
}
