import { useCallback, useEffect, useState } from 'react';
import { downloadProtectedAvatar } from '../api/api';
import { isProtectedAvatarSource } from '../api/mediaPolicy';
import { useProtectedFile } from '../api/useProtectedFile';
import { visibilityPool } from '../api/visibilityPool';

// Keep a valid image source while the authenticated avatar is loading or unavailable.
const avatarPlaceholder = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 48 48%22%3E%3Ccircle cx=%2224%22 cy=%2224%22 r=%2224%22 fill=%22%238a27dc%22/%3E%3Ccircle cx=%2224%22 cy=%2219%22 r=%228%22 fill=%22%23fff%22 opacity=%22.85%22/%3E%3Cpath d=%22M10 41c1-9 7-13 14-13s13 4 14 13%22 fill=%22%23fff%22 opacity=%22.85%22/%3E%3C/svg%3E';

function AvatarImage({ src, alt, ref, ...props }) {
  const { url } = useProtectedFile(src, true, undefined, downloadProtectedAvatar);
  const [failedUrl, setFailedUrl] = useState(null);
  return <img {...props} ref={ref} alt={alt} src={url && failedUrl !== url ? url : avatarPlaceholder}
    onError={() => setFailedUrl(url)} />;
}

export default function ProtectedImage({ src, alt = '', ref, ...props }) {
  const protectedSource = isProtectedAvatarSource(src);
  const [element, setElement] = useState(null);
  const [nearViewport, setNearViewport] = useState(false);
  const canObserve = typeof IntersectionObserver === 'function';
  const imageRef = useCallback(node => {
    setElement(node);
    if (typeof ref === 'function') return ref(node);
    else if (ref) ref.current = node;
  }, [ref]);
  useEffect(() => {
    if (!protectedSource || !element || !canObserve) return;
    let root = element.parentElement;
    while (root && !['auto', 'scroll'].includes(getComputedStyle(root).overflowY)) root = root.parentElement;
    return visibilityPool.observe(element, { root, rootMargin: '150px' }, entry => {
      setNearViewport(entry.isIntersecting);
    });
  }, [protectedSource, element, canObserve]);
  if (protectedSource && (!canObserve || nearViewport)) return <AvatarImage {...props} ref={imageRef} alt={alt} src={src} />;
  return <img {...props} ref={imageRef} alt={alt} src={protectedSource ? avatarPlaceholder : src} />;
}

export function DeferredMedia({ children, releaseOffscreen = false }) {
  const [element, setElement] = useState(null);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState(28);
  const canObserve = typeof IntersectionObserver === 'function';
  useEffect(() => {
    if (!element || !canObserve) return;
    let root = element.parentElement;
    while (root && !['auto', 'scroll'].includes(getComputedStyle(root).overflowY)) root = root.parentElement;
    let stopLoad = () => {};
    stopLoad = visibilityPool.observe(element, { root, rootMargin: '150px' }, entry => {
      if (entry.isIntersecting) { setVisible(true); if (!releaseOffscreen) stopLoad(); }
    });
    const stopEviction = releaseOffscreen ? visibilityPool.observe(element, { root, rootMargin: '1000px' }, entry => {
      if (!entry.isIntersecting) {
        setHeight(Math.max(28, element.getBoundingClientRect().height));
        setVisible(false);
      }
    }) : null;
    return () => { stopLoad(); stopEviction?.(); };
  }, [element, releaseOffscreen, canObserve]);
  return <div ref={setElement} style={{ minHeight: visible || !canObserve ? 28 : height }}>{visible || !canObserve ? children : 'Вложение'}</div>;
}
