import { useEffect, useSyncExternalStore } from "react";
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

function PersistentSections() {
  const { pathname } = useLocation();
  const isChats = pathname === "/chats";
  const isSettings = pathname === "/settings";
  const isAuthenticated = !["/", "/login", "/register", "/verify-email"].includes(pathname);

  // Разделы остаются в дереве React даже во время просмотра переписки,
  // профиля и настроек. Скрытые разделы приостанавливают опрос сервера.
  if (!isAuthenticated) return null;

  return (
    <>
      <div style={{ display: isChats ? "block" : "none", position: "fixed", inset: 0, width: "100%", height: "100dvh", overflow: "hidden", overscrollBehavior: "none" }} aria-hidden={!isChats}>
        <ChatsPage isActive={isChats} />
      </div>
      <div style={{ display: isSettings ? "block" : "none", position: "fixed", inset: 0, width: "100%", height: "100dvh", overflow: "hidden", overscrollBehavior: "none" }} aria-hidden={!isSettings}>
        <SettingsPage isActive={isSettings} />
      </div>
    </>
  );
}

function SessionContent() {
  const token = useSyncExternalStore(subscribeSession, sessionSnapshot);
  const { pathname } = useLocation();
  const isPublic = ['/', '/login', '/register', '/verify-email'].includes(pathname);
  if (!token && !isPublic) return <Navigate to="/login" replace />;
  return <div key={token || 'anonymous'}>
    <PresenceHeartbeat />
    <PersistentSections />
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
