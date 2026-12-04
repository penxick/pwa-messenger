import { useState } from 'react';
import { getImagePreviewSource } from '../api/mediaPolicy';
import { useProtectedFile } from '../api/useProtectedFile';
import ProtectedImage from './ProtectedImage';

export default function PreviewAttachmentImage({ attachment, active, chatId, style }) {
  const [requested, setRequested] = useState(false);
  const [readyOriginal, setReadyOriginal] = useState(null);
  const [decodeError, setDecodeError] = useState(null);
  const original = useProtectedFile(attachment.url, active && requested, chatId);
  const ready = Boolean(original.url && readyOriginal === original.url);
  const preview = useProtectedFile(getImagePreviewSource(attachment), active && !ready, chatId);
  const url = ready ? original.url : preview.url;
  const originalError = original.error || (decodeError && decodeError.url === original.url ? decodeError.message : null);
  const name = attachment.fileName || 'Фото';
  if (!url) return preview.error ? <div>
    <span role="alert">{preview.error}</span>
    <button type="button" onClick={preview.retry}>Повторить загрузку изображения</button>
  </div> : <span>Загрузка вложения...</span>;
  const image = <ProtectedImage src={url} alt={name} style={style} />;
  if (ready) return image;
  const label = `${originalError ? 'Повторить загрузку оригинала' : 'Загрузить оригинал'} ${name}`;
  const pending = requested && !originalError;
  return <>
    {original.url && !originalError && <img key={original.url} src={original.url} alt="" aria-hidden="true" style={{ display: 'none' }}
      onLoad={async event => {
        const staged = event.currentTarget;
        try {
          await staged.decode?.();
          if (staged.isConnected) setReadyOriginal(original.url);
        } catch {
          if (staged.isConnected) setDecodeError({ url: original.url, message: 'Не удалось показать оригинал' });
        }
      }}
      onError={() => setDecodeError({ url: original.url, message: 'Не удалось показать оригинал' })} />}
    <button type="button" aria-label={label} title={label} aria-busy={pending} disabled={pending}
      onClick={() => { if (requested) original.retry(); else setRequested(true); }}
      style={{ display: 'block', border: 0, padding: 0, background: 'transparent', textAlign: 'left', cursor: 'zoom-in',
        width: style?.width || '100%', maxWidth: style?.maxWidth, borderRadius: style?.borderRadius }}>
      {image}
    </button>
    {originalError && <span role="alert" style={{ color: '#ef4444', fontSize: 12 }}>{originalError}</span>}
  </>;
}
