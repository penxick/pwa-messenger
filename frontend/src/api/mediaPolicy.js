// Avoid allocating full large blobs just because an attachment entered the viewport.
export function canAutoLoadAttachment(attachment) {
  if (attachment?.fileSize == null) return false;
  const size = Number(attachment?.fileSize);
  if (attachment?.attachmentType === 'IMAGE') return Number.isFinite(size) && size >= 0 && size <= 8 * 1024 * 1024;
  if (attachment?.attachmentType === 'AUDIO') return Number.isFinite(size) && size >= 0 && size <= 2 * 1024 * 1024;
  return false;
}

export function isProtectedAvatarSource(src) {
  return typeof src === 'string' && /^\/api\/(?:users|groups|channels)\/\d+\/avatar\?v=[a-f0-9]+(?:&preview=true)?$/.test(src);
}

export function getImagePreviewSource(attachment) {
  if (attachment?.attachmentType !== 'IMAGE' || !canAutoLoadAttachment(attachment)
    || Number(attachment.fileSize) < 128 * 1024
    || !['image/png', 'image/jpeg'].includes(attachment.contentType?.toLowerCase())) return null;
  const original = attachment.url;
  return typeof original === 'string' && /^\/api\/chats\/files\/[^/?#]+$/.test(original)
    && attachment.previewUrl === `${original}?preview=true` ? attachment.previewUrl : null;
}
