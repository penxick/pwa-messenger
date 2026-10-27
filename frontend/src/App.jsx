import { useEffect, useState, useSyncExternalStore } from "react";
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
  return <div style={{ display: 'flex', position: 'fixed', inset: 0, height: '100dvh', overflow: 'hidden' }}>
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
