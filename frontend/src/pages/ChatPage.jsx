import { createRequestId } from '../api/requestId';
import StoryReply from '../components/StoryReply';
import { recordingMimeType } from '../api/recordingFormat';
import { captureRoundPoster, createRoundPoster, needsRoundVideoFlip } from '../api/mediaPoster';
import { sessionSignal } from '../api/session';
import { canAutoLoadAttachment } from '../api/mediaPolicy';
import { useProtectedFile } from '../api/useProtectedFile';
import { getImagePreviewSource } from '../api/mediaPolicy';
import ProtectedImage, { DeferredMedia } from "../components/ProtectedImage";
import { useQuery } from "@tanstack/react-query";
import { queryClient, accountKey } from "../api/queryClient";
import { useChatHistory } from "../api/history";
import { usePendingRoundUploads, sendPendingRound, retryPendingRound, removeFailedPendingRound } from '../api/pendingRoundUploads';
import { formatMessageTime, parseServerTime } from "../api/messageTime";
import PrivateChatIdentity from "../components/PrivateChatIdentity";
import './ChatConversation.css';
import ContactInfoPanel from "../components/ContactInfoPanel";
import GroupInfoPanel from '../components/GroupInfoPanel';
import ChannelInfoPanel from '../components/ChannelInfoPanel';
import ChannelComments from '../components/ChannelComments';
import ChannelPostSeen from '../components/ChannelPostSeen';
import RoundVideoTrim from '../components/RoundVideoTrim';
import { useSavedTheme } from '../api/theme';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from "react-router-dom";
import { authFetch, request, getChatInfo, sendMessage, uploadAttachment, markChatRead } from "../api/api";
import { ActionDialog, ForwardRecipients, MessageRow, QuoteBar } from '../components/ChatMessageActions';
import { deleteMessages, editMessage, forwardMessages, pinMessage } from '../api/messageActions';
import { getCachedChats } from "../api/sessionCache";
import RoundVideoPlayer from '../components/RoundVideoPlayer';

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
const messageRetryByAccount = new Map();

function isRoundAttachment(attachment) {
  return attachment?.attachmentType === 'VIDEO' && attachment.fileName?.toLowerCase().startsWith('round-video.');
}

function isVoiceAttachment(attachment) {
  return attachment?.attachmentType === 'AUDIO' && attachment.fileName?.toLowerCase().startsWith('voice-message.');
}

function durationLabel(value) {
  if (!Number.isFinite(value) || value < 0) return '--:--';
  const seconds = Math.floor(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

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
  const contactPanelRef = useRef(null);
  const fileInputRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const roundCaptureRef = useRef(null);
  const recordingFacingRef = useRef('user');
  const liveVideoRef = useRef(null);
  const posterPromiseRef = useRef(null);
  const recordingScopeRef = useRef(null);
  const recordingPendingRef = useRef(false);
  const recordingGenerationRef = useRef(0);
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
  const pendingRounds = usePendingRoundUploads(userId, chatId);
  const messages = history.data?.items || EMPTY_MESSAGES;
  const trackedIds = messages.filter(message => message.attachments?.some(a => isRoundAttachment(a) || isVoiceAttachment(a)))
    .map(message => message.id).join(',');
  const mediaKey = accountKey(userId, 'media-views', chatId, trackedIds);
  const mediaViews = useQuery({
    queryKey: mediaKey,
    enabled: Boolean(isActive && userId && chatId && trackedIds && !history.denied),
    refetchInterval: 10000,
    queryFn: async ({ signal }) => {
      const ids = trackedIds.split(',');
      const results = await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) =>
        request(`/api/chats/${chatId}/media-views?ids=${ids.slice(index * 100, (index + 1) * 100).join(',')}`, { signal })));
      return Object.assign({}, ...results);
    },
  });
  async function markMediaViewed(messageId) {
    await request(`/api/chats/${chatId}/messages/${messageId}/media-view`, { method: 'PUT' });
    await queryClient.invalidateQueries({ queryKey: accountKey(userId, 'media-views', chatId) });
  }
  const loadingMessages = history.isPending;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const [messageRetryUntil, setMessageRetryUntil] = useState(() => messageRetryByAccount.get(userId) || 0);
  useEffect(() => {
    if (!messageRetryUntil) return;
    const timer = setTimeout(() => {
      if (messageRetryByAccount.get(userId) === messageRetryUntil) messageRetryByAccount.delete(userId);
      setMessageRetryUntil(0);
    }, Math.max(0, messageRetryUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [messageRetryUntil, userId]);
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
  const [commentPost, setCommentPost] = useState(null);
  const [roundPlayer, setRoundPlayer] = useState(null);
  const roundVideoRef = useRef(null);
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1100px)").matches);
  useEffect(() => {
    if (!isActive || desktop || !infoOpen) return;
    const onEdgeBack = event => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      setInfoOpen(false);
    };
    const canEdgeBack = event => event.preventDefault();
    document.addEventListener('penx:edge-can-back', canEdgeBack);
    document.addEventListener('penx:edge-back', onEdgeBack);
    return () => {
      document.removeEventListener('penx:edge-can-back', canEdgeBack);
      document.removeEventListener('penx:edge-back', onEdgeBack);
    };
  }, [isActive, desktop, infoOpen]);
  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1100px)");
    const update = () => setDesktop(mql.matches);
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    if (!desktop && infoOpen) contactPanelRef.current?.querySelector('button')?.focus();
  }, [desktop, infoOpen]);

  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(null);
  const [mediaDraft, setMediaDraft] = useState(null);
  const [videoOpening, setVideoOpening] = useState(false);
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [recordingStopping, setRecordingStopping] = useState(false);
  const [attachmentDrafts, setAttachmentDrafts] = useState([]);
  const attachmentPreviewUrls = useRef(new Set());
  const draftUrl = mediaDraft?.url;
  useEffect(() => () => {
    if (draftUrl) URL.revokeObjectURL(draftUrl);
  }, [draftUrl]);
  useEffect(() => () => {
    attachmentPreviewUrls.current.forEach(url => URL.revokeObjectURL(url));
    attachmentPreviewUrls.current.clear();
  }, []);
  useEffect(() => {
    const retained = new Set(attachmentDrafts.map(item => item.previewUrl).filter(Boolean));
    for (const url of attachmentPreviewUrls.current) {
      if (retained.has(url)) continue;
      URL.revokeObjectURL(url);
      attachmentPreviewUrls.current.delete(url);
    }
  }, [attachmentDrafts]);

  const sendingRef = useRef(false);
  const queuedRoundDraftRef = useRef(new WeakSet());
  const pendingSendRef = useRef(null);
  const mountedRef = useRef(false);
  const messagesBoxRef = useRef(null);
  useLayoutEffect(() => {
    if (!roundPlayer?.id || !messagesBoxRef.current) return;
    const box = messagesBoxRef.current;
    const row = box.querySelector(`[data-message-id="${Number(roundPlayer.id)}"]`);
    if (!row) return;
    const boxRect = box.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const expandedSize = Math.min(420, window.innerWidth - 56, box.clientWidth - 48);
    const hidden = rowRect.top + expandedSize + 30 - boxRect.bottom;
    if (hidden > 0) box.scrollBy({ top: hidden, behavior: 'smooth' });
  }, [roundPlayer?.id]);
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
  const [showScrollDown, setShowScrollDown] = useState(false);
  const updateBottomState = useCallback((box) => {
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight <= 8;
    nearBottomRef.current = atBottom;
    setShowScrollDown(!atBottom);
  }, []);
  const olderScrollRef = useRef(null);
  const messagesContentRef = useRef(null);
  useEffect(() => {
    const content = messagesContentRef.current;
    const box = messagesBoxRef.current;
    if (!content || !box) return;
    const observer = new ResizeObserver(() => {
      if (nearBottomRef.current) box.scrollTop = box.scrollHeight;
      updateBottomState(box);
    });
    observer.observe(content);
    observer.observe(box);
    return () => observer.disconnect();
  }, [loadingMessages, updateBottomState]);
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
  }, [messages, loadingMessages, pendingRounds]);

  const stopMediaTracks = useCallback(() => {
    const capture = roundCaptureRef.current;
    roundCaptureRef.current = null;
    if (capture) {
      capture.active = false;
      cancelAnimationFrame(capture.frame);
      capture.cameraStream?.getTracks().forEach(track => track.stop());
      capture.canvasStream?.getTracks().forEach(track => track.stop());
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const captureVideoPoster = useCallback(() => {
    const capture = roundCaptureRef.current;
    if (capture?.hasFrame) return captureRoundPoster(capture.canvas);
    return captureRoundPoster(liveVideoRef.current, { mirror: recordingFacingRef.current === 'user' });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      recordingGenerationRef.current += 1;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      stopMediaTracks();
    };
  }, [stopMediaTracks]);

  useEffect(() => {
    if (isActive) return;
    recordingGenerationRef.current += 1;
    recordingPendingRef.current = false;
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
    const box = messagesBoxRef.current;
    if (box) {
      const rowRect = row.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      box.scrollTop += rowRect.top - boxRect.top - (box.clientHeight - rowRect.height) / 2;
    }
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
    if (mediaDraft?.kind === 'video') {
      if (queuedRoundDraftRef.current.has(mediaDraft)) return;
      queuedRoundDraftRef.current.add(mediaDraft);
      try {
        const observedRevision = queryClient.getQueryData(accountKey(userId, 'history', chatId))?.historyRevision;
        const replyId = reply?.id;
        sendPendingRound({ userId, chatId, draft: mediaDraft, replyId, observedRevision,
          onSent: (sent, revisionAtSend) => {
            history.addSent(sent, revisionAtSend);
            void queryClient.invalidateQueries({ queryKey: accountKey(userId, 'history', chatId), exact: true });
          } });
        setError('');
        setMediaDraft(null);
        setReply(current => current?.id === replyId ? null : current);
        shouldForceScrollRef.current = true;
      } catch (err) {
        queuedRoundDraftRef.current.delete(mediaDraft);
        setError(err.message || 'Не удалось подготовить видеосообщение');
      }
      return;
    }
    if (mediaDraft) {
      sendingRef.current = true;
      try {
        setError('');
        setUploading(true);
        const observedRevision = queryClient.getQueryData(accountKey(userId, 'history', chatId))?.historyRevision;
        const lifetime = sessionSignal();
        const poster = mediaDraft.kind === 'video'
          ? (await mediaDraft.posterPromise) || await createRoundPoster(mediaDraft.file) : null;
        if (lifetime.aborted) throw new DOMException('Session changed', 'AbortError');
        const sent = await uploadAttachment(Number(chatId), user.id, mediaDraft.file, reply?.id,
          { poster, duration: mediaDraft.duration });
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
    if (attachmentDrafts.length) {
      await sendAttachmentDrafts();
      return;
    }
    const messageText = text.trim();
    if (!messageText || sendingRef.current || actionPending.current) return;
    if (editing) {
      await runAction(() => editMessage(chatId, editing.id, messageText, editing.version), cancelEdit);
      return;
    }
    if (Date.now() < Math.max(messageRetryUntil, messageRetryByAccount.get(userId) || 0)) {
      setError('Слишком много сообщений. Подождите немного и попробуйте снова.');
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
      if (err.status === 429) {
        const until = Date.now() + (err.retryAfterMs || 2000);
        messageRetryByAccount.set(userId, until);
        setMessageRetryUntil(until);
        setText(previous => previous ? `${text}\n${previous}` : text);
        setError('Слишком много сообщений. Подождите немного и попробуйте снова.');
      } else {
        if (textRevisionRef.current === sentRevision) setText(previous => previous || text);
        setError(err.message || "Не удалось отправить сообщение");
      }
    } finally {
      sendingRef.current = false;
    }
  }

  function handleFileChange(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const drafts = files.map(file => {
      const isPreviewable = file.type.startsWith('image/') || file.type.startsWith('video/');
      const previewUrl = isPreviewable ? URL.createObjectURL(file) : null;
      if (previewUrl) attachmentPreviewUrls.current.add(previewUrl);
      return {
        id: createRequestId(),
        file,
        previewUrl,
        status: 'pending',
        error: '',
      };
    });
    setAttachmentDrafts(current => [...current, ...drafts]);
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function removeAttachmentDraft(id) {
    setAttachmentDrafts(current => current.filter(item => item.id !== id));
  }

  function cancelAttachmentDrafts() {
    setAttachmentDrafts([]);
  }

  async function sendAttachmentDrafts() {
    if (sendingRef.current || uploading) return;
    const unsent = attachmentDrafts.filter(item => item.status !== 'sent');
    if (!unsent.length) return;
    const currentReplyToMessageId = reply?.id ?? null;
    sendingRef.current = true;
    setUploading(true);
    setError('');
    let sentCount = 0;
    try {
      for (const draft of unsent) {
        const replyToMessageId = Object.prototype.hasOwnProperty.call(draft, 'replyToMessageId')
          ? draft.replyToMessageId
          : currentReplyToMessageId;
        setAttachmentDrafts(current => current.map(item => item.id === draft.id
          ? { ...item, replyToMessageId, status: 'uploading', error: '' }
          : item));
        try {
          const observedRevision = queryClient.getQueryData(accountKey(userId, 'history', chatId))?.historyRevision;
          const lifetime = sessionSignal();
          const poster = draft.file.name.toLowerCase().startsWith('round-video.')
            ? await createRoundPoster(draft.file) : null;
          if (lifetime.aborted) throw new DOMException('Session changed', 'AbortError');
          const sent = await uploadAttachment(Number(chatId), user.id, draft.file, replyToMessageId, { poster });
          if (sent?.id && String(sent.chatId) === String(chatId)) {
            history.addSent(sent, observedRevision);
            shouldForceScrollRef.current = true;
          }
          sentCount++;
          setAttachmentDrafts(current => current.map(item => item.id === draft.id
            ? { ...item, status: 'sent', error: '' }
            : item));
        } catch (err) {
          const message = err.message || 'Не удалось отправить файл';
          setError(message);
          setAttachmentDrafts(current => current.map(item => item.id === draft.id
            ? { ...item, status: 'failed', error: message }
            : item));
        }
      }
    } finally {
      setUploading(false);
      sendingRef.current = false;
      if (sentCount > 0) {
        const repliedTo = new Set(unsent.map(item => String(
          Object.prototype.hasOwnProperty.call(item, 'replyToMessageId') ? item.replyToMessageId : currentReplyToMessageId ?? ''
        )));
        setReply(current => current && repliedTo.has(String(current.id)) ? null : current);
      }
      setAttachmentDrafts(current => {
        const remaining = current.filter(item => item.status !== 'sent');
        if (remaining.length === 0) return [];
        return current;
      });
    }
  }

  async function handleStartRecording(kind = 'audio', replaceDraft = false) {
    if ((mediaDraft && !replaceDraft) || recordingPendingRef.current || mediaRecorderRef.current) return;
    recordingPendingRef.current = true;
    const generation = ++recordingGenerationRef.current;
    const recordingSession = sessionSignal();
    const recordingScope = recordingScopeRef.current?.signal;
    const isVideo = kind === 'video';
    const abortOpening = () => { if (isVideo && generation === recordingGenerationRef.current) setVideoOpening(false); };
    recordingScope?.addEventListener('abort', abortOpening, { once: true });
    if (replaceDraft) setMediaDraft(null);
    if (isVideo) setVideoOpening(true);
    try {
      setError('');
      setRecordingStopping(false);
      setSwitchingCamera(false);
      if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('Браузер не поддерживает запись');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        ...(isVideo ? { video: { facingMode: { ideal: 'user' }, width: { ideal: 480 }, height: { ideal: 480 } } } : {}),
      });
      if (!mountedRef.current || recordingSession.aborted || recordingScope?.aborted || generation !== recordingGenerationRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const initialFacing = isVideo && stream.getVideoTracks()[0]?.getSettings?.().facingMode === 'environment' ? 'environment' : 'user';
      if (isVideo) recordingFacingRef.current = initialFacing;
      let recordedStream = stream;
      let canSwitchCamera = false;
      if (isVideo) {
        // A MediaRecorder cannot change its track set while recording. Keep its canvas
        // track and microphone fixed while the live camera supplying frames changes.
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 480;
        const context = canvas.getContext('2d');
        let canvasStream = null;
        if (context && typeof canvas.captureStream === 'function') {
          try { canvasStream = canvas.captureStream(24); } catch { /* Retain ordinary recording on unsupported browsers. */ }
        }
        if (canvasStream) {
          const videoTrack = canvasStream.getVideoTracks()[0];
          if (videoTrack) {
            const capture = { active: true, cameraStream: stream, canvasStream, canvas, hasFrame: false,
              frame: 0, facing: initialFacing, switching: false };
            roundCaptureRef.current = capture;
            recordedStream = new MediaStream([videoTrack, ...stream.getAudioTracks()]);
            canSwitchCamera = true;
            const draw = () => {
              if (!capture.active) return;
              const video = liveVideoRef.current;
              if (!capture.switching && video?.srcObject === capture.cameraStream
                && video?.readyState >= 2 && video.videoWidth && video.videoHeight) {
                const side = Math.min(video.videoWidth, video.videoHeight);
                context.save();
                try {
                  if (capture.facing === 'user') { context.translate(480, 0); context.scale(-1, 1); }
                  context.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, 480, 480);
                  capture.hasFrame = true;
                }
                catch { /* A camera may be temporarily unavailable while switching. */ }
                finally { context.restore(); }
              }
              capture.frame = requestAnimationFrame(draw);
            };
            capture.frame = requestAnimationFrame(draw);
          } else {
            canvasStream.getTracks().forEach(track => track.stop());
          }
        }
      }
      const mimeType = recordingMimeType(isVideo);
      let recorder;
      try {
        recorder = new MediaRecorder(recordedStream, mimeType ? { mimeType } : undefined);
        recorder.start();
      } catch (err) {
        if (!canSwitchCamera) throw err;
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        const capture = roundCaptureRef.current;
        capture.active = false;
        cancelAnimationFrame(capture.frame);
        capture.canvasStream.getTracks().forEach(track => track.stop());
        roundCaptureRef.current = null;
        canSwitchCamera = false;
        recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        recorder.start();
      }
      const chunks = [];
      posterPromiseRef.current = null;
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
        setRecordingStopping(false);
        setSwitchingCamera(false);
        if (!chunks.length) {
          setError('Запись не получилась. Попробуйте ещё раз.');
          return;
        }
        const type = recorder.mimeType || mimeType || kind + '/webm';
        const extension = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? (isVideo ? 'mp4' : 'm4a') : 'webm';
        const videoPrefix = !canSwitchCamera && recordingFacingRef.current === 'user' ? 'round-video.flip.' : 'round-video.';
        const file = new File(chunks, (isVideo ? videoPrefix : 'voice-message.') + extension, { type });
        const actualDuration = Math.max(0.2, (Date.now() - startedAt) / 1000);
        setMediaDraft({ kind, file, url: URL.createObjectURL(file), posterPromise: posterPromiseRef.current,
          duration: Math.max(1, Math.floor(actualDuration)), timelineDuration: actualDuration, trimStart: 0, trimEnd: actualDuration, trim: null });
      };
      recorder.onerror = () => {
        if (mediaRecorderRef.current !== recorder) return;
        if (!isVideo) {
          mediaRecorderRef.current = null;
          stopMediaTracks();
          setRecording(null);
          setError('Не удалось записать сообщение');
          return;
        }
        posterPromiseRef.current = captureVideoPoster();
        setRecordingStopping(true);
        setError('Запись прервана. Сохраняем записанный фрагмент для просмотра.');
        // MediaRecorder emits its final dataavailable before stop after an error.
        // Keep the recorder identity until onstop has saved any surviving chunks.
        if (recorder.state !== 'inactive') recorder.stop();
        stopMediaTracks();
      };
      if (isVideo) {
        const capture = roundCaptureRef.current;
        const stopOnDeviceLoss = event => {
          if (capture && (!capture.active || (event.target?.kind === 'video'
            && !capture.cameraStream?.getVideoTracks().includes(event.target)))) return;
          if (mediaRecorderRef.current === recorder && recorder.state === 'recording') {
            posterPromiseRef.current = captureVideoPoster();
            setRecordingStopping(true);
            recorder.stop();
            stopMediaTracks();
            setError('Камера или микрофон отключены. Запись сохранена для просмотра.');
          }
        };
        stream.getTracks().forEach(track => track.addEventListener('ended', stopOnDeviceLoss, { once: true }));
        if (capture) capture.onDeviceLoss = stopOnDeviceLoss;
      }
      setVideoOpening(false);
      setRecording({ kind, startedAt, stream, canSwitchCamera, facing: isVideo ? initialFacing : null });
    } catch (err) {
      if (generation === recordingGenerationRef.current) {
        mediaRecorderRef.current = null;
        stopMediaTracks();
        setVideoOpening(false);
        if (!recordingScope?.aborted && !recordingSession.aborted) {
          setError(err.name === 'NotAllowedError' ? 'Нет доступа к камере или микрофону. Проверьте разрешения браузера.' : err.message || 'Не удалось начать запись');
        }
      }
    } finally {
      recordingScope?.removeEventListener('abort', abortOpening);
      if (generation === recordingGenerationRef.current) recordingPendingRef.current = false;
    }
  }

  const handleStopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recording?.kind === 'video') posterPromiseRef.current = captureVideoPoster();
    if (recorder && recorder.state !== 'inactive') {
      if (recording?.kind === 'video') setRecordingStopping(true);
      recorder.stop();
      if (recording?.kind === 'video') stopMediaTracks();
    }
  }, [recording?.kind, stopMediaTracks, captureVideoPoster]);

  function handleCancelVideoRecording() {
    if (uploading) return;
    recordingGenerationRef.current += 1;
    recordingPendingRef.current = false;
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    stopMediaTracks();
    posterPromiseRef.current = null;
    setRecording(null);
    setMediaDraft(null);
    setVideoOpening(false);
    setSwitchingCamera(false);
    setRecordingStopping(false);
    setError('');
  }

  async function handleSwitchCamera() {
    const capture = roundCaptureRef.current;
    const recorder = mediaRecorderRef.current;
    if (!capture?.active || capture.switching || !recorder || recorder.state !== 'recording') return;
    capture.switching = true;
    setSwitchingCamera(true);
    setError('');
    const oldFacing = capture.facing;
    const newFacing = oldFacing === 'user' ? 'environment' : 'user';
    // Safari may require the previous camera to be released before opening the other.
    const previousCamera = capture.cameraStream;
    capture.cameraStream = null;
    previousCamera.getVideoTracks().forEach(track => track.stop());
    const acquire = async facing => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { exact: facing }, width: { ideal: 480 }, height: { ideal: 480 } },
      });
      const track = stream.getVideoTracks()[0];
      const actual = track?.getSettings?.().facingMode;
      if (!track || (['user', 'environment'].includes(actual) && actual !== facing)) {
        stream.getTracks().forEach(item => item.stop());
        throw new Error('Requested camera is unavailable');
      }
      return stream;
    };
    let next;
    let facing = newFacing;
    try {
      try { next = await acquire(newFacing); }
      catch {
        if (!capture.active || mediaRecorderRef.current !== recorder) return;
        facing = oldFacing;
        next = await acquire(oldFacing);
        if (capture.active) setError('Не удалось переключить камеру. Продолжайте запись.');
      }
      if (!capture.active || roundCaptureRef.current !== capture || mediaRecorderRef.current !== recorder || recorder.state !== 'recording') {
        next.getTracks().forEach(track => track.stop());
        return;
      }
      capture.cameraStream = next;
      capture.facing = facing;
      recordingFacingRef.current = facing;
      next.getVideoTracks().forEach(track => track.addEventListener('ended', capture.onDeviceLoss, { once: true }));
      setRecording(current => current?.kind === 'video' ? { ...current, stream: next, facing } : current);
    } catch {
      if (capture.active && mediaRecorderRef.current === recorder && recorder.state === 'recording') {
        posterPromiseRef.current = captureVideoPoster();
        setRecordingStopping(true);
        recorder.stop();
        stopMediaTracks();
        setError('Не удалось включить камеру. Запись сохранена для просмотра.');
      }
    } finally {
      capture.switching = false;
      if (mountedRef.current && roundCaptureRef.current === capture) setSwitchingCamera(false);
    }
  }

  useEffect(() => {
    if (recording?.kind !== 'video') return;
    const hide = () => { if (document.visibilityState === 'hidden') handleStopRecording(); };
    const pageHide = () => handleStopRecording();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', pageHide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', pageHide);
    };
  }, [recording?.kind, handleStopRecording]);

  useEffect(() => {
    if (!videoOpening) return;
    const cancelPending = () => {
      recordingGenerationRef.current += 1;
      recordingPendingRef.current = false;
      setVideoOpening(false);
    };
    const hide = () => { if (document.visibilityState === 'hidden') cancelPending(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', cancelPending);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', cancelPending);
    };
  }, [videoOpening]);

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
      const lastIncoming = [...messages].reverse().find(m => chatInfo?.type === 'CHANNEL' ? !m.own : String(m.sender?.id) !== String(userId));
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
  }, [messages, chatId, userId, isActive, chatInfo?.type]);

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

  const isChannel = chatInfo?.type === 'CHANNEL';
  const isGroup = chatInfo?.type === 'GROUP' || isChannel;
  const canPost = !isChannel || chatInfo?.myRole === 'OWNER' || Boolean(chatInfo?.myPermissions?.canPost);
  const otherUser = isGroup ? { username: chatInfo.groupName, avatarUrl: chatInfo.groupAvatarUrl } : (chatInfo?.otherUser || null);
  const avatarLetter = otherUser?.username?.charAt(0)?.toUpperCase() || "U";

  return (
    <div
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
        height: '100%',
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
          height: '100%',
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
            onClick={() => navigate("/chats", { replace: true })}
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
              if (!isGroup && !otherUser?.id) return;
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
              <span className="penx-chat-contact-name">{otherUser?.username || (isGroup ? 'Беседа' : 'Загрузка собеседника…')}</span>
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

        {roundPlayer && <div className="penx-round-toolbar">
          <button type="button" aria-label={roundPlayer.playing ? 'Пауза видеосообщения' : 'Воспроизвести видеосообщение'} onClick={() => roundPlayer.playing ? roundVideoRef.current?.pause() : void roundVideoRef.current?.play()}>{roundPlayer.playing ? 'Ⅱ' : '▶'}</button>
          <span><strong>{roundPlayer.name}</strong><small>Видеосообщение</small></span>
          <button type="button" aria-label="Скорость воспроизведения" onClick={() => { const next = roundPlayer.rate === 1 ? 1.5 : roundPlayer.rate === 1.5 ? 2 : 1; if (roundVideoRef.current) roundVideoRef.current.playbackRate = next; setRoundPlayer(current => current ? { ...current, rate: next } : current); }}>{roundPlayer.rate}×</button>
          <button type="button" aria-label="Закрыть видеосообщение" onClick={() => { roundVideoRef.current?.pause(); roundVideoRef.current = null; setRoundPlayer(null); }}>×</button>
        </div>}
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

        <div className="penx-chat-history-frame">
        <div
          ref={messagesBoxRef}
          onScroll={event => updateBottomState(event.currentTarget)}
          style={{
            height: '100%',
            minHeight: 0,
            overflowY: "auto",
            padding: '16px 12px',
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
            {messages.length === 0 && pendingRounds.length === 0 ? (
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
                const isMine = isChannel ? Boolean(message.own) : String(message.sender?.id) === String(user.id);
                const round = message.attachments?.length === 1 && isRoundAttachment(message.attachments[0]);
                const status = mediaViews.data?.[message.id] || message;
                const viewed = isMine ? status.mediaViewedByRecipient : status.mediaViewed;

                return (
                  <Fragment key={message.id}>
                    {day && day !== previousDay && <div className="penx-chat-day"><time>{day}</time></div>}
                  <MessageRow id={message.id} mine={isMine}
                    selecting={selecting} selected={selectedIds?.includes(message.id)}
                    highlighted={jumpTarget?.id === message.id}
                    onSelect={() => toggleSelected(message.id)} onMenu={() => setMenuId(message.id)}>
                    {isChannel && <ChannelPostSeen chatId={chatId} postId={message.id} active={isActive}/>}
                    <div
                      className={`penx-chat-message${round ? ' penx-chat-message--round' : ''}${round && roundPlayer?.id === message.id ? ' penx-chat-message--round-expanded' : ''}`}
                      style={{
                        maxWidth: round && roundPlayer?.id === message.id ? '100%' : '78%',
                        padding: round ? 0 : "10px 12px 8px",
                        borderRadius: isMine ? '18px 18px 5px 18px' : '18px 18px 18px 5px',
                        background: round ? 'transparent' : isMine
                          ? palette.myMessageBg
                          : palette.otherMessageBg,
                        color: round ? palette.text : isMine
                          ? palette.myMessageText
                          : palette.otherMessageText,
                        boxShadow: round ? 'none' : "0 2px 10px rgba(0,0,0,0.12)",
                        wordBreak: "break-word",
                      }}
                    >
                      {(isChannel || (!isMine && (!round || isGroup))) && (
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            marginBottom: 5,
                            opacity: 0.8,
                          }}
                        >
                          {isChannel ? otherUser?.username : (message.sender?.username || "Собеседник")}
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
                      {message.storyReplyId && <StoryReply key={`${userId}:${message.storyReplyId}`} id={message.storyReplyId} user={user} />}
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
                            <DeferredMedia key={`${attachment.id}-${history.data?.clearedThroughMessageId || 0}`} releaseOffscreen={attachment.attachmentType === "IMAGE"}>
                              <AttachmentView attachment={attachment} active={isActive} chatId={chatId}
                                viewed={Boolean(viewed)} mine={isMine} onViewed={() => markMediaViewed(message.id)}
                                player={{ state: roundPlayer, set: setRoundPlayer, ref: roundVideoRef, setRef: value => { roundVideoRef.current = value; }, id: message.id, name: message.sender?.username || 'Собеседник' }} />
                            </DeferredMedia>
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
                        {message.editedAt && 'изменено · '}{formatTime(message.createdAt)}{isChannel && ` · ${message.viewCount || 0} просмотров`}
                        {isMine && (
                          <span
                            title={message.readByRecipient ? "Прочитано" : "Отправлено"}
                            style={{ marginLeft: 5, fontWeight: 800, color: message.readByRecipient ? "#57c7ff" : "inherit", opacity: 1 }}
                          >{message.readByRecipient ? "✓✓" : "✓"}</span>
                        )}
                      </div>
                      {isChannel && chatInfo?.commentsEnabled !== false && <button type="button" onClick={() => setCommentPost(message.id)}>Комментарии · {message.commentCount || 0}</button>}
                    </div>
                  </MessageRow>
                  </Fragment>
                );
              })
            )}
            {pendingRounds.map(item => <PendingRoundMessage key={item.id} item={item}
              onRetry={() => retryPendingRound(userId, chatId, item.id)}
              onRemove={() => removeFailedPendingRound(userId, chatId, item.id)} />)}
          </div>
        </div>
        {showScrollDown && <button type="button" className="penx-scroll-down" aria-label="К последним сообщениям"
          title="К последним сообщениям" onClick={() => scrollToBottom('smooth')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>}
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
        {initialized && !history.denied && !selecting && attachmentDrafts.length > 0 && <AttachmentDraftList
          items={attachmentDrafts}
          busy={uploading}
          onAdd={() => fileInputRef.current?.click()}
          onRemove={removeAttachmentDraft}
          onCancel={cancelAttachmentDrafts}
        />}
        {(canPost || (isChannel && editing && (chatInfo?.myRole === 'OWNER' || chatInfo?.myPermissions?.canDeleteMessages))) && !(videoOpening || recording?.kind === 'video' || mediaDraft?.kind === 'video') && <div className="penx-chat-composer">
          <input ref={fileInputRef} type="file" multiple onChange={handleFileChange} hidden />
          {recording ? <LiveRecording recording={recording} videoRef={liveVideoRef} />
            : mediaDraft ? <div className="penx-recording penx-recording-draft">
              <button type="button" className="penx-compose-button" disabled={uploading}
                onClick={() => setMediaDraft(null)} aria-label="Удалить запись">×</button>
              {mediaDraft.kind === 'video'
                ? <video className={`penx-round-video${needsRoundVideoFlip(mediaDraft.file.name) ? ' penx-round-flip' : ''}`} src={draftUrl} playsInline controls />
                : <CompactAudioPlayer src={draftUrl} initialDuration={mediaDraft.duration} />}
            </div> : <>
              <button type="button" className="penx-compose-button" onClick={() => fileInputRef.current?.click()}
                disabled={uploading || actionBusy || Boolean(editing) || Boolean(forwardDraft)} title="Прикрепить файл" aria-label="Прикрепить файл">＋</button>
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
            : !mediaDraft && !editing && !forwardDraft && !attachmentDrafts.length && <>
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
            onClick={handleSend} disabled={uploading || actionBusy || !(mediaDraft || forwardDraft || attachmentDrafts.length || text.trim()) ||
              (messageRetryUntil > Date.now() && !mediaDraft && !forwardDraft && !attachmentDrafts.length && !editing)}
            aria-label={attachmentDrafts.some(item => item.status === 'failed') ? 'Повторить отправку вложений' : attachmentDrafts.length ? 'Отправить вложения' : mediaDraft ? 'Отправить запись' : forwardDraft ? 'Отправить пересылку' : editing ? 'Сохранить' : 'Отправить'}
            title={attachmentDrafts.some(item => item.status === 'failed') ? 'Повторить отправку вложений' : attachmentDrafts.length ? 'Отправить вложения' : mediaDraft ? 'Отправить запись' : forwardDraft ? 'Отправить пересылку' : editing ? 'Сохранить' : 'Отправить'}>
            {editing ? '✓' : '➤'}
          </button>}
        </div>}
        {isActive && (videoOpening || recording?.kind === 'video' || mediaDraft?.kind === 'video') && createPortal(
          <RoundVideoRecorder recording={recording} draft={mediaDraft} videoRef={liveVideoRef}
            opening={videoOpening} switching={switchingCamera} stopping={recordingStopping}
            uploading={uploading} error={error} onCancel={handleCancelVideoRecording}
            onSwitch={handleSwitchCamera} onStop={handleStopRecording}
            onTrimChange={({ start, end }) => setMediaDraft(current => current ? { ...current, trimStart: start, trimEnd: end,
              trim: start > 0.02 || end < current.timelineDuration - 0.02 ? { start, end } : null } : current)}
            onDurationChange={duration => setMediaDraft(current => {
              if (!current || !Number.isFinite(duration) || duration <= 0) return current;
              const start = Math.min(current.trimStart, Math.max(0, duration - Math.min(0.2, duration)));
              const end = current.trim ? Math.max(start + Math.min(0.2, duration), Math.min(current.trimEnd, duration)) : duration;
              return { ...current, timelineDuration: duration, trimStart: start, trimEnd: end,
                trim: current.trim ? { start, end } : null };
            })}
            onRerecord={() => handleStartRecording('video', true)} onSend={handleSend} />,
          document.body
        )}
        </>}
        {isActive && !history.denied && menuMessage && (
          <ActionDialog key="menu" title="Действия с сообщением" menu onClose={() => setMenuId(null)}>
            {canPost && <button type="button" onClick={() => {
              cancelEdit();
              setForwardDraft(null);
              setReply(menuMessage);
              setMenuId(null);
              requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
            }}>Ответить</button>}
            {((canPost && (isChannel ? menuMessage.own : String(menuMessage.sender?.id) === String(userId))) || (isChannel && (chatInfo?.myRole === 'OWNER' || chatInfo?.myPermissions?.canDeleteMessages))) && menuMessage.text && !menuMessage.attachments?.length &&
              <button type="button" onClick={() => {
                setForwardDraft(null);
                setEditing({ ...menuMessage, draft: editing?.draft ?? text });
                setText(menuMessage.text);
                setMenuId(null);
                requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
              }}>Изменить</button>}
            {menuMessage.text && <button type="button" onClick={() => copyMessage(menuMessage.text)}>Копировать текст</button>}
            {menuMessage.attachments?.filter(item => ['VIDEO', 'AUDIO'].includes(item.attachmentType)).map(item =>
              <OriginalMediaDownload key={item.id} source={item.url} active={isActive} chatId={chatId} name={item.fileName} />)}
            {(!isGroup || chatInfo?.myRole === 'OWNER' || chatInfo?.myPermissions?.canPinMessages) && <button type="button" disabled={actionBusy} onClick={() => {
              const id = pinned?.id === menuMessage.id ? null : menuMessage.id;
              setMenuId(null);
              void runAction(() => pinMessage(chatId, id));
            }}>{pinned?.id === menuMessage.id ? 'Открепить' : 'Закрепить'}</button>}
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
            {(!isGroup || chatInfo?.myRole === 'OWNER' || chatInfo?.myPermissions?.canDeleteMessages || (!isChannel && actionDialog.ids.every(id => String(messages.find(message => message.id === id)?.sender?.id) === String(userId)))) && <label className="penx-delete-both">
              <input type="checkbox" checked={actionDialog.both} disabled={actionBusy}
                onChange={event => setActionDialog({ ...actionDialog, both: event.target.checked })} />
              {isGroup ? 'Удалить у всех участников' : `Также удалить для ${otherUser?.username || 'собеседника'}`}
            </label>}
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
      {infoOpen && isGroup && !isChannel && isActive && !history.denied && <GroupInfoPanel chatId={chatId} palette={palette} messages={messages} historyRevision={history.data?.historyRevision} clearedThrough={history.data?.clearedThroughMessageId || 0} onClose={() => setInfoOpen(false)} onChanged={() => { void infoQuery.refetch(); void queryClient.invalidateQueries({ queryKey: accountKey(userId, 'chats') }); }} onLeft={() => { setInfoOpen(false); void queryClient.invalidateQueries({ queryKey: accountKey(userId, 'chats') }); navigate('/chats', { replace: true }); }} />}
      {infoOpen && isChannel && isActive && !history.denied && <ChannelInfoPanel chatId={chatId} palette={palette} onClose={() => setInfoOpen(false)} onChanged={() => { void infoQuery.refetch(); void queryClient.invalidateQueries({ queryKey: accountKey(userId, 'chats') }); }} onLeft={() => { setInfoOpen(false); void queryClient.invalidateQueries({ queryKey: accountKey(userId, 'chats') }); navigate('/chats', { replace: true }); }}/>}
      {commentPost && isActive && !history.denied && <ChannelComments chatId={chatId} postId={commentPost} userId={userId} palette={palette} canModerate={chatInfo?.myRole === 'OWNER' || chatInfo?.myPermissions?.canDeleteMessages} onClose={() => setCommentPost(null)} onCountChanged={() => { void queryClient.invalidateQueries({ queryKey: accountKey(userId, 'history', Number(chatId)) }); }}/>}
      {infoOpen && !isGroup && otherUser?.id && isActive && !history.denied && (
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

function RoundVideoRecorder({ recording, draft, videoRef, opening, switching, stopping, uploading, error, onCancel, onSwitch, onStop, onRerecord, onSend, onTrimChange, onDurationChange }) {
  const [seconds, setSeconds] = useState(0);
  const [previewTime, setPreviewTime] = useState(0);
  const previewRef = useRef(null);
  const dialogRef = useRef(null);
  const cancelRef = useRef(onCancel);
  useEffect(() => { cancelRef.current = onCancel; }, [onCancel]);
  useEffect(() => {
    if (!recording) return;
    const update = () => setSeconds(Math.floor((Date.now() - recording.startedAt) / 1000));
    const interval = setInterval(update, 250);
    return () => clearInterval(interval);
  }, [recording]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !recording?.stream) return;
    video.srcObject = recording.stream;
    return () => { video.srcObject = null; };
  }, [recording?.stream, videoRef]);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector('button')?.focus();
    const keydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); cancelRef.current(); return; }
      if (event.key !== 'Tab') return;
      const buttons = [...(dialogRef.current?.querySelectorAll('button:not(:disabled), video[controls]') || [])];
      if (!buttons.length) return;
      if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0].focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Запись видеокружочка"
    className={`penx-video-recorder penx-recording${draft ? ' penx-recording-draft' : ''}`}>
    <div className="penx-video-recorder-stage">
      <div className="penx-video-recorder-circle">
        {recording && <video ref={videoRef} className={`penx-round-video penx-recording-video${recording.facing === 'user' ? ' penx-round-flip' : ''}`} muted autoPlay playsInline aria-label="Камера" />}
        {draft && <video ref={previewRef} className={`penx-round-video penx-recording-video${needsRoundVideoFlip(draft.file.name) ? ' penx-round-flip' : ''}`} src={draft.url} playsInline controls preload="metadata" aria-label="Предпросмотр записи"
          onPlay={event => { if (event.currentTarget.currentTime < draft.trimStart || event.currentTarget.currentTime >= draft.trimEnd) event.currentTarget.currentTime = draft.trimStart; }}
          onTimeUpdate={event => { const video = event.currentTarget; if (!video.paused && (video.currentTime < draft.trimStart || video.currentTime >= draft.trimEnd)) video.currentTime = draft.trimStart; setPreviewTime(video.currentTime); }} />}
        {opening && <span className="penx-video-recorder-opening" role="status">Включаем камеру…</span>}
      </div>
    </div>
    <div className="penx-video-recorder-controls">
      {error && <p className="penx-video-recorder-error" role="alert">{error}</p>}
      {draft && <RoundVideoTrim src={draft.url} duration={draft.timelineDuration} start={draft.trimStart} end={draft.trimEnd}
        onChange={onTrimChange} onDurationChange={onDurationChange} currentTime={previewTime}
        onSeek={time => { if (previewRef.current) previewRef.current.currentTime = time; setPreviewTime(time); }}
        mirror={needsRoundVideoFlip(draft.file.name)} disabled={uploading} />}
      <div className="penx-video-recorder-actions">
        {recording?.canSwitchCamera && <button type="button" className="penx-video-recorder-icon"
          disabled={switching || stopping} onClick={onSwitch} aria-label="Переключить камеру" title="Переключить камеру">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="3" stroke="currentColor" strokeWidth="1.8"/><path d="M8 6l1.5-2h5L16 6M8 12a4 4 0 0 1 7-2l1 1m0-2v2h-2m2 3a4 4 0 0 1-7 2l-1-1m0 2v-2h2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </button>}
        {draft && <button type="button" className="penx-video-recorder-rerecord" disabled={uploading} onClick={onRerecord}>Записать заново</button>}
        {recording && <button type="button" className="penx-video-recorder-stop" disabled={stopping}
          onClick={onStop} aria-label="Пауза записи" title="Пауза записи"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="2"/><rect x="14" y="4" width="5" height="16" rx="2"/></svg></button>}
        {draft && <button type="button" className="penx-video-recorder-send" disabled={uploading}
          onClick={onSend} aria-label="Отправить запись" title="Отправить запись">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </button>}
      </div>
      <div className="penx-video-recorder-bar">
        {recording && <span className="penx-record-dot" aria-hidden="true" />}
        <time aria-label="Длительность записи">{formatRecordingDuration(recording ? seconds : draft?.duration || 0)}</time>
        <button type="button" className="penx-video-recorder-cancel" disabled={uploading} onClick={onCancel} aria-label="Отменить запись">Отмена</button>
      </div>
    </div>
  </div>;
}

function LiveRecording({ recording, videoRef }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setSeconds(Math.floor((Date.now() - recording.startedAt) / 1000)), 250);
    return () => clearInterval(interval);
  }, [recording.startedAt]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = recording.stream;
    return () => { video.srcObject = null; };
  }, [recording.stream, videoRef]);
  return <div className="penx-recording" role="status">
    {recording.kind === 'video' && <video ref={videoRef} className="penx-round-video" muted autoPlay playsInline />}
    <span className="penx-record-dot" aria-hidden="true" />
    <span>Идёт запись</span>
    <time aria-label="Длительность записи">{formatRecordingDuration(seconds)}</time>
  </div>;
}

function attachmentStatusText(status) {
  if (status === 'sent') return 'Отправлено';
  if (status === 'uploading') return 'Отправляется';
  if (status === 'failed') return 'Ошибка отправки';
  return 'Ожидает отправки';
}

function draftFileType(file) {
  const nameParts = file.name?.split('.') || [];
  const typeParts = file.type?.split('/') || [];
  const extension = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';
  return (extension || typeParts[typeParts.length - 1] || 'файл').toUpperCase();
}

function draftFileSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  const unit = bytes < 1024 * 1024 ? 'КБ' : 'МБ';
  const value = bytes < 1024 * 1024 ? bytes / 1024 : bytes / (1024 * 1024);
  const formatted = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value);
  return `${formatted} ${unit}`;
}

function AttachmentDraftList({ items, busy, onAdd, onRemove, onCancel }) {
  return <section className="penx-attachment-draft" aria-label="Черновик вложений">
    <div className="penx-attachment-draft-list" role="list">
      {items.map(item => {
        const isImage = item.file.type.startsWith('image/');
        const isVideo = item.file.type.startsWith('video/');
        const isRoundVideo = item.file.name.toLowerCase().startsWith('round-video.');
        const status = attachmentStatusText(item.status);
        return <div className="penx-attachment-draft-item" key={item.id} role="listitem"
          aria-label={`${item.file.name}: ${status}`} data-upload-status={item.status}>
          {item.previewUrl && isImage && <img className="penx-attachment-draft-image" src={item.previewUrl} alt={item.file.name} />}
          {item.previewUrl && isVideo && <video className={isRoundVideo ? `penx-round-video penx-draft-round-video${needsRoundVideoFlip(item.file.name) ? ' penx-round-flip' : ''}` : 'penx-draft-video'}
            src={item.previewUrl} playsInline controls preload="metadata" aria-label={`Предпросмотр ${item.file.name}`} />}
          {!item.previewUrl && <span className="penx-attachment-draft-file-icon" aria-hidden="true">📄</span>}
          <div className="penx-attachment-draft-info">
            <strong>{item.file.name}</strong>
            {!item.previewUrl && <span className="penx-attachment-draft-meta">{draftFileType(item.file)} · {draftFileSize(item.file.size)}</span>}
            <span>{status}</span>
            {item.error && <span className="penx-attachment-draft-error" role="alert">{item.error}</span>}
          </div>
          {item.status !== 'sent' && <button type="button" className="penx-attachment-draft-remove"
            aria-label={`Удалить вложение ${item.file.name}`} disabled={busy} onClick={() => onRemove(item.id)}>×</button>}
        </div>;
      })}
    </div>
    <div className="penx-attachment-draft-actions">
      <button type="button" disabled={busy} onClick={onAdd}>Добавить файлы</button>
      <button type="button" aria-label="Отменить вложения" disabled={busy} onClick={onCancel}>Отменить</button>
    </div>
  </section>;
}

function AttachmentView({ attachment, active, chatId, viewed, mine, onViewed, player }) {
  if (!attachment) return null;
  if (attachment.attachmentType === 'IMAGE') return <ImageAttachmentView attachment={attachment} active={active} chatId={chatId} />;
  if (attachment.attachmentType === 'VIDEO') return <VideoAttachmentView attachment={attachment} active={active} chatId={chatId}
    viewed={viewed} mine={mine} onViewed={onViewed} player={player} />;
  return <OriginalAttachmentView attachment={attachment} active={active} chatId={chatId}
    viewed={viewed} mine={mine} onViewed={onViewed} />;
}

function ImageAttachmentView({ attachment, active, chatId }) {
  const [requestedOriginal, setRequestedOriginal] = useState(false);
  const [originalReadyUrl, setOriginalReadyUrl] = useState(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [waitingForOriginal, setWaitingForOriginal] = useState(false);
  const [failedImageUrl, setFailedImageUrl] = useState(null);
  const openWhenReady = useRef(false);
  const name = attachment.fileName || 'Фото';
  const previewSource = getImagePreviewSource(attachment);
  const autoLoadOriginal = !previewSource && canAutoLoadAttachment(attachment);
  const original = useProtectedFile(attachment.url, active && (autoLoadOriginal || requestedOriginal), chatId);
  const originalReady = Boolean(original.url && originalReadyUrl === original.url);
  const preview = useProtectedFile(previewSource, active && Boolean(previewSource) && !originalReady, chatId);
  const imageSource = previewSource ? (originalReady ? original.url : preview.url) : original.url;
  const loadError = original.error || (preview.error && !imageSource ? preview.error : null);

  useEffect(() => {
    if (!viewerOpen) return undefined;
    const closeOnEscape = event => { if (event.key === 'Escape') setViewerOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [viewerOpen]);

  function requestOriginal() {
    if (originalReady && original.url) {
      setViewerOpen(true);
      return;
    }
    openWhenReady.current = true;
    setWaitingForOriginal(true);
    if (requestedOriginal && original.error) original.retry();
    else setRequestedOriginal(true);
  }

  function decodedOriginal(event) {
    const image = event.currentTarget;
    const url = original.url;
    if (!url) return;
    Promise.resolve().then(() => image.decode?.()).then(() => {
      if (!image.isConnected) return;
      setOriginalReadyUrl(url);
      setFailedImageUrl(null);
      if (openWhenReady.current) {
        openWhenReady.current = false;
        setWaitingForOriginal(false);
        setViewerOpen(true);
      }
    }).catch(() => {
      setFailedImageUrl(url);
      setWaitingForOriginal(false);
      openWhenReady.current = false;
    });
  }

  if (!imageSource && !previewSource && !autoLoadOriginal && !requestedOriginal) {
    return <button type="button" className="penx-attachment-load" onClick={() => setRequestedOriginal(true)}>
      Загрузить {name}
    </button>;
  }

  if (!imageSource && loadError) return <div className="penx-attachment-load-error" role="alert">
    <span>{loadError}</span>
    <button type="button" onClick={() => {
      if (requestedOriginal) original.retry();
      else if (preview.error) preview.retry();
      else setRequestedOriginal(true);
    }}>Повторить загрузку изображения</button>
    {previewSource && <button type="button" onClick={() => setRequestedOriginal(true)}>Загрузить оригинал</button>}
  </div>;

  return <div className="penx-image-attachment">
    {original.url && !originalReady && <img src={original.url} alt="" aria-hidden="true" className="penx-image-decode-target"
      onLoad={decodedOriginal} onError={() => setFailedImageUrl(original.url)} />}
    {imageSource && failedImageUrl !== imageSource ? <button type="button" className="penx-image-open"
      aria-label={original.error ? `Повторить загрузку оригинала ${name}` : originalReady || previewSource ? `Открыть оригинал ${name}` : `Загрузить оригинал ${name}`}
      aria-busy={waitingForOriginal && !original.error} disabled={waitingForOriginal && !original.error} onClick={requestOriginal}>
      <ProtectedImage src={imageSource} alt={name} onError={() => setFailedImageUrl(imageSource)}
        style={{ width: '100%', maxWidth: 240, height: 'auto', borderRadius: 12, display: 'block', objectFit: 'contain' }} />
    </button> : imageSource && <span className="penx-attachment-load-error" role="alert">
      Предпросмотр недоступен. <a href={original.url || imageSource} download={name}>Скачать оригинал</a>
    </span>}
    {waitingForOriginal && !original.error && <span className="penx-image-loading">Загружается оригинал…</span>}
    {(original.error || (failedImageUrl === original.url && original.url)) && <div className="penx-attachment-load-error" role="alert">
      <span>{original.error || 'Не удалось показать оригинал'}</span>
      {original.url && <a href={original.url} download={name}>Скачать оригинал</a>}
      {!original.error && <button type="button" aria-label={`Повторить загрузку оригинала ${name}`} onClick={() => {
        setFailedImageUrl(null);
        setWaitingForOriginal(false);
        openWhenReady.current = false;
        original.retry();
      }}>Повторить загрузку оригинала</button>}
    </div>}
    {viewerOpen && original.url && <div className="penx-image-viewer" role="dialog" aria-modal="true"
      aria-label="Оригинал фото" onClick={() => setViewerOpen(false)}>
      <button type="button" className="penx-image-viewer-close" aria-label="Закрыть оригинал"
        onClick={event => { event.stopPropagation(); setViewerOpen(false); }}>×</button>
      <img src={original.url} alt={name} onClick={event => event.stopPropagation()} />
    </div>}
  </div>;
}

function usePlaybackTracker(onViewed, enabled) {
  const playback = useRef({ elapsed: 0, lastTime: null, lastWall: null, pending: false, sent: false, failed: false });
  const [saveError, setSaveError] = useState(false);

  async function save() {
    const state = playback.current;
    if (!enabled || state.pending || state.sent) return;
    state.pending = true;
    try {
      await onViewed();
      state.sent = true;
      state.failed = false;
      setSaveError(false);
    } catch {
      state.failed = true;
      setSaveError(true);
    } finally {
      state.pending = false;
    }
  }

  function playing(event) {
    playback.current.lastTime = event.currentTarget.currentTime;
    playback.current.lastWall = performance.now();
  }

  function progress(event) {
    if (!enabled) return;
    if (document.visibilityState !== 'visible') { resetClock(); return; }
    const media = event.currentTarget;
    const state = playback.current;
    const now = performance.now();
    if (!media.paused && !media.seeking && state.lastWall != null && state.lastTime != null) {
      const wall = Math.max(0, (now - state.lastWall) / 1000);
      const advanced = Math.max(0, media.currentTime - state.lastTime);
      state.elapsed += Math.min(wall, advanced);
      const threshold = Number.isFinite(media.duration) ? Math.min(1, Math.max(0.2, media.duration / 2)) : 1;
      if (state.elapsed >= threshold && !state.failed) void save();
    }
    state.lastWall = now;
    state.lastTime = media.currentTime;
  }

  function resetClock() {
    playback.current.lastTime = null;
    playback.current.lastWall = null;
  }

  return { playing, progress, resetClock, saveError, retry: save };
}

function MediaDot({ viewed, mine, kind }) {
  if (viewed) return null;
  const label = kind === 'video'
    ? (mine ? 'Не просмотрено получателем' : 'Не просмотрено')
    : (mine ? 'Не прослушано получателем' : 'Не прослушано');
  return <span className="penx-media-dot" role="img" aria-label={label} title={label} />;
}

function PendingRoundMessage({ item, onRetry, onRemove }) {
  const sending = item.status === 'uploading';
  return <div className="penx-message-row penx-message-row--mine" data-pending-round>
    <div className="penx-chat-message penx-chat-message--round penx-pending-round">
      <div className="penx-round-frame">
        {item.posterUrl
          ? <img className="penx-round-poster" src={item.posterUrl} alt="Предпросмотр видеосообщения" />
          : <video className={`penx-round-video${needsRoundVideoFlip(item.file.name) ? ' penx-round-flip' : ''}`} src={item.url} muted playsInline preload="auto" aria-label="Предпросмотр видеосообщения" />}
        {sending ? <span className="penx-pending-round-indicator" role="status" aria-label="Отправка видеосообщения">
          <span className="penx-pending-round-spinner" aria-hidden="true" />
        </span> : <button type="button" className="penx-pending-round-indicator"
          aria-label="Повторить отправку видеосообщения" title="Повторить отправку" onClick={onRetry}>↻</button>}
      </div>
      <div className="penx-round-info">
        <span>{durationLabel(item.duration)}</span>
        <time className="penx-pending-round-time">{formatTime(item.createdAt)}</time>
      </div>
      {!sending && <div className="penx-pending-round-error">
        <span role="alert">Не удалось отправить</span>
        <button type="button" aria-label="Удалить видеосообщение" onClick={onRemove}>Удалить</button>
      </div>}
    </div>
  </div>;
}

function useCompatibleMedia(source, active, chatId, enabled = true) {
  const [original, setOriginal] = useState(false);
  const eligible = enabled && /^\/api\/chats\/files\/[^/?#]+$/.test(source || '');
  const converted = useProtectedFile(eligible ? `${source}?compatible=true` : null, active && eligible && !original, chatId);
  const compatible = eligible && !original && !converted.error;
  const raw = useProtectedFile(source, active && !compatible, chatId);
  const result = compatible ? converted : raw;
  return { ...result, isCompatible: compatible, fallback: () => setOriginal(true), retryMedia: () => {
    if (eligible && !compatible) { converted.retry(); setOriginal(false); } else result.retry();
  } };
}

function OriginalMediaDownload({ source, active, chatId, name }) {
  const [requested, setRequested] = useState(false);
  const { url, error, retry } = useProtectedFile(source, active && requested, chatId);
  if (url) return <a href={url} download={name}>Скачать оригинал</a>;
  return <button type="button" onClick={() => error ? retry() : setRequested(true)} disabled={requested && !error}>
    {error ? 'Повторить загрузку оригинала' : requested ? 'Загрузка оригинала…' : 'Скачать оригинал'}
  </button>;
}

function VideoAttachmentView({ attachment, active, chatId, viewed, mine, onViewed, player }) {
  const [requested, setRequested] = useState(false);
  const [failedUrl, setFailedUrl] = useState(null);
  const [duration, setDuration] = useState(attachment.mediaDurationSeconds ?? NaN);
  const name = attachment.fileName || 'видео';
  const { url, error, retryMedia: retry, isCompatible, fallback } = useCompatibleMedia(attachment.url, active && requested, chatId);
  const roundVideo = isRoundAttachment(attachment);
  const validPoster = roundVideo && attachment.posterUrl === `${attachment.url}?poster=true`
    && /^\/api\/chats\/files\/[^/?#]+$/.test(attachment.url || '') ? attachment.posterUrl : null;
  const poster = useProtectedFile(validPoster, active && Boolean(validPoster), chatId);
  const tracker = usePlaybackTracker(onViewed, roundVideo && !mine && !viewed);
  const videoRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const expanded = player?.state?.id === player?.id;
  useEffect(() => { if (!expanded || !active) videoRef.current?.pause(); }, [expanded, active]);
  const start = () => {
    if (!videoRef.current) return;
    if (player.ref.current !== videoRef.current) player.ref.current?.pause();
    player.setRef(videoRef.current);
    player.set({ id: player.id, name: player.name, playing: true, rate: 1 });
    videoRef.current.playbackRate = 1;
    void videoRef.current.play().catch(() => { setPlaying(false); player.set(current => current?.id === player.id ? { ...current, playing: false } : current); });
  };

  if (roundVideo) return <div className="penx-round-message">
    <RoundVideoPlayer src={failedUrl === url ? null : url} poster={poster.url} expanded={expanded} playing={playing} muted={muted}
      loading={requested && !url && !error} error={Boolean(error || (url && failedUrl === url))} duration={duration} currentTime={currentTime}
      flip={needsRoundVideoFlip(attachment.fileName)} videoRef={videoRef}
      onLoad={() => { if (error || failedUrl) { setFailedUrl(null); retry(); } else setRequested(true); }}
      onTogglePlay={() => playing ? videoRef.current?.pause() : start()} onToggleMute={() => setMuted(value => !value)}
      onSeek={time => { if (videoRef.current) videoRef.current.currentTime = time; }}
      onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
      onPlaying={event => { setPlaying(true); tracker.playing(event); player.set(current => current?.id === player.id ? { ...current, playing: true } : current); }}
      onPause={() => { setPlaying(false); tracker.resetClock(); player.set(current => current?.id === player.id ? { ...current, playing: false } : current); }}
      onTimeUpdate={event => { setCurrentTime(event.currentTarget.currentTime); tracker.progress(event); }} onSeeking={tracker.resetClock}
      onEnded={() => { setPlaying(false); player.set(current => current?.id === player.id ? null : current); }}
      onError={() => { tracker.resetClock(); if (isCompatible) fallback(); else setFailedUrl(url); }} />
    <div className="penx-round-info"><span>{durationLabel(expanded ? Math.max(0, duration - currentTime) : duration)}</span><MediaDot viewed={viewed} mine={mine} kind="video" /></div>
    {failedUrl === url && url && <span className="penx-media-error" role="alert">Не удалось воспроизвести видео. <button type="button" onClick={() => { setFailedUrl(null); retry(); }}>Повторить</button></span>}
    {error && <span className="penx-media-error" role="alert">Не удалось загрузить видео.</span>}
    {tracker.saveError && <button type="button" className="penx-media-retry" onClick={tracker.retry}>Повторить сохранение просмотра</button>}
  </div>;

  if (!requested) return <button type="button" className="penx-attachment-load" onClick={() => setRequested(true)}>
    Загрузить {name}
  </button>;
  if (error) return <div className="penx-attachment-load-error" role="alert">
    <span>{error}</span>
    <button type="button" onClick={retry}>Повторить загрузку видео</button>
  </div>;
  if (!url) return <span>Загрузка видео…</span>;
  if (failedUrl === url) return <div className="penx-video-fallback">
    <span role="alert">Не удалось воспроизвести видео.</span>
    <button type="button" onClick={() => { setFailedUrl(null); retry(); }}>Повторить</button><a href={url} download={name}>Скачать {name}</a>
  </div>;

  return <video key={url} src={url} className={roundVideo ? 'penx-round-video' : 'penx-inline-video'}
    playsInline controls preload="metadata" onError={() => { if (isCompatible) fallback(); else setFailedUrl(url); }} />;
}

function OriginalAttachmentView({ attachment, active, chatId, viewed, mine, onViewed }) {
  const [requested, setRequested] = useState(false);
  const voice = isVoiceAttachment(attachment);
  const preview = !voice && canAutoLoadAttachment(attachment);
  const { url: blobUrl, error: loadError, retryMedia: retry, isCompatible, fallback } = useCompatibleMedia(attachment?.url, active && (preview || requested), chatId, voice);
  if (voice) return <CompactAudioPlayer key={blobUrl || 'loading'} src={blobUrl} initialDuration={attachment.mediaDurationSeconds ?? 0}
    requested={requested} loadError={loadError} onRequest={() => setRequested(true)} onRetry={retry}
    onPlaybackError={isCompatible ? fallback : undefined} viewed={viewed} mine={mine} onViewed={onViewed} name={attachment.fileName} />;
  if (!preview && !requested) return <button type="button" className="penx-attachment-load" onClick={() => setRequested(true)}>
    Загрузить {attachment?.fileName || 'файл'}
  </button>;
  if (loadError) return <div className="penx-attachment-load-error" role="alert">
    <span>{loadError}</span><button type="button" onClick={retry}>Повторить загрузку</button>
  </div>;
  if (!blobUrl) return <span>Загрузка вложения...</span>;
  if (attachment.attachmentType === 'AUDIO') return <CompactAudioPlayer src={blobUrl} />;
  return <a className="penx-attachment-file" href={blobUrl} target="_blank" rel="noreferrer" download={attachment.fileName}>
    📄 {attachment.fileName}
  </a>;
}

function CompactAudioPlayer({ src, initialDuration = 0, requested = true, loadError, onRequest, onRetry, onPlaybackError,
  viewed = true, mine = false, onViewed, name = 'voice-message' }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(initialDuration);
  const [current, setCurrent] = useState(0);
  const [playbackError, setPlaybackError] = useState(false);
  const tracker = usePlaybackTracker(onViewed, Boolean(onViewed) && !mine && !viewed);
  const clock = value => {
    if (!Number.isFinite(value)) return "0:00";
    const v = Math.floor(value);
    return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
  };
  return (
    <div className="penx-voice-container">
    <div style={{ display: "flex", alignItems: "center", gap: 8, width: "min(230px, 100%)", maxWidth: "100%" }}>
      {src && <audio ref={audioRef} src={src} preload="metadata"
        onLoadedMetadata={event => {
          if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration);
        }}
        onTimeUpdate={event => { setCurrent(event.currentTarget.currentTime); tracker.progress(event); }}
        onEnded={() => setPlaying(false)}
        onPlaying={tracker.playing} onSeeking={tracker.resetClock} onError={() => { if (onPlaybackError) onPlaybackError(); else setPlaybackError(true); }}
        onPause={() => { setPlaying(false); tracker.resetClock(); }} onPlay={() => setPlaying(true)} />}
      <button type="button" aria-label={!src ? (loadError ? 'Повторить загрузку голосового' : requested ? 'Загрузка голосового' : 'Загрузить голосовое') : playing ? "Пауза" : "Воспроизвести"}
        disabled={!src && requested && !loadError}
        onClick={() => {
          if (!src) { if (loadError) onRetry?.(); else onRequest?.(); return; }
          const el = audioRef.current;
          if (!el) return;
          if (el.paused) el.play().catch(() => setPlaying(false));
          else el.pause();
        }} style={{ border: 0, borderRadius: "50%", width: 35, height: 35, flexShrink: 0,
          background: "rgba(100,100,100,.2)", color: "inherit", cursor: "pointer" }}>
        {!src ? (loadError ? '↻' : '↓') : playing ? "❚❚" : "▶"}
      </button>
      <input type="range" aria-label="Позиция аудио" min="0" max={duration || 1}
        disabled={!src} step="0.1" value={current} onChange={e => {
          if (audioRef.current) audioRef.current.currentTime = Number(e.target.value);
          setCurrent(Number(e.target.value));
        }} style={{ flex: 1, width: 0, minWidth: 35 }} />
      <span style={{ fontSize: 11, whiteSpace: "nowrap" }}>{clock(current)}/{clock(duration)} <MediaDot viewed={viewed} mine={mine} kind="audio" /></span>
    </div>
    {loadError && <span role="alert" className="penx-media-error">Не удалось загрузить голосовое.</span>}
    {playbackError && src && <span role="alert" className="penx-media-error">Не удалось воспроизвести. {onRetry && <button type="button" onClick={() => { setPlaybackError(false); onRetry(); }}>Повторить</button>} <a href={src} download={name}>Скачать оригинал</a></span>}
    {tracker.saveError && <button type="button" className="penx-media-retry" onClick={tracker.retry}>Повторить сохранение прослушивания</button>}
    </div>
  );
}

export default ChatPage;




