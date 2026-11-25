import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { subscribeSession, sessionSnapshot } from './api/session';
import { useLocation } from "react-router-dom";
import { authFetch } from "./api/api";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import VerifyEmailPage from "./pages/VerifyEmailPage";
import ChatsPage from "./pages/ChatsPage";
import ChatPage from "./pages/ChatPage";
import SettingsPage from "./pages/SettingsPage";
import ProfilePage from "./pages/ProfilePage";
import ThemePage from "./pages/ThemePage";
import ChatThemePage from "./pages/ChatThemePage";
import UserProfilePage from "./pages/UserProfilePage";
import GroupInvitePage from './pages/GroupInvitePage';
import ChannelInvitePage from './pages/ChannelInvitePage';
import PublicChannelPage from './pages/PublicChannelPage';
import EdgeBackNavigation from './components/EdgeBackNavigation';

function PresenceHeartbeat() {
  const location = useLocation();
  const authenticatedRoute = !["/", "/login", "/register", "/verify-email"].includes(location.pathname);

  useEffect(() => {
    if (!authenticatedRoute || !localStorage.getItem("authToken")) return;
    let busy = false;
    let disposed = false;
    const controller = new AbortController();

    async function beat() {
      if (disposed || busy || document.visibilityState !== "visible") return;
      if (!localStorage.getItem("authToken")) return;
      busy = true;
      try {
        await authFetch("/api/presence/heartbeat", {
          method: "POST",
          signal: controller.signal,
        });
      } catch {
        // После потери соединения следующий интервал повторит попытку.
      } finally {
        busy = false;
      }
    }

    beat();
    const timer = window.setInterval(beat, 20000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [authenticatedRoute]);
  return null;
}

function AppShell() {
  const shellRef = useRef(null);
  const { pathname } = useLocation();
  const routeChatId = pathname.match(/^\/chats\/(\d+)$/)?.[1] || null;
  const [selectedChat, setSelectedChat] = useState(routeChatId);
  if (routeChatId && selectedChat !== routeChatId) setSelectedChat(routeChatId);
  const chatId = routeChatId || selectedChat;
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 850px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 850px)');
    const update = () => setDesktop(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const showChats = pathname === '/chats' || Boolean(routeChatId && desktop);
  const showSettings = pathname === '/settings';
  const showChat = Boolean(chatId && (desktop || routeChatId));
  useLayoutEffect(() => {
    if (desktop || !routeChatId) return;
    const body = document.body;
    const html = document.documentElement;
    const properties = ['position', 'inset', 'width', 'height', 'overflow', 'overscroll-behavior'];
    const savedBody = properties.map(property => [property, body.style.getPropertyValue(property)]);
    const savedHtml = properties.map(property => [property, html.style.getPropertyValue(property)]);
    body.style.position = 'fixed';
    body.style.inset = '0';
    body.style.width = '100%';
    body.style.height = '100%';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    html.style.position = 'fixed';
    html.style.inset = '0';
    html.style.width = '100%';
    html.style.height = '100%';
    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    return () => {
      for (const [property, value] of savedBody) value ? body.style.setProperty(property, value) : body.style.removeProperty(property);
      for (const [property, value] of savedHtml) value ? html.style.setProperty(property, value) : html.style.removeProperty(property);
    };
  }, [desktop, routeChatId]);
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const viewport = window.visualViewport;
    if (!shell || !viewport || desktop || !routeChatId) return;
    const originalStyle = shell.style.cssText;
    let baseline = viewport.height;
    const update = () => {
      if (viewport.scale !== 1) return;
      const focused = shell.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || '');
      if (!focused) baseline = viewport.height;
      shell.classList.toggle('penx-keyboard-open', focused && baseline - viewport.height > 100);
      shell.style.top = `${viewport.offsetTop}px`;
      shell.style.left = `${viewport.offsetLeft}px`;
      shell.style.width = `${viewport.width}px`;
      shell.style.height = `${viewport.height}px`;
      shell.style.right = 'auto';
      shell.style.bottom = 'auto';
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
      shell.classList.remove('penx-keyboard-open');
      shell.style.cssText = originalStyle;
    };
  }, [desktop, routeChatId]);
  return <div ref={shellRef} style={{ display: 'flex', position: 'fixed', inset: 0, height: '100dvh', overflow: 'hidden' }}>
    <EdgeBackNavigation />
    <PresenceHeartbeat />
    <div style={{ width: desktop ? 420 : '100%', flexShrink: 0, minWidth: 0, display: desktop || !routeChatId ? 'block' : 'none', height: '100%' }}>
      <div style={{ display: showChats ? 'block' : 'none', height: '100%' }}><ChatsPage isActive={showChats} /></div>
      <div style={{ display: showSettings ? 'block' : 'none', height: '100%' }}><SettingsPage isActive={showSettings} shell /></div>
      <Routes>
        <Route path='/profile' element={<ProfilePage />} />
        <Route path='/theme' element={<ThemePage />} />
        <Route path='/chat-theme' element={<ChatThemePage />} />
        <Route path='/users/:userId' element={<UserProfilePage />} />
        <Route path='*' element={null} />
      </Routes>
    </div>
    <div style={{ display: desktop || showChat ? 'block' : 'none', flex: 1, minWidth: 0, height: '100%' }}>
      {chatId ? <ChatPage key={chatId} embedded={desktop} embeddedChatId={chatId} isActive={showChat} /> :
        <div style={{ height: '100%', display: 'grid', placeItems: 'center', background: '#071631', color: '#9ca3af' }}>Выберите переписку</div>}
    </div>
  </div>;
}

function SessionContent() {
  const token = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const { pathname } = useLocation();
  if (/^\/invite\/[A-Za-z0-9_-]+$/.test(pathname)) return <Routes><Route path="/invite/:token" element={<GroupInvitePage authenticated={Boolean(token)} />} /></Routes>;
  if (/^\/channel-invite\/[A-Za-z0-9_-]+$/.test(pathname)) return <Routes><Route path="/channel-invite/:token" element={<ChannelInvitePage authenticated={Boolean(token)} />} /></Routes>;
  if (/^\/channel\/[A-Za-z0-9_-]+$/.test(pathname)) return <Routes><Route path="/channel/:slug" element={<PublicChannelPage authenticated={Boolean(token)} />} /></Routes>;
  const isPublic = ['/', '/login', '/register', '/verify-email'].includes(pathname);
  if (!token && !isPublic) return <Navigate to="/login" replace />;
  if (!isPublic) return <AppShell key={token} />;
  return <div>
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/chats" element={null} />
      <Route path="/settings" element={null} />
      <Route path="/chats/:chatId" element={<ChatPage />} />
      <Route path="/profile" element={<ProfilePage />} />
      <Route path="/theme" element={<ThemePage />} />
      <Route path="/chat-theme" element={<ChatThemePage />} />
      <Route path="/users/:userId" element={<UserProfilePage />} />
    </Routes>
  </div>;
}

function App() {
  useEffect(() => {
    const oldHtmlOverflow = document.documentElement.style.overflow;
    const oldBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = oldHtmlOverflow; document.body.style.overflow = oldBodyOverflow; };
  }, []);
  return (
    <BrowserRouter>
      <SessionContent />
    </BrowserRouter>
  );
}

export default App;
