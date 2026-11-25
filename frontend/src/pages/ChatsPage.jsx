import { usePresence } from "../api/presence";
import ProtectedImage from "../components/ProtectedImage";
import Stories from "../components/Stories";
import GroupCreateDialog from '../components/GroupCreateDialog';
import ChannelCreateDialog from '../components/ChannelCreateDialog';
import { formatMessageTime } from "../api/messageTime";
import { useSavedTheme } from '../api/theme';
import { cacheChats, purgeDeletedChat } from "../api/sessionCache";
import { useChats, useProfile } from "../api/queries";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { request, getUserChats, openPrivateChat, searchUsersByPublicId, setChatPinned, deleteChat, setChatNotificationsMuted } from "../api/api";
import BottomNav from "../components/ui/BottomNav";
import "../components/PenxRedesign.css";

const attachmentLabels = { AUDIO: 'Голосовое сообщение', IMAGE: 'Фотография', VIDEO: 'Видео', FILE: 'Файл' };

function getSavedThemeSettings() {
  try {
    return (
      JSON.parse(localStorage.getItem("appTheme")) || {
        mode: "black",
        customColor: "#e8b8ff",
      }
    );
  } catch {
    return { mode: "black", customColor: "#e8b8ff" };
  }
}

function buildPalette(mode, customColor = "#e8b8ff") {
  if (mode === "white") {
    return {
      pageBg: "#f3f4f6",
      headerBg: "#ffffff",
      panelBg: "#ffffff",
      cardBg: "#e5e7eb",
      inputBg: "#f8fafc",
      text: "#111827",
      muted: "#6b7280",
      accent: "#a100ff",
      border: "#d1d5db",
      navBg: "#ffffff",
    };
  }

  if (mode === "gray") {
    return {
      pageBg: "#586477",
      headerBg: "#526072",
      panelBg: "#526072",
      cardBg: "#465466",
      inputBg: "#3f4a5d",
      text: "#ffffff",
      muted: "#d1d5db",
      accent: "#b14cff",
      border: "#718096",
      navBg: "#465466",
    };
  }

  if (mode === "custom") {
    return {
      pageBg: customColor,
      headerBg: "rgba(255,255,255,0.10)",
      panelBg: "rgba(255,255,255,0.10)",
      cardBg: "rgba(0,0,0,0.12)",
      inputBg: "rgba(0,0,0,0.18)",
      text: "#ffffff",
      muted: "rgba(255,255,255,0.78)",
      accent: "#a100ff",
      border: "rgba(255,255,255,0.18)",
      navBg: "rgba(0,0,0,0.18)",
    };
  }

  return {
    pageBg: "#071631",
    headerBg: "#081a38",
    panelBg: "#081a38",
    cardBg: "#091b39",
    inputBg: "#06142b",
    text: "#ffffff",
    muted: "#9ca3af",
    accent: "#a100ff",
    border: "#13294d",
    navBg: "#061126",
  };
}

function menuButton(palette) {
  return { display: "block", width: "100%", padding: "14px", marginBottom: 5, fontSize: 16, textAlign: "left", border: "none", background: "transparent", color: palette.text, cursor: "pointer", borderRadius: 10 };
}

const EMPTY_CHATS = [];
function ChatsPage({ isActive = true }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const themeSettings = useSavedTheme(getSavedThemeSettings);
  const palette = useMemo(
    () => buildPalette(themeSettings.mode, themeSettings.customColor),
    [themeSettings]
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [searchActive, setSearchActive] = useState(false);
  const [remoteMatches, setRemoteMatches] = useState([]);
  const [channelMatches, setChannelMatches] = useState([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [recentUsers, setRecentUsers] = useState([]);
  const searchInputRef = useRef(null);
  const holdTimerRef = useRef(null);
  const suppressClickRef = useRef(false);
  const [menuChat, setMenuChat] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [error, setError] = useState("");
  const [createMenu, setCreateMenu] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [creatingChannel, setCreatingChannel] = useState(false);

  const user = JSON.parse(localStorage.getItem("user") || "null");
  const chatQuery = useChats(user?.id, isActive);
  const chats = chatQuery.data || EMPTY_CHATS;
  const chatsLoaded = Boolean(chatQuery.data);
  const setChats = next => cacheChats(user.id, next);
  const { data: myProfile } = useProfile(user?.id, isActive);

  useEffect(() => () => clearTimeout(holdTimerRef.current), []);

  useEffect(() => {
    document.body.style.margin = "0";
    document.body.style.background = palette.pageBg;
    document.body.style.color = palette.text;
    document.body.style.fontFamily =
      "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  }, [palette]);

  const onlineUsers = usePresence(user?.id, chats.map(chat => chat.otherUser?.id), isActive);

  const normalizedQuery = searchQuery.trim().replace(/^@/, "").toLocaleLowerCase();
  const existingMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    return chats.filter(({ otherUser, groupName }) =>
      (groupName || "").toLocaleLowerCase().startsWith(normalizedQuery) ||
      (otherUser?.username || "").toLocaleLowerCase().startsWith(normalizedQuery) ||
      (otherUser?.publicId || "").toLocaleLowerCase().startsWith(normalizedQuery)
    );
  }, [chats, normalizedQuery]);

  useEffect(() => {
    if (!isActive || !searchActive || !normalizedQuery || !user?.id) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      request(`/api/channels/search?q=${encodeURIComponent(normalizedQuery)}&limit=30&offset=0`, { signal: controller.signal }).then(matches => { if (active) setChannelMatches(Array.isArray(matches) ? matches : []); }).catch(err => { if (active && err.name !== 'AbortError') setChannelMatches([]); });
      try {
        const matches = await searchUsersByPublicId(normalizedQuery, user.id, { signal: controller.signal });
        if (active) { setRemoteMatches(Array.isArray(matches) ? matches : []); setSearchBusy(false); }
      } catch (err) {
        if (active) { setRemoteMatches([]); setSearchBusy(false); setError(err.message || "Поиск недоступен"); }
      }
    }, 280);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [searchActive, normalizedQuery, user?.id, isActive]);

  function activateSearch() {
    try {
      const items = JSON.parse(localStorage.getItem(`penx_search_recent_${user.id}`) || "[]");
      setRecentUsers(Array.isArray(items) ? items : []);
    } catch { setRecentUsers([]); }
    setSearchActive(true);
    setTimeout(() => searchInputRef.current?.focus(), 0);
  }

  function saveRecent(person) {
    const entry = { id: person.id, publicId: person.publicId, username: person.username, avatarUrl: person.avatarUrl };
    const next = [entry, ...recentUsers.filter(item => String(item.id) !== String(entry.id))].slice(0, 15);
    setRecentUsers(next);
    localStorage.setItem(`penx_search_recent_${user.id}`, JSON.stringify(next));
  }

  function removeRecent(id) {
    const next = recentUsers.filter(item => String(item.id) !== String(id));
    setRecentUsers(next);
    localStorage.setItem(`penx_search_recent_${user.id}`, JSON.stringify(next));
  }

  async function openResult(person, existingChatId = null) {
    setError("");
    try {
      saveRecent(person);
      if (existingChatId) {
        navigate(`/chats/${existingChatId}`);
        return;
      }
      const chat = await openPrivateChat({ currentUserId: user.id, targetUserPublicId: person.publicId });
      const newChatId = chat.chatId ?? chat.id;
      if (!newChatId) throw new Error("Сервер не вернул ID чата");
      // Сразу сохраняем найденного собеседника для шапки нового пустого чата.
      // Не ожидаем getUserChats: сервер намеренно скрывает пустые переписки.
      try {
        sessionStorage.setItem(`penx-chat-info-${user.id}-${newChatId}`, JSON.stringify({
          chatId: newChatId,
          otherUser: person,
        }));
      } catch { /* sessionStorage может быть недоступен */ }
      navigate(`/chats/${newChatId}`);
    } catch (err) { setError(err.message || "Не удалось открыть чат"); }
  }

  function renderSearchUserRow(person, chatId = null, recent = false) {
    return (
      <div key={`${recent ? "recent" : "result"}-${person.id}`} style={{ display: "flex", alignItems: "center", gap: 8, borderBottom: `1px solid ${palette.border}` }}>
        <button type="button" onClick={() => openResult(person, chatId)} style={{ flex: 1, display: "flex", alignItems: "center", gap: 12, minWidth: 0, border: 0, background: "transparent", color: palette.text, padding: "12px 8px", cursor: "pointer", textAlign: "left" }}>
          {person.avatarUrl ? <ProtectedImage src={person.avatarUrl} alt="" style={{ width: 46, height: 46, borderRadius: "50%", objectFit: "cover" }} /> :
            <span style={{ width: 46, height: 46, borderRadius: "50%", background: "#9526dc", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 19 }}>{(person.username || "U")[0].toUpperCase()}</span>}
          <span style={{ minWidth: 0, display: "grid", gap: 4 }}>
            <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{person.username || "Пользователь"}</strong>
            <span style={{ color: palette.muted, fontSize: 13 }}>@{person.publicId}</span>
          </span>
        </button>
        {recent && <button type="button" aria-label="Удалить из истории" onClick={() => removeRecent(person.id)} style={{ border: 0, background: "transparent", color: palette.muted, fontSize: 22, cursor: "pointer", padding: 12 }}>×</button>}
      </div>
    );
  }

  const existingIds = new Set(chats.map(chat => String(chat.otherUser?.id)));
  const newMatches = remoteMatches.filter(person => !existingIds.has(String(person.id)) && String(person.id) !== String(user?.id));

  async function togglePinned(chat, event) {
    event.preventDefault();
    event.stopPropagation();
    const oldChats = chats;
    const next = chats.map(c => String(c.chatId) === String(chat.chatId) ? { ...c, pinned: !chat.pinned } : c);
    if (!chat.pinned && chats.filter(c => c.pinned).length >= 10) {
      setError("Можно закрепить максимум 10 переписок");
      return;
    }
    setChats(next);
    cacheChats(user.id, next);
    try {
      await setChatPinned(chat.chatId, !chat.pinned);
      const refreshed = await getUserChats(user.id);
      cacheChats(user.id, refreshed);
      setChats(refreshed);
      setError("");
    } catch (err) {
      setChats(oldChats);
      cacheChats(user.id, oldChats);
      setError(err.message || "Не удалось изменить закрепление");
    }
  }

  async function toggleMuted(chat) {
    const nextMuted = !chat.notificationsMuted;
    const prior = chats;
    const next = chats.map(c => String(c.chatId) === String(chat.chatId)
      ? { ...c, notificationsMuted: nextMuted } : c);
    setChats(next);
    cacheChats(user.id, next);
    setMenuChat(null);
    try {
      await setChatNotificationsMuted(chat.chatId, nextMuted);
      setError("");
    } catch (err) {
      setChats(prior);
      cacheChats(user.id, prior);
      setError(err.message || "Не удалось изменить уведомления");
    }
  }

  function openChatMenu(chat) {
    suppressClickRef.current = true;
    setMenuChat(chat);
    window.setTimeout(() => { suppressClickRef.current = false; }, 750);
  }

  function startHold(chat) {
    clearTimeout(holdTimerRef.current);
    suppressClickRef.current = false;
    holdTimerRef.current = setTimeout(() => openChatMenu(chat), 500);
  }

  function endHold() { clearTimeout(holdTimerRef.current); }

  async function removeChat(forEveryone) {
    if (!deleteTarget || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await deleteChat(deleteTarget.chatId, forEveryone);
      await purgeDeletedChat(user.id, deleteTarget.chatId);
      const updated = chats.filter(c => String(c.chatId) !== String(deleteTarget.chatId));
      setChats(updated);
      cacheChats(user.id, updated);
      setDeleteTarget(null);
      setMenuChat(null);
      setError("");
      const fresh = await getUserChats(user.id);
      cacheChats(user.id, fresh);
      setChats(fresh);
    } catch (err) { setError(err.message || "Не удалось удалить чат"); }
    finally { deletingRef.current = false; setDeleting(false); }
  }

  const sortedChats = [...chats].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    // Preserve fixed order among pins, supplied by the server.
    if (a.pinned && b.pinned) return 0;
    return Number(b.lastMessageId || 0) - Number(a.lastMessageId || 0);
  });

  const username = myProfile?.username || user?.username || "Пользователь";
  const avatarUrl = myProfile?.avatarUrl || user?.avatarUrl || "";
  const avatarLetter = username?.charAt(0)?.toUpperCase() || "P";

  return (
    <div
      style={{
        height: "100dvh",
        background: palette.pageBg,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "100%",
          height: "100dvh",
          background: palette.pageBg,
          color: palette.text,
          borderRadius: 0,
          overflow: "hidden",
          boxSizing: "border-box",
          border: `1px solid ${palette.border}`,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div className="penx-chat-list-header"
          style={{
            padding: "18px 16px 14px",
            borderBottom: `1px solid ${palette.border}`,
            background: palette.headerBg,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              onClick={() => navigate("/settings", { replace: true })}
              style={{
                width: 34,
                height: 34,
                borderRadius: "50%",
                border: "none",
                background: "transparent",
                padding: 0,
                cursor: "pointer",
                flexShrink: 0,
                overflow: "hidden",
              }}
            >
              {avatarUrl ? (
                <ProtectedImage
                  src={avatarUrl}
                  alt="avatar"
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    display: "block",
                  }}
                />
              ) : (
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    background: "linear-gradient(180deg, #c35bff 0%, #8c14ff 100%)",
                    color: "#fff",
                    fontWeight: 700,
                    fontSize: 18,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {avatarLetter}
                </div>
              )}
            </button>

            <div style={{ fontSize: 18, fontWeight: 700 }}>Чаты</div>

          </div>
          <Stories key={user?.id} user={user} profile={myProfile} palette={palette} active={isActive} onCreateGroup={() => setCreateMenu(true)} />
        </div>

        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: 10,
            paddingBottom: 94,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, background: palette.inputBg, border: `1px solid ${palette.border}`, borderRadius: 14, padding: "8px 12px", marginBottom: 16 }}>
            {searchActive ? (
              <button aria-label="Назад к чатам" type="button" onClick={() => { setSearchActive(false); setSearchQuery(""); setRemoteMatches([]); setError(""); }} style={{ border: 0, background: "transparent", color: palette.text, cursor: "pointer", fontSize: 24 }}>←</button>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={palette.muted} strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
            )}
            <input ref={searchInputRef} value={searchQuery} onFocus={activateSearch} onChange={event => { setSearchQuery(event.target.value); setSearchBusy(Boolean(event.target.value.trim())); setRemoteMatches([]); setChannelMatches([]); setError(""); }} placeholder="Поиск по имени или @publicId" style={{ flex: 1, minWidth: 0, padding: "10px 2px", border: 0, outline: 0, background: "transparent", color: palette.text, fontSize: 16 }} />
            {searchQuery && <button type="button" aria-label="Очистить поиск" onClick={() => { setSearchQuery(""); setSearchBusy(false); setRemoteMatches([]); searchInputRef.current?.focus(); }} style={{ border: 0, background: "transparent", color: palette.muted, fontSize: 22, cursor: "pointer" }}>×</button>}
          </div>

          {searchActive && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {!normalizedQuery ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: palette.muted, fontSize: 13, fontWeight: 700, padding: "0 6px" }}>
                    НЕДАВНИЕ
                    {recentUsers.length > 0 && <button type="button" onClick={() => { setRecentUsers([]); localStorage.removeItem(`penx_search_recent_${user.id}`); }} style={{ border: 0, background: "transparent", color: palette.accent, cursor: "pointer" }}>Очистить</button>}
                  </div>
                  {recentUsers.length ? recentUsers.map(person => renderSearchUserRow(person, chats.find(chat => String(chat.otherUser?.id) === String(person.id))?.chatId, true)) : <p style={{ color: palette.muted, margin: 8 }}>История поиска пуста</p>}
                </>
              ) : (
                <>
                  {existingMatches.length > 0 && <>
                    <div style={{ fontSize: 13, color: palette.muted, fontWeight: 700, padding: "0 6px" }}>ЧАТЫ И КОНТАКТЫ</div>
                    {existingMatches.map(chat => ['GROUP','CHANNEL'].includes(chat.type) ? <button key={`group-${chat.chatId}`} type="button" onClick={() => navigate(`/chats/${chat.chatId}`)} style={menuButton(palette)}>{chat.groupName || (chat.type === 'CHANNEL' ? 'Канал' : 'Беседа')}</button> : renderSearchUserRow(chat.otherUser, chat.chatId))}
                  </>}
                  {channelMatches.length > 0 && <><div style={{ fontSize:13,color:palette.muted,fontWeight:700,padding:'0 6px' }}>КАНАЛЫ</div>{channelMatches.map(channel=><div key={channel.id} style={{display:'flex',alignItems:'center'}}><span style={{flex:1,padding:14}}>{channel.name} {channel.slug && `@${channel.slug}`}</span><button type="button" style={menuButton(palette)} onClick={async()=>{try{if(!channel.subscribed)await request(`/api/channels/${channel.id}/subscribe`,{method:'POST'});await chatQuery.refetch();navigate(`/chats/${channel.id}`);}catch(e){setError(e.message||'Не удалось подписаться');}}}>{channel.subscribed?'Открыть':'Подписаться'}</button></div>)}</>}
                  {newMatches.length > 0 && <>
                    <div style={{ fontSize: 13, color: palette.muted, fontWeight: 700, padding: "0 6px" }}>НОВЫЕ ПОЛЬЗОВАТЕЛИ · PUBLIC ID</div>
                    {newMatches.map(person => renderSearchUserRow(person))}
                  </>}
                  {existingMatches.length === 0 && newMatches.length === 0 && channelMatches.length === 0 && <p style={{ color: palette.muted, padding: 8 }}>{searchBusy ? "Ищем пользователей…" : "Ничего не найдено"}</p>}
                </>
              )}
            </div>
          )}

          {(error || chatQuery.error) && (
            <div
              style={{
                color: "#ff5b5b",
                marginBottom: 12,
                fontSize: 14,
              }}
            >
              {error || chatQuery.error?.message}
            </div>
          )}

          {!searchActive && (chats.length === 0 && !error ? (
            <div
              style={{
                minHeight: "58vh",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "center",
                color: palette.muted,
                textAlign: "center",
                gap: 8,
              }}
            >
              <div style={{ fontSize: 24, opacity: 0.95 }}>{chatsLoaded ? "У вас пока нет чатов" : "Загрузка чатов…"}</div>
              <div style={{ fontSize: 18, opacity: 0.7 }}>{chatsLoaded ? "Начните общение!" : "Проверяем переписки"}</div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {sortedChats.map((chat) => {
                const otherUser = ['GROUP','CHANNEL'].includes(chat.type) ? { username: chat.groupName, avatarUrl: chat.groupAvatarUrl } : (chat.otherUser || {});
                const otherLetter = otherUser?.username?.charAt(0)?.toUpperCase() || "U";

                return (
                  <div
                    key={chat.chatId}
                    className="penx-chat-list-row"
                    aria-current={pathname === `/chats/${chat.chatId}` ? 'page' : undefined}
                    onClick={() => {
                      if (suppressClickRef.current) { suppressClickRef.current = false; return; }
                      navigate(`/chats/${chat.chatId}`);
                    }}
                    onContextMenu={(event) => { event.preventDefault(); openChatMenu(chat); }}
                    onTouchStart={() => startHold(chat)}
                    onTouchEnd={endHold}
                    onTouchCancel={endHold}
                    onTouchMove={endHold}
                    onKeyDown={(event) => { if (event.target === event.currentTarget && event.key === "Enter") navigate(`/chats/${chat.chatId}`); }}
                    role="link"
                    tabIndex={0}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "14px 14px",
                      borderRadius: 16,
                      border: `1px solid ${palette.border}`,
                      background: palette.cardBg,
                      color: palette.text,
                      cursor: "pointer",
                      textAlign: "left",
                      '--penx-list-card': palette.cardBg,
                      '--penx-list-accent': palette.accent,
                    }}
                  >
                    {otherUser?.avatarUrl ? (
                      <ProtectedImage
                        src={otherUser.avatarUrl}
                        alt="avatar"
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: "50%",
                          objectFit: "cover",
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: "50%",
                          background: "linear-gradient(180deg, #c35bff 0%, #8c14ff 100%)",
                          color: "#fff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: 700,
                          fontSize: 22,
                          flexShrink: 0,
                        }}
                      >
                        {otherLetter}
                      </div>
                    )}

                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 18,
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {otherUser.username || "Пользователь"}
                        {chat.notificationsMuted && <span title="Уведомления отключены" style={{ marginLeft: 8, opacity: .75 }}>🔕</span>}
                        {chat.pinned && <span style={{ marginLeft: 8, fontSize: 14, color: palette.muted }} title="Закреплено">📌</span>}
                        {!['GROUP','CHANNEL'].includes(chat.type) && onlineUsers[otherUser.id] && (
                          <span title="В сети" style={{ marginLeft: 8, color: "#22c55e", fontSize: 13 }}>● В сети</span>
                        )}
                      </div>

                      <div
                        style={{
                          marginTop: 4,
                          fontSize: 15,
                          color: palette.muted,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {chat.lastMessageId ? (
                          <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {String(chat.lastMessageSenderId) === String(user.id) ? "Вы: " : ""}
                            {chat.lastMessageType === "ATTACHMENT" ? (attachmentLabels[chat.lastAttachmentType] || "Вложение") : (chat.lastMessageText || "Сообщение")}
                          </span>
                        ) : (otherUser.publicId ? `@${otherUser.publicId}` : "")}
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8, marginLeft: "auto", flexShrink: 0 }}>
                      <span style={{ fontSize: 12, color: palette.muted, whiteSpace: "nowrap" }}>
                        {String(chat.lastMessageSenderId) === String(user.id) && chat.lastMessageId ? (
                          <span style={{ color: chat.lastMessageRead ? "#57c7ff" : palette.muted, marginRight: 5 }}>
                            {chat.lastMessageRead ? "✓✓" : "✓"}
                          </span>
                        ) : null}
                        {formatMessageTime(chat.lastMessageAt)}
                      </span>
                      {Number(chat.unreadCount || 0) > 0 && (
                        <span
                          title={`${chat.unreadCount} непрочитанных сообщений`}
                          aria-label={`${chat.unreadCount} непрочитанных сообщений`}
                          style={{
                            background: chat.notificationsMuted ? "#586273" : "#a020f0",
                            color: "#fff",
                            borderRadius: 999,
                            minWidth: 23,
                            minHeight: 23,
                            padding: "2px 7px",
                            display: "inline-flex",
                            justifyContent: "center",
                            alignItems: "center",
                            fontSize: 12,
                            fontWeight: 700,
                            lineHeight: 1,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {Number(chat.unreadCount) > 999 ? "999+" : chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {menuChat && (
          <div onClick={() => setMenuChat(null)} style={{ position: "fixed", inset: 0, zIndex: 500, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
            <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Действия с чатом" style={{ width: "100%", maxWidth: 330, background: palette.cardBg, color: palette.text, borderRadius: 20, border: `1px solid ${palette.border}`, padding: 12, boxShadow: "0 12px 35px rgba(0,0,0,.35)" }}>
              <div style={{ padding: "12px 12px 16px", fontWeight: 700 }}>{menuChat.groupName || menuChat.otherUser?.username || "Переписка"}</div>
              <button type="button" style={menuButton(palette)} onClick={async (e) => { await togglePinned(menuChat,e); setMenuChat(null); }}>
                {menuChat.pinned ? "📌 Открепить" : "📌 Закрепить"}
              </button>
              <button type="button" style={menuButton(palette)} onClick={() => toggleMuted(menuChat)}>
                {menuChat.notificationsMuted ? "🔔 Включить уведомления" : "🔕 Выключить уведомления"}
              </button>
              {!['GROUP','CHANNEL'].includes(menuChat.type) && <button type="button" style={{ ...menuButton(palette), color: "#ff6767" }} onClick={() => { setDeleteTarget(menuChat); setMenuChat(null); }}>🗑 Удалить</button>}
              <button type="button" style={menuButton(palette)} onClick={() => setMenuChat(null)}>Отмена</button>
            </div>
          </div>
        )}
        {deleteTarget && (
          <div onClick={() => !deleting && setDeleteTarget(null)} style={{ position: "fixed", inset: 0, zIndex: 510, background: "rgba(0,0,0,.65)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
            <div onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Удалить чат" style={{ width: "100%", maxWidth: 370, background: palette.cardBg, border: `1px solid ${palette.border}`, borderRadius: 20, padding: 18, color: palette.text }}>
              <strong style={{ display: "block", marginBottom: 8, fontSize: 18 }}>Удалить чат с {deleteTarget.otherUser?.username || "собеседником"}?</strong>
              <p style={{ color: palette.muted, lineHeight: 1.45 }}>Выбери, у кого удалить переписку. Удаление у обоих нельзя отменить.</p>
              <button type="button" disabled={deleting} style={{ ...menuButton(palette), color: "#ff6767" }} onClick={() => removeChat(false)}>Удалить только у себя</button>
              <button type="button" disabled={deleting} style={{ ...menuButton(palette), color: "#ff6767" }} onClick={() => removeChat(true)}>Удалить у меня и {deleteTarget.otherUser?.username || "собеседника"}</button>
              <button type="button" disabled={deleting} style={menuButton(palette)} onClick={() => setDeleteTarget(null)}>Отмена</button>
            </div>
          </div>
        )}
        {createMenu && <div onClick={() => setCreateMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', padding: 18 }}><div role="dialog" aria-modal="true" aria-label="Создание" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 330, background: palette.cardBg, color: palette.text, border: `1px solid ${palette.border}`, borderRadius: 20, padding: 12 }}><button type="button" style={menuButton(palette)} onClick={() => { setCreateMenu(false); setCreatingGroup(true); }}>Создать беседу</button><button type="button" style={menuButton(palette)} onClick={() => { setCreateMenu(false); setCreatingChannel(true); }}>Создать канал</button><button type="button" style={menuButton(palette)} onClick={() => setCreateMenu(false)}>Отмена</button></div></div>}
        {creatingGroup && <GroupCreateDialog palette={palette} onClose={() => setCreatingGroup(false)} onCreated={async group => { setCreatingGroup(false); await chatQuery.refetch(); const id = group.chatId ?? group.id; if (id) navigate(`/chats/${id}`); }} />}
        {creatingChannel && <ChannelCreateDialog palette={palette} onClose={() => setCreatingChannel(false)} onCreated={async channel => { setCreatingChannel(false); await chatQuery.refetch(); const id = channel.chatId ?? channel.id; if (id) navigate(`/chats/${id}`); }} />}
        <BottomNav palette={palette} />
      </div>
    </div>
  );
}

export default ChatsPage;
