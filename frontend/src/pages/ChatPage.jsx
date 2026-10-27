import { formatMessageTime } from "../api/messageTime";
import ContactInfoPanel from "../components/ContactInfoPanel";
import { useSavedTheme } from '../api/theme';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getChatMessages, getChatInfo, sendMessage, uploadAttachment, downloadProtectedFile, markChatRead } from "../api/api";
import { getCachedChats, getCachedMessages, cacheMessages } from "../api/sessionCache";

function getSavedThemeSettings() {
  try {
    return (
      JSON.parse(localStorage.getItem("appTheme")) || {
        mode: "black",
        customColor: "#e8b8ff",
      }
    );
  } catch {
    return {
      mode: "black",
      customColor: "#e8b8ff",
    };
  }
}

function getSavedChatTheme() {
  try {
    return JSON.parse(localStorage.getItem("chatTheme")) || null;
  } catch {
    return null;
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
      myMessageBg: "#c084fc",
      myMessageText: "#ffffff",
      otherMessageBg: "#ffffff",
      otherMessageText: "#111827",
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
      myMessageBg: "#c084fc",
      myMessageText: "#ffffff",
      otherMessageBg: "#3f4a5d",
      otherMessageText: "#ffffff",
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
      muted: "rgba(255,255,255,0.80)",
      accent: "#a100ff",
      border: "rgba(255,255,255,0.22)",
      myMessageBg: "#c084fc",
      myMessageText: "#ffffff",
      otherMessageBg: "rgba(0,0,0,0.22)",
      otherMessageText: "#ffffff",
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
    myMessageBg: "#c084fc",
    myMessageText: "#ffffff",
    otherMessageBg: "#ffffff",
    otherMessageText: "#111827",
  };
}

function buildChatBackgroundStyle(chatTheme) {
  if (!chatTheme?.value) {
    return {
      background: "linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(0,0,0,0.08) 100%)",
    };
  }

  if (chatTheme.type === "image") {
    return {
      backgroundImage: chatTheme.value,
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
    };
  }

  return {
    backgroundImage: chatTheme.value,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  };
}

function formatTime(dateString) { return formatMessageTime(dateString); }

function MicIcon({ color = "#ffffff", size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M12 15.5C9.79086 15.5 8 13.7091 8 11.5V7.5C8 5.29086 9.79086 3.5 12 3.5C14.2091 3.5 16 5.29086 16 7.5V11.5C16 13.7091 14.2091 15.5 12 15.5Z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 11.5C5.5 15.0899 8.41015 18 12 18C15.5899 18 18.5 15.0899 18.5 11.5"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M12 18V21"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function StopIcon({ color = "#ffffff", size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect x="6" y="6" width="12" height="12" rx="2" fill={color} />
    </svg>
  );
}

function ChatPage({ embedded = false, embeddedChatId = null, isActive = true }) {
  const { chatId: routeChatId } = useParams();
  const chatId = embeddedChatId ?? routeChatId;
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);

  const [user] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  });
  const userId = user?.id;

  const themeSettings = useSavedTheme(getSavedThemeSettings);
  const chatTheme = useSavedTheme(getSavedChatTheme, 'chatTheme');

  const palette = useMemo(
    () => buildPalette(themeSettings.mode, themeSettings.customColor),
    [themeSettings]
  );

  const chatBackgroundStyle = useMemo(
    () => buildChatBackgroundStyle(chatTheme),
    [chatTheme]
  );

  const [messages, setMessages] = useState(() => getCachedMessages(userId, chatId) || []);
  const [loadingMessages, setLoadingMessages] = useState(() => !getCachedMessages(userId, chatId));
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [chatInfo, setChatInfo] = useState(() => {
    const listItem = getCachedChats(userId)?.find(item => String(item.chatId) === String(chatId));
    if (listItem) return listItem;
    try {
      return JSON.parse(sessionStorage.getItem(`penx-chat-info-${userId}-${chatId}`) || "null");
    } catch { return null; }
  });
  const [otherOnline, setOtherOnline] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1100px)").matches);
  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1100px)");
    const update = () => setDesktop(mql.matches);
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  const [uploading, setUploading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);

  const pollRef = useRef(null);
  const pollAbortRef = useRef(null);
  const messagesBusyRef = useRef(false);
  const sendingRef = useRef(false);
  const mountedRef = useRef(false);
  const lastMessagesRef = useRef(null);
  const messagesBoxRef = useRef(null);
  const shouldForceScrollRef = useRef(false);
  const lastMarkedReadRef = useRef(0);
  const initialLoadDoneRef = useRef(false);
  const scrollPendingRef = useRef(true);

  useEffect(() => {
    document.body.style.margin = "0";
    document.body.style.background = palette.pageBg;
    document.body.style.color = palette.text;
    document.body.style.fontFamily =
      "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  }, [palette]);

  const isNearBottom = useCallback(() => {
    const box = messagesBoxRef.current;
    if (!box) return true;
    const distanceFromBottom = box.scrollHeight - box.scrollTop - box.clientHeight;
    return distanceFromBottom < 120;
  }, []);

  const scrollToBottom = useCallback((behavior = "smooth") => {
    const box = messagesBoxRef.current;
    if (!box) return;
    box.scrollTo({ top: box.scrollHeight, behavior });
  }, []);

  // Scroll only after the DOM contains rendered bubbles; initial cached history too.
  useLayoutEffect(() => {
    if (!scrollPendingRef.current || !messagesBoxRef.current || loadingMessages) return;
    const box = messagesBoxRef.current;
    box.scrollTop = box.scrollHeight;
    const frame = requestAnimationFrame(() => { if (messagesBoxRef.current === box) box.scrollTop = box.scrollHeight; });
    scrollPendingRef.current = false;
    return () => cancelAnimationFrame(frame);
  }, [messages, loadingMessages, chatId]);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const loadMessages = useCallback(async (silent = false, signal) => {
    if (messagesBusyRef.current) return;
    messagesBusyRef.current = true;
    const controller = signal ? null : new AbortController();
    const effectiveSignal = signal || controller.signal;
    const timeout = setTimeout(() => {
      if (controller) controller.abort();
      else pollAbortRef.current?.abort();
    }, 15000);
    try {
      const data = await getChatMessages(chatId, { signal: effectiveSignal });
      if (!mountedRef.current || effectiveSignal.aborted) return;
      if (!Array.isArray(data)) throw new Error("Некорректный список сообщений");

      const snapshot = JSON.stringify(data);
      if (snapshot !== lastMessagesRef.current) {
        const nearBottom = isNearBottom();
        lastMessagesRef.current = snapshot;
        setMessages(data);
        cacheMessages(userId, chatId, data);
        requestAnimationFrame(() => {
          if (!mountedRef.current) return;
          if (!initialLoadDoneRef.current) {
            initialLoadDoneRef.current = true;
            scrollToBottom("auto");
          } else if (shouldForceScrollRef.current) {
            shouldForceScrollRef.current = false;
            scrollToBottom("auto");
          } else if (nearBottom) {
            scrollToBottom("auto");
          }
        });
      }
      setLoadingMessages(false);
      if (!silent) setError("");
    } catch (err) {
      if (!effectiveSignal.aborted && mountedRef.current) {
        setLoadingMessages(false);
        setError(err.message || "Не удалось загрузить сообщения");
      }
    } finally {
      clearTimeout(timeout);
      messagesBusyRef.current = false;
    }
  }, [chatId, userId, isNearBottom, scrollToBottom]);

  useEffect(() => {
    if (!isActive) return;
    if (!userId) {
      navigate("/login");
      return;
    }

    let active = true;
    mountedRef.current = true;
    initialLoadDoneRef.current = false;
    scrollPendingRef.current = true;
    lastMessagesRef.current = null;
    lastMarkedReadRef.current = 0;

    // Сброс состояния после смены чата, без синхронного setState в эффекте.
    queueMicrotask(() => {
      if (!active) return;
      const savedMessages = getCachedMessages(userId, chatId);
      setMessages(savedMessages || []);
      setLoadingMessages(!savedMessages);
      const listItem = getCachedChats(userId)?.find(item => String(item.chatId) === String(chatId));
      let remembered = null;
      try { remembered = JSON.parse(sessionStorage.getItem(`penx-chat-info-${userId}-${chatId}`) || "null"); }
      catch { /* Ignore invalid storage. */ }
      setChatInfo(listItem || remembered);
    });

    // Загружаем только один чат: пустые диалоги отсутствуют в общем списке.
    // Кеш позволяет сразу показать имя и аватар при повторном открытии.
    const infoController = new AbortController();
    getChatInfo(chatId, { signal: infoController.signal }).then(info => {
      if (active && info?.otherUser) {
        setChatInfo(info);
        try {
          sessionStorage.setItem(`penx-chat-info-${userId}-${chatId}`, JSON.stringify(info));
        } catch { /* Сохранение необязательно. */ }
      }
    }).catch(err => {
      if (active && !infoController.signal.aborted) {
        setError(err.message || "Не удалось загрузить информацию о собеседнике");
      }
    });

    async function poll() {
      if (!active) return;
      if (document.visibilityState === "visible") {
        const controller = new AbortController();
        pollAbortRef.current = controller;
        await loadMessages(true, controller.signal);
      }
      if (active) pollRef.current = setTimeout(poll, 5000);
    }

    poll();
    return () => {
      active = false;
      infoController.abort();
      mountedRef.current = false;
      clearTimeout(pollRef.current);
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      messagesBusyRef.current = false;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      }
      stopMediaTracks();
    };
  }, [chatId, userId, navigate, loadMessages, stopMediaTracks, isActive]);

  async function handleSend() {
    const messageText = text.trim();
    if (!messageText || sendingRef.current) return;
    sendingRef.current = true;
    setError("");
    try {
      const sent = await sendMessage({
        chatId: Number(chatId),
        senderId: user.id,
        text: messageText,
      });
      // Отображаем подтверждённое сервером сообщение, не ожидая занятого polling.
      if (sent?.id && String(sent.chatId) === String(chatId)) {
        setMessages(previous => previous.some(m => m.id === sent.id)
          ? previous : [...previous, sent]);
        lastMessagesRef.current = null;
        shouldForceScrollRef.current = true;
        requestAnimationFrame(() => scrollToBottom("auto"));
      }
      setText(previous => previous === messageText ? "" : previous);
      // Следующий обычный polling синхронизирует историю.
    } catch (err) {
      setError(err.message || "Не удалось отправить сообщение");
    } finally {
      sendingRef.current = false;
    }
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      setUploading(true);
      setError("");
      shouldForceScrollRef.current = true;

      await uploadAttachment(Number(chatId), user.id, file);
      await loadMessages(true);
    } catch (err) {
      setError(err.message || "Не удалось отправить файл");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleStartRecording() {
    try {
      setError("");

      if (!navigator.mediaDevices || !window.MediaRecorder) {
        throw new Error("Браузер не поддерживает запись голоса");
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      let mimeType = "";

      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
        mimeType = "audio/webm;codecs=opus";
      } else if (MediaRecorder.isTypeSupported("audio/webm")) {
        mimeType = "audio/webm";
      } else if (MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")) {
        mimeType = "audio/ogg;codecs=opus";
      } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
        mimeType = "audio/mp4";
      }

      const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        try {
          const actualMime = mediaRecorder.mimeType || mimeType || "audio/webm";
          const blob = new Blob(audioChunksRef.current, { type: actualMime });
          const extension = actualMime.includes("ogg") ? "ogg" : actualMime.includes("mp4") ? "m4a" : "webm";
          const file = new File([blob], `voice-message.${extension}`, {
            type: actualMime,
          });

          setUploading(true);
          shouldForceScrollRef.current = true;

          await uploadAttachment(Number(chatId), user.id, file);
          await loadMessages(true);
        } catch (err) {
          setError(err.message || "Не удалось отправить голосовое сообщение");
        } finally {
          setUploading(false);
          audioChunksRef.current = [];
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch (err) {
      setError(err.message || "Не удалось начать запись");
      stopMediaTracks();
    }
  }

  function handleStopRecording() {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } finally {
      stopMediaTracks();
      setIsRecording(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSend();
    }
  }

  // Mark read only when the conversation is actually visible on this device.
  useEffect(() => {
    if (!isActive || !chatId || !userId) return;
    const markVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Embedded chat must not mark read while its parent view is hidden.
      const container = messagesBoxRef.current;
      if (!container || !container.getClientRects().length) return;
      const lastIncoming = [...messages].reverse().find(m => String(m.sender?.id) !== String(userId));
      if (!lastIncoming || Number(lastIncoming.id) <= lastMarkedReadRef.current) return;
      lastMarkedReadRef.current = Number(lastIncoming.id);
      markChatRead(chatId, lastIncoming.id).catch(() => { lastMarkedReadRef.current = 0; });
    };
    markVisible();
    document.addEventListener("visibilitychange", markVisible);
    window.addEventListener("focus", markVisible);
    return () => {
      document.removeEventListener("visibilitychange", markVisible);
      window.removeEventListener("focus", markVisible);
    };
  }, [messages, chatId, userId, isActive]);

  const otherUserId = chatInfo?.otherUser?.id;
  useEffect(() => {
    if (!isActive || !otherUserId) return;
    let active = true;
    const controller = new AbortController();
    async function refreshPresence() {
      if (!active || document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/api/presence/${otherUserId}`, {
          headers: { Authorization: `Bearer ${localStorage.getItem("authToken") || ""}` },
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (active) setOtherOnline(Boolean(data.online));
      } catch { /* Сетевой сбой не должен ломать переписку. */ }
    }
    refreshPresence();
    const timer = window.setInterval(refreshPresence, 15000);
    document.addEventListener("visibilitychange", refreshPresence);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshPresence);
    };
  }, [otherUserId, isActive]);

  const otherUser = chatInfo?.otherUser || null;
  const avatarLetter = otherUser?.username?.charAt(0)?.toUpperCase() || "U";

  return (
    <div
      style={{
        height: embedded ? "100%" : "100dvh",
        minHeight: 0,
        background: palette.pageBg,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          flex: 1,
          width: "100%",
          minWidth: 0,
          maxWidth: "100%",
          height: embedded ? "100%" : "100dvh",
          minHeight: 0,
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "16px 16px",
            borderBottom: `1px solid ${palette.border}`,
            background: palette.headerBg,
            flexShrink: 0,
          }}
        >
          {!embedded && <button
            onClick={() => navigate("/chats")}
            style={{
              background: "transparent",
              border: "none",
              color: palette.text,
              fontSize: 26,
              cursor: "pointer",
            }}
          >
            ←
          </button>}

          <button
            onClick={() => {
              if (otherUser?.id) {
                if (desktop) setInfoOpen(true);
                else navigate(`/users/${otherUser.id}`);
              }
            }}
            style={{
              flex: 1,
              minWidth: 0,
              display: "flex",
              alignItems: "center",
              gap: 12,
              background: "transparent",
              border: "none",
              color: palette.text,
              padding: 0,
              cursor: otherUser?.id ? "pointer" : "default",
              textAlign: "left",
            }}
          >
            {otherUser?.avatarUrl ? (
              <img
                src={otherUser.avatarUrl}
                alt="avatar"
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: "50%",
                  objectFit: "cover",
                  flexShrink: 0,
                }}
              />
            ) : (
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: "50%",
                  background: "linear-gradient(180deg, #c35bff 0%, #8c14ff 100%)",
                  color: "#fff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 700,
                  fontSize: 18,
                  flexShrink: 0,
                }}
              >
                {avatarLetter}
              </div>
            )}

            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 17,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {otherUser?.username || "Загрузка собеседника…"}
              </div>

              <div
                style={{
                  marginTop: 2,
                  fontSize: 13,
                  color: palette.muted,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {otherUser?.publicId ? `@${otherUser.publicId}` : ""}
                {otherUserId && (
                  <span style={{ marginLeft: 10, color: otherOnline ? "#22c55e" : palette.muted }}>
                    {otherOnline ? "● В сети" : "Не в сети"}
                  </span>
                )}
              </div>
            </div>
          </button>
        </div>

        {error && (
          <div
            style={{
              padding: "10px 16px",
              color: "#ff5b5b",
              fontSize: 14,
              background: palette.pageBg,
              flexShrink: 0,
            }}
          >
            {error}
          </div>
        )}

        <div
          ref={messagesBoxRef}
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "16px 12px",
            position: "relative",
            ...chatBackgroundStyle,
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                chatTheme?.type === "image"
                  ? "rgba(0,0,0,0.18)"
                  : "rgba(0,0,0,0.06)",
              pointerEvents: "none",
            }}
          />

          <div
            style={{
              position: "relative",
              zIndex: 1,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            {messages.length === 0 ? (
              <div
                style={{
                  textAlign: "center",
                  color: palette.muted,
                  marginTop: 20,
                  fontSize: 15,
                }}
              >
                {loadingMessages ? "Загрузка сообщений…" : error ? "Не удалось загрузить переписку" : "Сообщений пока нет"}
              </div>
            ) : (
              messages.map((message) => {
                const isMine = String(message.sender?.id) === String(user.id);

                return (
                  <div
                    key={message.id}
                    style={{
                      display: "flex",
                      justifyContent: isMine ? "flex-end" : "flex-start",
                    }}
                  >
                    <div
                      style={{
                        maxWidth: "78%",
                        padding: "10px 12px 8px",
                        borderRadius: 16,
                        background: isMine
                          ? palette.myMessageBg
                          : palette.otherMessageBg,
                        color: isMine
                          ? palette.myMessageText
                          : palette.otherMessageText,
                        boxShadow: "0 2px 10px rgba(0,0,0,0.12)",
                        wordBreak: "break-word",
                      }}
                    >
                      {!isMine && (
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            marginBottom: 5,
                            opacity: 0.8,
                          }}
                        >
                          {message.sender?.username || "Собеседник"}
                        </div>
                      )}

                      {message.text ? (
                        <div
                          style={{
                            fontSize: 15,
                            lineHeight: 1.35,
                            marginBottom: message.attachments?.length ? 8 : 0,
                          }}
                        >
                          {message.text}
                        </div>
                      ) : null}

                      {message.attachments?.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {message.attachments.map((attachment) => (
                            <AttachmentView key={attachment.id} attachment={attachment} />
                          ))}
                        </div>
                      )}

                      <div
                        style={{
                          marginTop: 6,
                          fontSize: 11,
                          opacity: 0.7,
                          textAlign: "right",
                        }}
                      >
                        {formatTime(message.createdAt)}
                        {isMine && (
                          <span
                            title={message.readByRecipient ? "Прочитано" : "Отправлено"}
                            style={{ marginLeft: 5, fontWeight: 800, color: message.readByRecipient ? "#57c7ff" : "inherit", opacity: 1 }}
                          >{message.readByRecipient ? "✓✓" : "✓"}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div
          style={{
            padding: "10px max(8px, env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left))",
            minWidth: 0,
            width: "100%",
            boxSizing: "border-box",
            borderTop: `1px solid ${palette.border}`,
            background: palette.panelBg,
            display: "flex",
            gap: 6,
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileChange}
            style={{ display: "none" }}
          />

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || isRecording}
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              border: "none",
              background: palette.inputBg,
              color: palette.text,
              fontSize: 20,
              cursor: uploading || isRecording ? "default" : "pointer",
              flexShrink: 0,
              opacity: uploading || isRecording ? 0.6 : 1,
            }}
            title="Прикрепить файл"
          >
            📎
          </button>

          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isRecording
                ? "Идёт запись голосового..."
                : uploading
                ? "Загрузка файла..."
                : "Сообщение"
            }
            disabled={uploading || isRecording}
            style={{
              flex: "1 1 0%",
              minWidth: 0,
              width: 0,
              boxSizing: "border-box",
              padding: "12px 10px",
              borderRadius: 24,
              border: "none",
              outline: "none",
              background: palette.inputBg,
              color: palette.text,
              fontSize: 16,
              opacity: uploading || isRecording ? 0.7 : 1,
            }}
          />

          <button
            onClick={isRecording ? handleStopRecording : handleStartRecording}
            disabled={uploading}
            style={{
              width: 42,
              height: 42,
              borderRadius: "50%",
              border: "none",
              background: isRecording ? "#ef4444" : palette.inputBg,
              color: "#fff",
              cursor: uploading ? "default" : "pointer",
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: uploading ? 0.7 : 1,
            }}
            title={isRecording ? "Остановить запись" : "Записать голосовое"}
          >
            {isRecording ? <StopIcon /> : <MicIcon />}
          </button>

          <button
            onClick={handleSend}
            disabled={uploading || isRecording}
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              border: "none",
              background: "linear-gradient(90deg, #a100ff 0%, #c82cff 100%)",
              color: "#fff",
              fontSize: 18,
              fontWeight: 700,
              cursor: uploading || isRecording ? "default" : "pointer",
              flexShrink: 0,
              opacity: uploading || isRecording ? 0.7 : 1,
            }}
            title="Отправить"
          >
            ➤
          </button>
        </div>
      </div>
      {desktop && infoOpen && otherUser?.id && (
        <ContactInfoPanel
          key={`${chatId}-${otherUser.id}`}
          chatId={chatId}
          user={otherUser}
          messages={messages}
          muted={Boolean(chatInfo?.notificationsMuted)}
          onClose={() => setInfoOpen(false)}
          onMutedChange={muted => setChatInfo(info => info ? { ...info, notificationsMuted: muted } : info)}
        />
      )}
    </div>
  );
}

function AttachmentView({ attachment }) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    if (!attachment?.url) return;
    let cancelled = false;
    let objectUrl = null;
    downloadProtectedFile(attachment.url)
      .then(blob => {
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) URL.revokeObjectURL(objectUrl);
        else setBlobUrl(objectUrl);
      })
      .catch(err => { if (!cancelled) setLoadError(err.message); });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment?.url]);
  if (loadError) return <span style={{ color: "#ef4444" }}>{loadError}</span>;
  if (!blobUrl) return <span>Загрузка вложения...</span>;

  if (!attachment) return null;

  if (attachment.attachmentType === "IMAGE") {
    return (
      <img
        src={blobUrl}
        alt={attachment.fileName}
        style={{
          width: "100%",
          maxWidth: 240,
          borderRadius: 12,
          display: "block",
        }}
      />
    );
  }

  if (attachment.attachmentType === "VIDEO") {
    return (
      <video
        src={blobUrl}
        controls
        style={{
          width: "100%",
          maxWidth: 240,
          borderRadius: 12,
          display: "block",
        }}
      />
    );
  }

  if (attachment.attachmentType === "AUDIO") {
    return (
      <CompactAudioPlayer src={blobUrl} />
    );
  }

  return (
    <a
      href={blobUrl}
      target="_blank"
      rel="noreferrer"
      style={{
        display: "block",
        padding: "10px 12px",
        borderRadius: 12,
        background: "rgba(0,0,0,0.08)",
        textDecoration: "none",
        color: "inherit",
      }}
    >
      📄 {attachment.fileName}
    </a>
  );
}

function CompactAudioPlayer({ src }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const clock = value => {
    if (!Number.isFinite(value)) return "0:00";
    const v = Math.floor(value);
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, width: "min(230px, 100%)", maxWidth: "100%" }}>
      <audio ref={audioRef} src={src} preload="metadata"
        onLoadedMetadata={e => setDuration(e.currentTarget.duration)}
        onTimeUpdate={e => setCurrent(e.currentTarget.currentTime)}
        onEnded={() => setPlaying(false)}
        onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} />
      <button type="button" aria-label={playing ? "Пауза" : "Воспроизвести"}
        onClick={() => {
          const el = audioRef.current;
          if (!el) return;
          if (el.paused) el.play().catch(() => setPlaying(false));
          else el.pause();
        }} style={{ border: 0, borderRadius: "50%", width: 35, height: 35, flexShrink: 0,
          background: "rgba(100,100,100,.2)", color: "inherit", cursor: "pointer" }}>
        {playing ? "❚❚" : "▶"}
      </button>
      <input type="range" aria-label="Позиция аудио" min="0" max={duration || 1}
        step="0.1" value={current} onChange={e => {
          if (audioRef.current) audioRef.current.currentTime = Number(e.target.value);
          setCurrent(Number(e.target.value));
        }} style={{ flex: 1, width: 0, minWidth: 35 }} />
      <span style={{ fontSize: 11, whiteSpace: "nowrap" }}>{clock(current)}/{clock(duration)}</span>
    </div>
  );
}

export default ChatPage;
