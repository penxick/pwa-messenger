import { createRequestId } from '../api/requestId';
import { sessionSignal } from '../api/session';
import { canAutoLoadAttachment } from '../api/mediaPolicy';
import { useProtectedFile } from '../api/useProtectedFile';
import { getImagePreviewSource } from '../api/mediaPolicy';
import PreviewAttachmentImage from '../components/PreviewAttachmentImage';
import ProtectedImage, { DeferredMedia } from "../components/ProtectedImage";
import { useQuery } from "@tanstack/react-query";
import { queryClient, accountKey } from "../api/queryClient";
import { useChatHistory } from "../api/history";
import { formatMessageTime, parseServerTime } from "../api/messageTime";
import PrivateChatIdentity from "../components/PrivateChatIdentity";
import './ChatConversation.css';
import ContactInfoPanel from "../components/ContactInfoPanel";
import { useSavedTheme } from '../api/theme';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { authFetch, getChatInfo, sendMessage, uploadAttachment, markChatRead } from "../api/api";
import { ActionDialog, ForwardRecipients, MessageRow, QuoteBar } from '../components/ChatMessageActions';
import { deleteMessages, editMessage, forwardMessages, pinMessage } from '../api/messageActions';
import { getCachedChats } from "../api/sessionCache";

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

const EMPTY_MESSAGES = [];

function messagePreview(message) {
  return message?.text?.trim() || message?.attachments?.[0]?.fileName || 'Вложение';
}

function messageCount(count) {
  const ending = new Intl.PluralRules('ru').select(count);
  return `${count} ${{ one: 'сообщение', few: 'сообщения', many: 'сообщений' }[ending] || 'сообщения'}`;
}

function ChatPage({ embedded = false, embeddedChatId = null, isActive = true }) {
  const { chatId: routeChatId } = useParams();
  const chatId = embeddedChatId ?? routeChatId;
  return <ChatConversation key={chatId} chatId={chatId} embedded={embedded} isActive={isActive} />;
}

function ChatConversation({ chatId, embedded, isActive }) {
  const navigate = useNavigate();
  const composerRef = useRef(null);
  const chatViewportRef = useRef(null);
  const contactPanelRef = useRef(null);
  const fileInputRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const recordingScopeRef = useRef(null);
  const recordingPendingRef = useRef(false);
  useLayoutEffect(() => {
    const scope = new AbortController();
    recordingScopeRef.current = scope;
    return () => scope.abort();
  }, [isActive]);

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

  const history = useChatHistory(userId, chatId, isActive);
  const messages = history.data?.items || EMPTY_MESSAGES;
  const loadingMessages = history.isPending;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const textRevisionRef = useRef(0);
  const [error, setError] = useState("");
  const [menuId, setMenuId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(null);
  const [actionDialog, setActionDialog] = useState(null);
  const [forwardDraft, setForwardDraft] = useState(null);
  const [forwardMenu, setForwardMenu] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const actionPending = useRef(false);
  const [reply, setReply] = useState(null);
  const [editing, setEditing] = useState(null);
  const [jumpTarget, setJumpTarget] = useState(null);
  const revision = history.data?.historyRevision;
  const acknowledgedRevision = useRef(revision);
  const initialized = history.data?.initialized;
  const pinned = history.data?.pinnedMessage;
  const menuMessage = messages.find(message => message.id === menuId);
  const selecting = selectedIds !== null;
  const forwardPreview = forwardDraft && <>
    <strong>Переслать · {forwardDraft.recipient.name}</strong>
    {messages.filter(message => forwardDraft.ids.includes(message.id)).map(message => {
      const author = message.forwarded ? message.forwardedAuthorName : message.sender?.username;
      return <span key={message.id}>{!forwardDraft.hideAuthor && author && <strong>{author} · </strong>}{messagePreview(message)}</span>;
    })}
  </>;
  const infoQuery = useQuery({ queryKey: accountKey(userId, "chat", chatId), enabled: isActive,
    queryFn: ({ signal }) => getChatInfo(chatId, { signal }), staleTime: 30000, initialData: () => {
    const listItem = getCachedChats(userId)?.find(item => String(item.chatId) === String(chatId));
    if (listItem) return listItem;
    try {
      return JSON.parse(sessionStorage.getItem(`penx-chat-info-${userId}-${chatId}`) || "null") || undefined;
    } catch { return undefined; }
  }});
  const chatInfo = infoQuery.data;
  const setChatInfo = updater => queryClient.setQueryData(accountKey(userId, "chat", chatId), updater);

  const [infoOpen, setInfoOpen] = useState(false);
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1100px)").matches);
  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1100px)");
    const update = () => setDesktop(mql.matches);
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (embedded || !isActive || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const container = chatViewportRef.current;
    const resize = () => {
      if (viewport.scale === 1 && container) container.style.setProperty('--penx-mobile-chat-height', viewport.height + 'px');
    };
    resize();
    viewport.addEventListener('resize', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      container?.style.removeProperty('--penx-mobile-chat-height');
    };
  }, [embedded, isActive]);

  useLayoutEffect(() => {
    if (!desktop && infoOpen) contactPanelRef.current?.querySelector('button')?.focus();
  }, [desktop, infoOpen]);

  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(null);
  const [mediaDraft, setMediaDraft] = useState(null);
  const draftUrl = mediaDraft?.url;
  useEffect(() => () => {
    if (draftUrl) URL.revokeObjectURL(draftUrl);
  }, [draftUrl]);

  const sendingRef = useRef(false);
  const pendingSendRef = useRef(null);
  const mountedRef = useRef(false);
  const messagesBoxRef = useRef(null);
  const shouldForceScrollRef = useRef(false);
  const lastMarkedReadRef = useRef(0);
  const initialLoadDoneRef = useRef(false);

  useEffect(() => {
    document.body.style.margin = "0";
    document.body.style.background = palette.pageBg;
    document.body.style.color = palette.text;
    document.body.style.fontFamily =
      "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  }, [palette]);

  const nearBottomRef = useRef(true);
  const olderScrollRef = useRef(null);
  const messagesContentRef = useRef(null);
  useEffect(() => {
    const content = messagesContentRef.current;
    const box = messagesBoxRef.current;
    if (!content || !box) return;
    const observer = new ResizeObserver(() => {
      if (nearBottomRef.current) box.scrollTop = box.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [loadingMessages]);
  const scrollToBottom = useCallback((behavior = "smooth") => {
    const box = messagesBoxRef.current;
    if (!box) return;
    box.scrollTo({ top: box.scrollHeight, behavior });
  }, []);

  useLayoutEffect(() => {
    const box = messagesBoxRef.current;
    if (!box || loadingMessages) return;
    if (olderScrollRef.current) {
      const saved = olderScrollRef.current;
      box.scrollTop = saved.top + box.scrollHeight - saved.height;
      olderScrollRef.current = null;
    } else if (!initialLoadDoneRef.current || shouldForceScrollRef.current || nearBottomRef.current) {
      box.scrollTop = box.scrollHeight;
      initialLoadDoneRef.current = true;
      shouldForceScrollRef.current = false;
    }
  }, [messages, loadingMessages]);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      stopMediaTracks();
    };
  }, [stopMediaTracks]);

  useEffect(() => {
    if (isActive) return;
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    recorder.onstop = () => {
      if (mediaRecorderRef.current === recorder) {
        mediaRecorderRef.current = null;
        if (mountedRef.current) setRecording(null);
      }
    };
    if (recorder.state !== 'inactive') recorder.stop();
    stopMediaTracks();
  }, [isActive, stopMediaTracks]);

  async function loadOlder() {
    if (loadingOlder) return;
    setLoadingOlder(true);
    const box = messagesBoxRef.current;
    try {
      // Capture the anchor immediately before committing the received page.
      await history.loadOlder(() => {
        if (box && mountedRef.current) olderScrollRef.current = { top: box.scrollTop, height: box.scrollHeight };
      });
    } catch (err) { olderScrollRef.current = null; setError(err.message); }
    finally { setLoadingOlder(false); }
  }

  useEffect(() => {
    if (!initialized || acknowledgedRevision.current === revision) return;
    if (acknowledgedRevision.current == null && !history.denied) {
      acknowledgedRevision.current = revision;
      return;
    }
    const byId = new Map(messages.map(message => [message.id, message]));
    const timer = setTimeout(() => {
      acknowledgedRevision.current = revision;
      setReply(current => current ? byId.get(current.id) || null : null);
      setMenuId(current => byId.has(current) ? current : null);
      setSelectedIds(current => current?.filter(id => byId.has(id)) ?? null);
      setActionDialog(current => current?.ids.every(id => byId.has(id)) ? current : null);
      setForwardDraft(current => current?.ids.every(id => byId.has(id)) ? current : null);
      setForwardMenu(false);
      if (editing && !byId.has(editing.id)) {
        setText(editing.draft);
        setEditing(null);
      }
    });
    return () => clearTimeout(timer);
  }, [initialized, revision, messages, editing, history.denied]);

  function toggleSelected(id) {
    setSelectedIds(ids => ids === null ? null : ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]);
  }

  function openActionsDialog(kind, ids, existingForward = null) {
    setMenuId(null);
    setActionError('');
    setActionDialog({ kind, ids: [...ids].sort((first, second) => first - second), both: false, recipient: existingForward?.recipient ?? null, hideAuthor: existingForward?.hideAuthor ?? false });
  }

  async function runAction(action, onSuccess, reportError = setError) {
    if (actionPending.current) return;
    const lifetime = sessionSignal();
    actionPending.current = true;
    setActionBusy(true);
    reportError('');
    try {
      await action();
      if (lifetime.aborted) return;
      onSuccess?.();
      await history.refreshActions();
    } catch (err) {
      if (!lifetime.aborted) reportError(err.message || 'Не удалось выполнить действие');
    } finally {
      actionPending.current = false;
      setActionBusy(false);
    }
  }

  function submitActionDialog() {
    const { kind, ids, both, recipient } = actionDialog;
    if (kind === 'forward') {
      setForwardDraft({
        ids, recipient, hideAuthor: actionDialog.hideAuthor, requestId: createRequestId(),
      });
      setActionDialog(null);
      setSelectedIds(null);
      return;
    }
    void runAction(
      () => deleteMessages(chatId, ids, both),
      () => {
        setActionDialog(null);
        setSelectedIds(null);
        setReply(current => ids.includes(current?.id) ? null : current);
        if (ids.includes(editing?.id)) cancelEdit();
      }, setActionError);
  }

  function cancelEdit() {
    if (editing) setText(editing.draft);
    setEditing(null);
  }

  async function jumpToMessage(id) {
    setError('');
    try {
      if (!messages.some(message => message.id === id) && !await history.openAround(id)) {
        setError('Сообщение недоступно');
        return;
      }
      setJumpTarget({ id });
    } catch (err) {
      setError(err.message || 'Сообщение недоступно');
    }
  }

  useLayoutEffect(() => {
    if (!jumpTarget || !isActive) return;
    const row = messagesBoxRef.current?.querySelector('[data-message-id="' + Number(jumpTarget.id) + '"]');
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setJumpTarget(null), 1600);
    return () => clearTimeout(timer);
  }, [jumpTarget, isActive, messages]);

  async function copyMessage(textToCopy) {
    setMenuId(null);
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      setError('Не удалось скопировать текст');
    }
  }

  async function handleSend() {
    if (recording || uploading || sendingRef.current || actionPending.current) return;
    if (mediaDraft) {
      sendingRef.current = true;
      try {
        setError('');
        setUploading(true);
        const observedRevision = queryClient.getQueryData(accountKey(userId, 'history', chatId))?.historyRevision;
        const sent = await uploadAttachment(Number(chatId), user.id, mediaDraft.file, reply?.id);
        history.addSent(sent, observedRevision);
        shouldForceScrollRef.current = true;
        setMediaDraft(null);
        setReply(current => current?.id === reply?.id ? null : current);
      } catch (err) {
        setError(err.message || 'Не удалось отправить запись');
      } finally {
        setUploading(false);
        sendingRef.current = false;
      }
      return;
    }
    if (forwardDraft) {
      const { ids, recipient, requestId, hideAuthor } = forwardDraft;
      await runAction(
        () => forwardMessages(chatId, recipient.chatId, ids, requestId, hideAuthor),
        () => {
          setForwardDraft(null);
          void queryClient.invalidateQueries({ queryKey: accountKey(userId, 'history', recipient.chatId) });
        },
      );
      return;
    }
    const messageText = text.trim();
    if (!messageText || sendingRef.current || actionPending.current) return;
    if (editing) {
      await runAction(() => editMessage(chatId, editing.id, messageText, editing.version), cancelEdit);
      return;
    }
    sendingRef.current = true;
    const sentRevision = textRevisionRef.current;
    setText('');
    setError("");
    try {
      const scope = `${user.id}:${chatId}`;
      if (pendingSendRef.current?.scope !== scope || pendingSendRef.current?.text !== messageText || pendingSendRef.current?.replyId !== reply?.id) {
        pendingSendRef.current = { scope, text: messageText, replyId: reply?.id, id: createRequestId() };
      }
      const attempt = pendingSendRef.current;
      const observedRevision = queryClient.getQueryData(accountKey(userId, 'history', chatId))?.historyRevision;
      const sent = await sendMessage({
        chatId: Number(chatId),
        senderId: user.id,
        text: messageText,
        clientRequestId: attempt.id,
        replyToMessageId: attempt.replyId,
      });
      if (pendingSendRef.current === attempt) pendingSendRef.current = null;
      // Отображаем подтверждённое сервером сообщение, не ожидая занятого polling.
      if (sent?.id && String(sent.chatId) === String(chatId)) {
        history.addSent(sent, observedRevision);
        shouldForceScrollRef.current = true;
        requestAnimationFrame(() => scrollToBottom("auto"));
      }

      setReply(current => current?.id === attempt.replyId ? null : current);
      // Следующий обычный polling синхронизирует историю.
    } catch (err) {
      if (textRevisionRef.current === sentRevision) setText(previous => previous || text);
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

      const observedRevision = queryClient.getQueryData(accountKey(userId, 'history', chatId))?.historyRevision;
      const sent = await uploadAttachment(Number(chatId), user.id, file, reply?.id);
      history.addSent(sent, observedRevision);
      setReply(current => current?.id === reply?.id ? null : current);
    } catch (err) {
      setError(err.message || "Не удалось отправить файл");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleStartRecording(kind = 'audio') {
    if (mediaDraft || recordingPendingRef.current || mediaRecorderRef.current) return;
    recordingPendingRef.current = true;
    const recordingSession = sessionSignal();
    const recordingScope = recordingScopeRef.current?.signal;
    const isVideo = kind === 'video';
    try {
      setError('');
      if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('Браузер не поддерживает запись');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        ...(isVideo ? { video: { facingMode: { ideal: 'user' }, width: { ideal: 480 }, height: { ideal: 480 } } } : {}),
      });
      if (!mountedRef.current || recordingSession.aborted || recordingScope?.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const candidates = isVideo
        ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
        : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'];
      const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks = [];
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = event => {
        if (event.data?.size) chunks.push(event.data);
      };
      const startedAt = Date.now();
      recorder.onstop = () => {
        if (mediaRecorderRef.current !== recorder) return;
        mediaRecorderRef.current = null;
        stopMediaTracks();
        if (!mountedRef.current || recordingSession.aborted || recordingScope?.aborted) return;
        setRecording(null);
        if (!chunks.length) {
          setError('Запись не получилась. Попробуйте ещё раз.');
          return;
        }
        const type = recorder.mimeType || mimeType || kind + '/webm';
        const extension = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? (isVideo ? 'mp4' : 'm4a') : 'webm';
        const file = new File(chunks, (isVideo ? 'round-video.' : 'voice-message.') + extension, { type });
        setMediaDraft({ kind, file, url: URL.createObjectURL(file), duration: Math.max(1, Math.floor((Date.now() - startedAt) / 1000)) });
      };
      recorder.onerror = () => {
        mediaRecorderRef.current = null;
        stopMediaTracks();
        setRecording(null);
        setError('Не удалось записать сообщение');
      };
      recorder.start();
      setRecording({ kind, startedAt, stream });
    } catch (err) {
      mediaRecorderRef.current = null;
      stopMediaTracks();
      if (!recordingScope?.aborted && !recordingSession.aborted) setError(err.message || 'Не удалось начать запись');
    } finally {
      recordingPendingRef.current = false;
    }
  }

  function handleStopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  function handleKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat) void handleSend();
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
  const presenceQuery = useQuery({
    queryKey: accountKey(userId, 'presence-detail', otherUserId),
    enabled: Boolean(isActive && userId && otherUserId),
    queryFn: async ({ signal }) => {
      const response = await authFetch('/api/presence/' + encodeURIComponent(otherUserId), { signal });
      if (!response.ok) throw new Error('Не удалось обновить статус');
      return response.json();
    },
    staleTime: 15000,
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  });
  const presence = presenceQuery.data;
  const otherOnline = Boolean(presence?.online && !presence.restricted);
  const lastSeen = parseServerTime(presence?.lastSeenAt);
  const statusLabel = presence?.restricted ? 'был(а) недавно' : otherOnline ? '● В сети'
    : lastSeen ? 'был(а) ' + lastSeen.toLocaleDateString('ru') + ' в ' + formatTime(presence.lastSeenAt)
    : 'Не в сети';

  const otherUser = chatInfo?.otherUser || null;
  const avatarLetter = otherUser?.username?.charAt(0)?.toUpperCase() || "U";

  return (
    <div
      ref={chatViewportRef}
      style={{
        position: 'relative',
        '--penx-action-panel': palette.panelBg,
        '--penx-action-surface': themeSettings.mode === 'custom' ? '#252039' : palette.headerBg,
        '--penx-action-text': palette.text,
        '--penx-action-accent': palette.accent,
        '--penx-action-border': palette.border,
        '--penx-action-input': palette.inputBg,
        '--penx-info-background': themeSettings.mode === 'custom' ? 'color-mix(in srgb, ' + palette.pageBg + ' 25%, #121426)' : palette.headerBg,
        '--penx-info-item': palette.cardBg,
        '--penx-info-muted': palette.muted,
        '--penx-action-danger': themeSettings.mode === 'white' ? '#b42335' : '#ff8995',
        height: embedded ? '100%' : 'var(--penx-mobile-chat-height, 100dvh)',
        minHeight: 0,
        background: palette.pageBg,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        inert={!desktop && infoOpen ? true : undefined}
        style={{
          flex: 1,
          width: "100%",
          minWidth: 0,
          maxWidth: "100%",
          height: embedded ? '100%' : 'var(--penx-mobile-chat-height, 100dvh)',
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

          <div className="penx-chat-contact">
            <button type="button" className="penx-chat-contact-profile" onClick={() => {
              if (!otherUser?.id) return;
              setInfoOpen(true);
            }}>
              <span className="penx-chat-contact-avatar">
                {otherUser?.avatarUrl ? (
                  <ProtectedImage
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
                  <span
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
                  </span>
                )}
              </span>
              <span className="penx-chat-contact-name">{otherUser?.username || "Загрузка собеседника…"}</span>
            </button>
            {(otherUser?.publicId || otherUserId) && (
              <div className="penx-chat-header-id" style={{ color: palette.muted }}>
                {otherUser?.publicId && <PrivateChatIdentity currentUserId={userId} targetUserId={otherUser.id}>@{otherUser.publicId}</PrivateChatIdentity>}
                {otherUserId && (
                  <span style={{ marginLeft: 10, color: otherOnline ? "#22c55e" : palette.muted }}>
                    {statusLabel}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {pinned && <QuoteBar label="Закреплённое сообщение" preview={messagePreview(pinned)}
          onJump={() => jumpToMessage(pinned.id)} />}
        {error && (
          <div
            role="alert"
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
          onScroll={event => { const box = event.currentTarget; nearBottomRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 120; }}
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
            ref={messagesContentRef}
            style={{
              position: "relative",
              zIndex: 1,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            {history.data?.hasOlder && <button type="button" onClick={loadOlder} disabled={loadingOlder} style={{ alignSelf: 'center', background: palette.panelBg, color: palette.text, border: 0, padding: 10, borderRadius: 10 }}>{loadingOlder ? 'Загрузка…' : 'Загрузить предыдущие сообщения'}</button>}
            {history.error && <div role="alert" style={{ color: '#ff5b5b' }}>{history.error.message}<button type="button" onClick={() => history.refetch()}>Повторить</button></div>}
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
              messages.map((message, index) => {
                const day = chatDay(message.createdAt);
                const previousDay = chatDay(messages[index - 1]?.createdAt);
                const isMine = String(message.sender?.id) === String(user.id);

                return (
                  <Fragment key={message.id}>
                    {day && day !== previousDay && <div className="penx-chat-day"><time>{day}</time></div>}
                  <MessageRow id={message.id} mine={isMine}
                    selecting={selecting} selected={selectedIds?.includes(message.id)}
                    highlighted={jumpTarget?.id === message.id}
                    onSelect={() => toggleSelected(message.id)} onMenu={() => setMenuId(message.id)}>
                    <div
                      className="penx-chat-message"
                      style={{
                        maxWidth: "78%",
                        padding: "10px 12px 8px",
                        borderRadius: isMine ? '18px 18px 5px 18px' : '18px 18px 18px 5px',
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

                      {message.forwarded && (
                        <div className="penx-forwarded">
                          {message.forwardedAuthorName ? <>
                            Переслано от{' '}
                            <PrivateChatIdentity currentUserId={userId} targetUserId={message.forwardedAuthorId}>
                              {message.forwardedAuthorName}
                            </PrivateChatIdentity>
                          </> : 'Пересланное сообщение'}
                        </div>
                      )}
                      {message.reply && (message.reply.unavailable
                        ? <div className="penx-reply-link">Сообщение недоступно</div>
                        : <button type="button" className="penx-reply-link" onClick={() => jumpToMessage(message.reply.id)}>
                          <strong>Ответ на сообщение</strong><span>{messagePreview(message.reply)}</span>
                        </button>)}
                      {message.text ? (
                        <div
                          style={{
                            fontSize: 15,
                            lineHeight: 1.45,
                            whiteSpace: 'pre-wrap',
                            marginBottom: message.attachments?.length ? 8 : 0,
                          }}
                        >
                          {message.text}
                        </div>
                      ) : null}

                      {message.attachments?.length > 0 && (
                        <div data-message-media style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {message.attachments.map((attachment) => (
                            <DeferredMedia key={`${attachment.id}-${history.data?.clearedThroughMessageId || 0}`} releaseOffscreen={attachment.attachmentType === "IMAGE"}><AttachmentView attachment={attachment} active={isActive} chatId={chatId} /></DeferredMedia>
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
                        {message.editedAt && 'изменено · '}{formatTime(message.createdAt)}
                        {isMine && (
                          <span
                            title={message.readByRecipient ? "Прочитано" : "Отправлено"}
                            style={{ marginLeft: 5, fontWeight: 800, color: message.readByRecipient ? "#57c7ff" : "inherit", opacity: 1 }}
                          >{message.readByRecipient ? "✓✓" : "✓"}</span>
                        )}
                      </div>
                    </div>
                  </MessageRow>
                  </Fragment>
                );
              })
            )}
          </div>
        </div>

        {selecting ? <div className="penx-selection-bar">
          <button type="button" onClick={() => setSelectedIds(null)}>Отмена</button>
          <span aria-live="polite">{messageCount(selectedIds.length)}</span>
          <button type="button" disabled={!selectedIds.length} onClick={() => openActionsDialog('forward', selectedIds)}>Переслать</button>
          <button type="button" disabled={!selectedIds.length} onClick={() => openActionsDialog('delete', selectedIds)}>Удалить</button>
        </div> : <>
        {initialized && !history.denied && forwardDraft && <div className="penx-forward-preview">
          <button type="button" className="penx-forward-preview-body" aria-label="Настройки пересылки" disabled={actionBusy}
            onClick={() => setForwardMenu(true)} onContextMenu={event => {
              event.preventDefault();
              if (!actionBusy) setForwardMenu(true);
            }}>
            {forwardPreview}
          </button>
        </div>}
        {initialized && !history.denied && !forwardDraft && (editing || reply) && <QuoteBar
          label={editing ? 'Редактирование' : 'Ответ на сообщение'}
          preview={messagePreview(editing || reply)}
          onClose={actionBusy ? null : editing ? cancelEdit : () => setReply(null)}
          closeLabel={editing ? 'Отменить редактирование' : 'Отменить ответ'} />}
        <div className="penx-chat-composer">
          <input ref={fileInputRef} type="file" onChange={handleFileChange} hidden />
          {recording ? <LiveRecording recording={recording} />
            : mediaDraft ? <div className="penx-recording penx-recording-draft">
              <button type="button" className="penx-compose-button" disabled={uploading}
                onClick={() => setMediaDraft(null)} aria-label="Удалить запись">×</button>
              {mediaDraft.kind === 'video'
                ? <video className="penx-round-video" src={draftUrl} playsInline controls />
                : <CompactAudioPlayer src={draftUrl} initialDuration={mediaDraft.duration} />}
            </div> : <>
              <button type="button" className="penx-compose-button" onClick={() => fileInputRef.current?.click()}
                disabled={uploading || actionBusy || Boolean(editing)} title="Прикрепить файл" aria-label="Прикрепить файл">＋</button>
              <textarea ref={composerRef} value={text} rows={1} enterKeyHint="send"
                onChange={event => {
                  textRevisionRef.current += 1;
                  setText(event.target.value);
                }}
                onKeyDown={handleKeyDown} placeholder={uploading ? 'Загрузка файла...' : 'Сообщение'}
                disabled={uploading || actionBusy} className="penx-chat-input" />
            </>}
          {recording ? <button type="button" className="penx-compose-button penx-compose-stop"
            onClick={handleStopRecording} title="Остановить запись" aria-label="Остановить запись"><StopIcon /></button>
            : !mediaDraft && !editing && !forwardDraft && <>
              <button type="button" className="penx-compose-button" onClick={() => handleStartRecording('audio')}
                disabled={uploading || actionBusy} title="Записать голосовое" aria-label="Записать голосовое"><MicIcon color="currentColor" /></button>
              <button type="button" className="penx-compose-button" onClick={() => handleStartRecording('video')}
                disabled={uploading || actionBusy} title="Записать видеокружок" aria-label="Записать видеокружок">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <rect x="3" y="6" width="12" height="12" rx="3" stroke="currentColor" strokeWidth="1.8" />
                  <path d="m15 10 6-3v10l-6-3" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                </svg>
              </button>
            </>}
          {!recording && <button type="button" className="penx-compose-button penx-compose-send"
            onClick={handleSend} disabled={uploading || actionBusy || !(mediaDraft || forwardDraft || text.trim())}
            aria-label={mediaDraft ? 'Отправить запись' : forwardDraft ? 'Отправить пересылку' : editing ? 'Сохранить' : 'Отправить'}
            title={mediaDraft ? 'Отправить запись' : forwardDraft ? 'Отправить пересылку' : editing ? 'Сохранить' : 'Отправить'}>
            {editing ? '✓' : '➤'}
          </button>}
        </div>
        </>}
        {isActive && !history.denied && menuMessage && (
          <ActionDialog key="menu" title="Действия с сообщением" menu onClose={() => setMenuId(null)}>
            <button type="button" onClick={() => {
              cancelEdit();
              setForwardDraft(null);
              setReply(menuMessage);
              setMenuId(null);
              requestAnimationFrame(() => composerRef.current?.focus());
            }}>Ответить</button>
            {String(menuMessage.sender?.id) === String(userId) && menuMessage.text && !menuMessage.attachments?.length &&
              <button type="button" onClick={() => {
                setForwardDraft(null);
                setEditing({ ...menuMessage, draft: editing?.draft ?? text });
                setText(menuMessage.text);
                setMenuId(null);
                requestAnimationFrame(() => composerRef.current?.focus());
              }}>Изменить</button>}
            {menuMessage.text && <button type="button" onClick={() => copyMessage(menuMessage.text)}>Копировать текст</button>}
            <button type="button" disabled={actionBusy} onClick={() => {
              const id = pinned?.id === menuMessage.id ? null : menuMessage.id;
              setMenuId(null);
              void runAction(() => pinMessage(chatId, id));
            }}>{pinned?.id === menuMessage.id ? 'Открепить' : 'Закрепить'}</button>
            <button type="button" onClick={() => openActionsDialog('forward', [menuMessage.id])}>Переслать</button>
            <button type="button" onClick={() => { setSelectedIds([menuMessage.id]); setMenuId(null); }}>Выбрать</button>
            <button type="button" className="penx-action-danger"
              onClick={() => openActionsDialog('delete', [menuMessage.id])}>Удалить</button>
          </ActionDialog>
        )}
        {isActive && !history.denied && forwardDraft && forwardMenu && <ActionDialog key="forward-options"
          title="Настройки пересылки" menu onClose={() => setForwardMenu(false)}>
          <div className="penx-forward-preview-body" aria-live="polite">{forwardPreview}</div>
          <button type="button" onClick={() => {
            setForwardDraft(current => ({ ...current, hideAuthor: !current.hideAuthor, requestId: createRequestId() }));
          }}>{forwardDraft.hideAuthor ? 'Показать имя отправителя' : 'Скрыть имя отправителя'}</button>
          <button type="button" onClick={() => {
            openActionsDialog('forward', forwardDraft.ids, forwardDraft);
            setForwardMenu(false);
          }}>Изменить получателя</button>
          <button type="button" onClick={() => setForwardMenu(false)}>Применить изменения</button>
          <button type="button" className="penx-action-danger" onClick={() => {
            setForwardDraft(null);
            setForwardMenu(false);
          }}>Не пересылать</button>
        </ActionDialog>}
        {isActive && !history.denied && actionDialog && <ActionDialog key={actionDialog.kind}
          title={actionDialog.kind === 'delete' ? 'Удалить ' + messageCount(actionDialog.ids.length) : 'Переслать сообщения'}
          busy={actionBusy} onClose={() => setActionDialog(null)}>
          {actionDialog.kind === 'delete' ? <>
            <p>{actionDialog.ids.length === 1 ? 'Вы точно хотите удалить это сообщение?' : 'Вы точно хотите удалить выбранные сообщения?'}</p>
            <label className="penx-delete-both">
              <input type="checkbox" checked={actionDialog.both} disabled={actionBusy}
                onChange={event => setActionDialog({ ...actionDialog, both: event.target.checked })} />
              Также удалить для {otherUser?.username || 'собеседника'}
            </label>
          </> : <ForwardRecipients userId={userId} selected={actionDialog.recipient?.chatId} disabled={actionBusy}
            onSelect={recipient => setActionDialog({ ...actionDialog, recipient })} />}
          {actionError && <p role="alert" className="penx-action-danger">{actionError}</p>}
          <div className="penx-action-footer">
            <button type="button" disabled={actionBusy} onClick={() => setActionDialog(null)}>Отмена</button>
            <button type="button" className={actionDialog.kind === 'delete' ? 'penx-action-danger' : undefined}
              disabled={actionBusy || (actionDialog.kind === 'forward' && !actionDialog.recipient)} onClick={submitActionDialog}>
              {actionDialog.kind === 'delete' ? 'Удалить' : 'Продолжить'}
            </button>
          </div>
        </ActionDialog>}
      </div>
      {infoOpen && otherUser?.id && isActive && !history.denied && (
        <div ref={contactPanelRef} className={desktop ? 'penx-chat-info-desktop' : 'penx-chat-info-mobile'}
          role={desktop ? undefined : 'dialog'} aria-modal={desktop ? undefined : true} aria-label={desktop ? undefined : 'Информация о чате'}>
        <ContactInfoPanel active={isActive} historyRevision={history.data?.historyRevision} clearedThrough={history.data?.clearedThroughMessageId || 0}
          key={`${chatId}-${otherUser.id}-${history.data?.clearedThroughMessageId || 0}`}
          chatId={chatId}
          user={otherUser}
          messages={messages}
          muted={Boolean(chatInfo?.notificationsMuted)}
          onClose={() => setInfoOpen(false)}
          onOpenProfile={() => {
            setInfoOpen(false);
            navigate('/users/' + otherUser.id, { state: {
              chatId,
              historyRevision: history.data?.historyRevision,
              clearedThrough: history.data?.clearedThroughMessageId || 0,
            } });
          }}
          onMutedChange={muted => setChatInfo(info => info ? { ...info, notificationsMuted: muted } : info)}
        />
        </div>
      )}
    </div>
  );
}

const chatDayFormatter = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });

function chatDay(value) {
  const date = parseServerTime(value);
  if (!date) return '';
  const day = chatDayFormatter.format(date);
  return date.getFullYear() === new Date().getFullYear() ? day : day + ' ' + date.getFullYear();
}

function formatRecordingDuration(seconds) {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  return minutes + ':' + String(seconds % 60).padStart(2, '0');
}

function LiveRecording({ recording }) {
  const [seconds, setSeconds] = useState(0);
  const videoRef = useRef(null);
  useEffect(() => {
    const interval = setInterval(() => setSeconds(Math.floor((Date.now() - recording.startedAt) / 1000)), 250);
    return () => clearInterval(interval);
  }, [recording.startedAt]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = recording.stream;
    return () => { video.srcObject = null; };
  }, [recording.stream]);
  return <div className="penx-recording" role="status">
    {recording.kind === 'video' && <video ref={videoRef} className="penx-round-video" muted autoPlay playsInline />}
    <span className="penx-record-dot" aria-hidden="true" />
    <span>Идёт запись</span>
    <time aria-label="Длительность записи">{formatRecordingDuration(seconds)}</time>
  </div>;
}

function AttachmentView({ attachment, active, chatId }) {
  if (getImagePreviewSource(attachment)) return <PreviewAttachmentImage attachment={attachment} active={active} chatId={chatId}
    style={{ width: '100%', maxWidth: 240, borderRadius: 12, display: 'block' }} />;
  return <OriginalAttachmentView attachment={attachment} active={active} chatId={chatId} />;
}

function OriginalAttachmentView({ attachment, active, chatId }) {
  const [requested, setRequested] = useState(false);
  const [failedImage, setFailedImage] = useState(null);
  const preview = canAutoLoadAttachment(attachment);
  const { url: blobUrl, error: loadError } = useProtectedFile(attachment?.url, active && (preview || requested), chatId);
  if (!preview && !requested) return <button type="button" onClick={() => setRequested(true)} style={{ padding: '10px 12px', border: 0, borderRadius: 12, background: 'rgba(0,0,0,0.08)', color: 'inherit', cursor: 'pointer' }}>📄 Загрузить {attachment?.fileName || 'файл'}</button>;
  if (loadError) return <span style={{ color: "#ef4444" }}>{loadError}</span>;
  if (!blobUrl) return <span>Загрузка вложения...</span>;

  if (!attachment) return null;

  if (attachment.attachmentType === "IMAGE") {
    if (failedImage === blobUrl) return (
      <span>Предпросмотр недоступен. <a href={blobUrl} download={attachment.fileName}>Скачать оригинал</a></span>
    );
    return (
      <ProtectedImage
        src={blobUrl}
        alt={attachment.fileName}
        onError={() => setFailedImage(blobUrl)}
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
        className={attachment.fileName?.startsWith('round-video.') ? 'penx-round-video' : undefined}
        playsInline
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

function CompactAudioPlayer({ src, initialDuration = 0 }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(initialDuration);
  const [current, setCurrent] = useState(0);
  const clock = value => {
    if (!Number.isFinite(value)) return "0:00";
    const v = Math.floor(value);
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, width: "min(230px, 100%)", maxWidth: "100%" }}>
      <audio ref={audioRef} src={src} preload="metadata"
        onLoadedMetadata={event => {
          if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration);
        }}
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




