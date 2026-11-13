import { useCallback, useEffect, useState } from 'react';
import { downloadProtectedAvatar } from '../api/api';
import { isProtectedAvatarSource } from '../api/mediaPolicy';
import { useProtectedFile } from '../api/useProtectedFile';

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
    const observer = new IntersectionObserver(entries => {
      setNearViewport(entries.some(entry => entry.isIntersecting));
    }, { root, rootMargin: '150px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [protectedSource, element, canObserve]);
  if (protectedSource && (!canObserve || nearViewport)) return <AvatarImage {...props} ref={imageRef} alt={alt} src={src} />;
  return <img {...props} ref={imageRef} alt={alt} src={protectedSource ? undefined : src} />;
}

export function DeferredMedia({ children, releaseOffscreen = false }) {
  const [element, setElement] = useState(null);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState(28);
  useEffect(() => {
    if (!element) return;
    let root = element.parentElement;
    while (root && !['auto', 'scroll'].includes(getComputedStyle(root).overflowY)) root = root.parentElement;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); if (!releaseOffscreen) observer.disconnect(); }
    }, { root, rootMargin: '150px' });
    observer.observe(element);
    const eviction = releaseOffscreen ? new IntersectionObserver(entries => {
      if (entries.every(entry => !entry.isIntersecting)) {
        setHeight(Math.max(28, element.getBoundingClientRect().height));
        setVisible(false);
      }
    }, { root, rootMargin: '1000px' }) : null;
    eviction?.observe(element);
    return () => { observer.disconnect(); eviction?.disconnect(); };
  }, [element, releaseOffscreen]);
  return <div ref={setElement} style={{ minHeight: visible ? 28 : height }}>{visible ? children : 'Вложение'}</div>;
}
