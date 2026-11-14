import { useCallback, useEffect, useState } from 'react';
import { downloadProtectedAvatar } from '../api/api';
import { isProtectedAvatarSource } from '../api/mediaPolicy';
import { useProtectedFile } from '../api/useProtectedFile';
import { visibilityPool } from '../api/visibilityPool';

function AvatarImage({ src, alt, ref, ...props }) {
  const { url } = useProtectedFile(src, true, undefined, downloadProtectedAvatar);
  return <img {...props} ref={ref} alt={alt} src={url || undefined} />;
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
  return <img {...props} ref={imageRef} alt={alt} src={protectedSource ? undefined : src} />;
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
