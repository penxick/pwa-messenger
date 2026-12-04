import PrivateChatIdentity from './PrivateChatIdentity';
import { canAutoLoadAttachment, getImagePreviewSource } from '../api/mediaPolicy';
import PreviewAttachmentImage from './PreviewAttachmentImage';
import { useProtectedFile } from '../api/useProtectedFile';
import { useEffect, useMemo, useState } from "react";
import ProtectedImage, { DeferredMedia } from './ProtectedImage';
import { useInfiniteQuery } from '@tanstack/react-query';
import { getMessagePage } from '../api/api';
import { denyCachedChat } from '../api/sessionCache';
import { authFetch, setChatNotificationsMuted } from "../api/api";

const panel = { width: "min(370px, 34vw)", minWidth: 290, height: "100%", overflowY: "auto", flexShrink: 0, background: "var(--penx-info-background)", borderLeft: "1px solid var(--penx-action-border)", color: "var(--penx-action-text)", boxSizing: "border-box" };
const categories = ["Медиа", "Файлы", "Ссылки", "Голос"];

function FilePreview({ attachment, active, chatId }) {
  if (getImagePreviewSource(attachment)) return <PreviewAttachmentImage attachment={attachment} active={active} chatId={chatId}
    style={{ width: '100%', height: 115, objectFit: 'cover', borderRadius: 6 }} />;
  return <OriginalFilePreview attachment={attachment} active={active} chatId={chatId} />;
}

function OriginalFilePreview({ attachment, active, chatId }) {
  const [requested, setRequested] = useState(false);
  const preview = canAutoLoadAttachment(attachment);
  const { url, error } = useProtectedFile(attachment?.url, active && (preview || requested), chatId);
  if (!preview && !requested) return <button type="button" onClick={() => setRequested(true)} style={{ color: "var(--penx-info-link)", background: 'transparent', border: 0, cursor: 'pointer' }}>Загрузить {attachment?.fileName || 'файл'}</button>;
  if (error) return <span role="alert">{error}</span>;
  if (!url) return <div style={{ color: "var(--penx-info-muted)", padding: 15 }}>Загрузка…</div>;
  if (attachment.attachmentType === "IMAGE") return <img alt={attachment.fileName || "Фото"} loading="lazy" src={url} style={{ width: "100%", height: 115, objectFit: "cover", borderRadius: 6 }} />;
  if (attachment.attachmentType === "VIDEO") return <video controls preload="none" src={url} style={{ width: "100%", maxHeight: 160, borderRadius: 6 }} />;
  if (attachment.attachmentType === "AUDIO") return <audio controls preload="none" src={url} style={{ width: "100%" }} />;
  return <a href={url} download={attachment.fileName || "file"} style={{ color: "var(--penx-info-link)" }}>{attachment.fileName || "Скачать файл"}</a>;
}

export default function ContactInfoPanel({ active = true, clearedThrough = 0, historyRevision, chatId, user, messages = [], muted = false, onClose, onOpenProfile, onMutedChange, materialsOnly = false }) {
  const [profile, setProfile] = useState(null);
  const [tab, setTab] = useState("Медиа");
  const accountId = JSON.parse(localStorage.getItem('user') || 'null')?.id;
  const category = { 'Медиа': 'media', 'Файлы': 'files', 'Ссылки': 'links', 'Голос': 'audio' }[tab];
  const materials = useInfiniteQuery({ queryKey: ['account', String(accountId), 'materials', chatId, category, clearedThrough, historyRevision ?? null],
    initialPageParam: null, enabled: active,
    queryFn: ({ pageParam, signal }) => getMessagePage(chatId, { before: pageParam, category }, { signal }),
    getNextPageParam: last => last.hasMore ? last.nextBefore : undefined,
  });
  const denied = [403, 404].includes(materials.error?.status);
  useEffect(() => {
    if (denied) void denyCachedChat(accountId, chatId);
  }, [denied, accountId, chatId]);
  const allMessages = useMemo(() => {
    if (denied) return [];
    const items = new Map(messages.map(message => [message.id, message]));
    for (const page of materials.data?.pages || []) {
      if (historyRevision != null && page.historyRevision !== historyRevision) continue;
      for (const message of page.items) if (!items.has(message.id)) items.set(message.id, message);
    }
    const cleared = Math.max(clearedThrough, ...(materials.data?.pages || []).map(page => page.clearedThroughMessageId || 0));
    return [...items.values()].filter(item => item.id > cleared).sort((a, b) => a.id - b.id);
  }, [messages, materials.data, clearedThrough, historyRevision, denied]);
  const [mutedState, setMutedState] = useState(muted);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (materialsOnly || !user?.id) return undefined;
    const controller = new AbortController();
    authFetch(`/api/users/${encodeURIComponent(user.id)}/public-profile?compact=true`, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error("Не удалось загрузить профиль"); return response.json(); })
      .then(setProfile).catch(() => {});
    return () => controller.abort();
  }, [user?.id, materialsOnly]);
  const details = profile || user || {};
  const entries = useMemo(() => {
    const result = [];
    const urls = /https?:\/\/[^\s<>"']+/g;
    for (const message of allMessages) {
      for (const a of message.attachments || []) {
        const type = a.attachmentType;
        if (tab === "Медиа" && (type === "IMAGE" || type === "VIDEO")) result.push({ type: "file", attachment: a, id: `a${a.id}` });
        if (tab === "Файлы" && type === "FILE") result.push({ type: "file", attachment: a, id: `a${a.id}` });
        if (tab === "Голос" && type === "AUDIO") result.push({ type: "file", attachment: a, id: `a${a.id}` });
      }
      if (tab === "Ссылки") for (const [i, link] of [...(message.text || "").matchAll(urls)].entries()) result.push({ type: "link", href: link[0], id: `m${message.id}-${i}` });
    }
    return result.reverse();
  }, [allMessages, tab]);
  async function toggleMute() {
    if (!chatId || busy) return;
    setBusy(true); setError("");
    try { await setChatNotificationsMuted(chatId, !mutedState); setMutedState(v => !v); onMutedChange?.(!mutedState); }
    catch (e) { setError(e.message || "Не удалось изменить уведомления"); }
    finally { setBusy(false); }
  }
  return <aside style={materialsOnly ? { ...panel, width: "100%", minWidth: 0, height: "auto", overflowY: "visible", border: 0 } : panel}>
    {!materialsOnly && <header style={{ display: "flex", alignItems: "center", gap: 16, padding: 18, borderBottom: "1px solid var(--penx-action-border)" }}>
      <button type="button" onClick={onClose} aria-label="Закрыть информацию" style={{ border: 0, background: "transparent", color: "inherit", fontSize: 25, cursor: "pointer" }}>×</button>
      <strong>Информация</strong>
    </header>}
    {!materialsOnly && <div style={{ textAlign: "center", padding: 22 }}>
      {details.avatarUrl ? <ProtectedImage src={details.avatarUrl} alt="" style={{ width: 90, height: 90, borderRadius: "50%", objectFit: "cover" }} /> : <div style={{ width: 90, height: 90, borderRadius: "50%", background: "linear-gradient(#c35bff,#8611ed)", color: "white", margin: "auto", display: "grid", placeItems: "center", fontSize: 36, fontWeight: 700 }}>{(details.username || "?").charAt(0).toUpperCase()}</div>}
      {onOpenProfile
        ? <button type="button" onClick={onOpenProfile} className="penx-contact-profile">{details.username || "Пользователь"}</button>
        : <div style={{ fontSize: 21, fontWeight: 700, marginTop: 12 }}>{details.username || "Пользователь"}</div>}
      {details.publicId && <div style={{ color: "var(--penx-info-muted)", padding: 6 }}>
        <PrivateChatIdentity currentUserId={accountId} targetUserId={user?.id} onOpen={onClose}>@{details.publicId}</PrivateChatIdentity>
      </div>}
    </div>}
    {!materialsOnly && <div style={{ padding: "0 16px 16px", display: "grid", gap: 12 }}>
      <div><small style={{ color: "var(--penx-info-muted)" }}>О себе</small><div>{details.bio || details.about || "Не указано"}</div></div>
      <div><small style={{ color: "var(--penx-info-muted)" }}>Дата рождения</small><div>{details.birthDate || "Не указана"}</div></div>
      <button type="button" onClick={toggleMute} disabled={busy} style={{ textAlign: "left", background: "var(--penx-info-item)", border: "1px solid var(--penx-action-border)", borderRadius: 10, padding: 13, color: "inherit", cursor: "pointer" }}>{mutedState ? "🔕 Включить уведомления" : "🔔 Выключить уведомления"}</button>
      {error && <span style={{ color: "var(--penx-action-danger)" }}>{error}</span>}
    </div>}
    <div style={{ display: "flex", padding: "8px 12px", gap: 6, overflowX: "auto", borderTop: "1px solid var(--penx-action-border)" }}>
      {categories.map(name => <button type="button" key={name} onClick={() => setTab(name)} aria-pressed={tab === name} style={{ padding: "10px 12px", borderRadius: 10, whiteSpace: "nowrap", border: `1px solid ${tab === name ? "var(--penx-action-accent)" : "var(--penx-action-border)"}`, cursor: "pointer", background: tab === name ? "var(--penx-info-selected)" : "var(--penx-info-item)", color: "inherit" }}>{name}</button>)}
    </div>
    <div style={{ padding: 12, display: tab === "Медиа" ? "grid" : "flex", gridTemplateColumns: "repeat(3,minmax(0,1fr))", flexDirection: "column", gap: 8 }}>
      {!entries.length && <div style={{ color: "var(--penx-info-muted)", padding: 14 }}>{materials.isPending ? 'Загрузка…' : 'Пока ничего нет'}</div>}
      {materials.error && <button onClick={() => materials.refetch()}>Повторить загрузку материалов</button>}
      {materials.hasNextPage && <button disabled={materials.isFetchingNextPage} onClick={() => materials.fetchNextPage()}>Загрузить ещё</button>}
      {entries.map(item => <div key={item.id} style={{ overflow: "hidden", background: "var(--penx-info-item)", borderRadius: 8, padding: tab === "Медиа" ? 2 : 12 }}>
        {item.type === "link" ? <a href={item.href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--penx-info-link)", overflowWrap: "anywhere" }}>{item.href}</a> : <DeferredMedia releaseOffscreen={item.attachment.attachmentType === "IMAGE"}><FilePreview attachment={item.attachment} active={active} chatId={chatId} /></DeferredMedia>}
      </div>)}
    </div>
  </aside>;
}




