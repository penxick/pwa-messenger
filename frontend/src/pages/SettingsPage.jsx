import { authFetch, getUserChats } from "../api/api";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import ProfilePage from "./ProfilePage";
import ThemePage from "./ThemePage";
import ChatThemePage from "./ChatThemePage";
import ChatPage from "./ChatPage";
import BottomNav from "../components/ui/BottomNav";
import PushSettings from "../components/ui/PushSettings";
import { endSession } from '../api/session';
import { disablePush } from '../api/push';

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


// Глобальный тонкий скроллбар. Стили сохраняются при переходах между страницами.
function applyScrollbarTheme(settings) {
  const mode = settings?.mode || "black";
  const customColor = settings?.customColor || "#e8b8ff";
  const root = document.documentElement;
  const tones = {
    black: ["rgba(156,163,175,0.38)", "rgba(156,163,175,0.7)"],
    gray: ["rgba(230,235,245,0.4)", "rgba(230,235,245,0.72)"],
    white: ["rgba(85,95,110,0.42)", "rgba(85,95,110,0.7)"],
  };
  // Цвет пользовательской темы берём из appTheme, а не устанавливаем постоянный фиолетовый.
  const safeCustom = /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(customColor)
    ? customColor
    : "#e8b8ff";
  const [normal, hover] = tones[mode] || [
    `color-mix(in srgb, ${safeCustom} 55%, white)`,
    `color-mix(in srgb, ${safeCustom} 80%, white)`,
  ];
  root.style.setProperty("--scrollbar-thumb", normal);
  root.style.setProperty("--scrollbar-thumb-hover", hover);
  root.style.colorScheme = mode === "white" ? "light" : "dark";

  if (!document.getElementById("penx-themed-scrollbars")) {
    const style = document.createElement("style");
    style.id = "penx-themed-scrollbars";
    style.textContent = `
      * { scrollbar-width: thin; scrollbar-color: var(--scrollbar-thumb) transparent; }
      ::-webkit-scrollbar { width: 5px; height: 5px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 999px; }
      ::-webkit-scrollbar-thumb:hover { background: var(--scrollbar-thumb-hover); }
      ::-webkit-scrollbar-corner { background: transparent; }
    `;
    document.head.appendChild(style);
  }
}

function buildPalette(mode, customColor = "#e8b8ff") {
  if (mode === "white") {
    return {
      pageBg: "#f3f4f6",
      headerBg: "#ffffff",
      cardBg: "#e5e7eb",
      text: "#111827",
      muted: "#6b7280",
      border: "#d1d5db",
      navBg: "#ffffff",
      accent: "#a100ff",
      logoutBg: "#d9dde5",
    };
  }

  if (mode === "gray") {
    return {
      pageBg: "#586477",
      headerBg: "#526072",
      cardBg: "#465466",
      text: "#ffffff",
      muted: "#d1d5db",
      border: "#718096",
      navBg: "#465466",
      accent: "#b14cff",
      logoutBg: "#35445a",
    };
  }

  if (mode === "custom") {
    return {
      pageBg: customColor,
      headerBg: "rgba(255,255,255,0.10)",
      cardBg: "rgba(0,0,0,0.14)",
      text: "#ffffff",
      muted: "rgba(255,255,255,0.8)",
      border: "rgba(255,255,255,0.22)",
      navBg: "rgba(0,0,0,0.18)",
      accent: "#a100ff",
      logoutBg: "rgba(0,0,0,0.18)",
    };
  }

  return {
    pageBg: "#071631",
    headerBg: "#081a38",
    cardBg: "#091b39",
    text: "#ffffff",
    muted: "#9ca3af",
    border: "#13294d",
    navBg: "#061126",
    accent: "#a100ff",
    logoutBg: "#1b2d4d",
  };
}

function useDesktopLayout() {
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 850px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 850px)");
    const update = () => setDesktop(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return desktop;
}

function SettingsPage({ isActive = true }) {
  const navigate = useNavigate();
  const desktop = useDesktopLayout();
  const [chatList, setChatList] = useState([]);
  const [settingsSection, setSettingsSection] = useState("menu");
  const [selectedChatId, setSelectedChatId] = useState(null);
  const [chatError, setChatError] = useState("");
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearch, setChatSearch] = useState("");
  const storedUser = JSON.parse(localStorage.getItem("user") || "null");

  const [themeSettings, setThemeSettings] = useState(getSavedThemeSettings());
  const palette = useMemo(
    () => buildPalette(themeSettings.mode, themeSettings.customColor),
    [themeSettings]
  );

  // Синхронизируем оформление при возвращении из страницы выбора темы,
  // переключении вкладок и при обновлении настроек из другой вкладки.
  useEffect(() => {
    const refreshTheme = () => {
      const next = getSavedThemeSettings();
      applyScrollbarTheme(next);
      setThemeSettings(previous =>
        previous.mode === next.mode && previous.customColor === next.customColor
          ? previous : next
      );
    };
    queueMicrotask(refreshTheme);
    window.addEventListener("storage", refreshTheme);
    window.addEventListener("focus", refreshTheme);
    window.addEventListener("pageshow", refreshTheme);
    window.addEventListener("penx-theme-change", refreshTheme);
    return () => {
      window.removeEventListener("storage", refreshTheme);
      window.removeEventListener("focus", refreshTheme);
      window.removeEventListener("pageshow", refreshTheme);
      window.removeEventListener("penx-theme-change", refreshTheme);
    };
  }, []);

  const [profile, setProfile] = useState(null);

  useEffect(() => {
    document.body.style.margin = "0";
    document.body.style.background = palette.pageBg;
    document.body.style.color = palette.text;
    document.body.style.fontFamily =
      "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  }, [palette]);

  const userId = storedUser?.id;

  useEffect(() => {
    if (!isActive) return;
    if (!userId) {
      navigate("/login");
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function fetchProfile() {
      try {
        const response = await authFetch(`/api/users/${userId}/profile`, {
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data?.message || "Не удалось загрузить профиль");
        }
        if (active) setProfile(data);
      } catch (err) {
        if (active && err.name !== "AbortError") console.error(err);
      }
    }

    fetchProfile();
    return () => {
      active = false;
      controller.abort();
    };
  }, [userId, navigate, isActive]);

  useEffect(() => {
    if (!isActive || !desktop || !userId) return;
    const controller = new AbortController();
    let active = true;
    getUserChats(userId, { signal: controller.signal })
      .then((list) => {
        if (!active) return;
        const valid = Array.isArray(list) ? list : [];
        setChatList(valid);
        setSelectedChatId((current) =>
          valid.some((chat) => String(chat.chatId) === String(current))
            ? current
            : (valid[0]?.chatId ?? null)
        );
      })
      .catch((error) => {
        if (active && error.name !== "AbortError") {
          setChatError(error.message || "Не удалось загрузить чаты");
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [desktop, userId, isActive]);

  const filteredChatList = useMemo(() => {
    const words = chatSearch.trim().toLocaleLowerCase();
    if (!words) return chatList;
    return chatList.filter((chat) => {
      const name = chat.otherUser?.username || "";
      const publicId = chat.otherUser?.publicId || "";
      return `${name} ${publicId}`.toLocaleLowerCase().includes(words);
    });
  }, [chatList, chatSearch]);

  async function handleLogout() {
    try { await disablePush(); }
    catch { /* Local logout must also work offline; browser unsubscribe is attempted in finally. */ }
    finally { endSession(); navigate("/login", { replace: true }); }
  }

  const username = profile?.username || storedUser?.username || "Пользователь";
  const publicId = profile?.publicId || storedUser?.publicId || "publicid";
  const avatarUrl = profile?.avatarUrl || "";
  const avatarLetter = username?.charAt(0)?.toUpperCase() || "P";

  return (
    <div
      style={{
        height: "100dvh",
        background: palette.pageBg,
        display: "flex",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {settingsSection !== "menu" && desktop ? (
        <div style={{ width: 420, height: "100dvh", flexShrink: 0, minWidth: 0, overflow: "hidden", borderRight: `1px solid ${palette.border}` }}>
          {settingsSection === "profile" && <ProfilePage embedded onBack={() => setSettingsSection("menu")} />}
          {settingsSection === "theme" && <ThemePage embedded onBack={() => setSettingsSection("menu")} />}
          {settingsSection === "chat-theme" && <ChatThemePage embedded onBack={() => setSettingsSection("menu")} />}
        </div>
      ) : <div
        style={{
          width: desktop ? 420 : "100%",
          minWidth: 0,
          maxWidth: desktop ? 420 : "100%",
          flexShrink: 0,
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "22px 18px",
            borderBottom: `1px solid ${palette.border}`,
            background: palette.headerBg,
            flexShrink: 0,
          }}
        >
          <button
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
          </button>

          <div style={{ fontSize: 18, fontWeight: 700 }}>Настройки</div>
        </div>

        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: 16,
            paddingBottom: 90,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              marginBottom: 18,
            }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt="avatar"
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: "50%",
                  objectFit: "cover",
                  flexShrink: 0,
                }}
              />
            ) : (
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: "50%",
                  background: "linear-gradient(180deg, #c35bff 0%, #8c14ff 100%)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: 28,
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {avatarLetter}
              </div>
            )}

            <div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{username}</div>
              <div style={{ fontSize: 15, color: palette.muted }}>@{publicId}</div>
            </div>
          </div>

          <MenuButton palette={palette} onClick={() => desktop ? setSettingsSection("profile") : navigate("/profile")}>
            Профиль
          </MenuButton>

          <MenuButton palette={palette} onClick={() => desktop ? setSettingsSection("theme") : navigate("/theme")}>
            Тема
          </MenuButton>

          <MenuButton palette={palette} onClick={() => desktop ? setSettingsSection("chat-theme") : navigate("/chat-theme")}>
            Тема чатов
          </MenuButton>

          <PushSettings palette={palette} />

          <button
            onClick={handleLogout}
            style={{
              width: "100%",
              marginTop: 12,
              minHeight: 56,
              background: palette.logoutBg,
              border: "none",
              borderRadius: 14,
              color: "#ff4b4b",
              display: "flex",
              alignItems: "center",
              padding: "0 18px",
              fontSize: 20,
              cursor: "pointer",
            }}
          >
            Выйти
          </button>
        </div>

        <BottomNav palette={palette} />
      </div>}
      {desktop && (
        <div style={{ flex: 1, minWidth: 0, height: "100dvh", display: "flex", flexDirection: "column", background: palette.pageBg }}>
          <div style={{ padding: "10px 16px", minHeight: 52, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 12, borderBottom: `1px solid ${palette.border}`, color: palette.text, background: palette.headerBg, flexShrink: 0 }}>
            <strong style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {chatList.find(chat => String(chat.chatId) === String(selectedChatId))?.otherUser?.username || "Переписка"}
            </strong>
            <button
              type="button"
              aria-label="Найти чат"
              title="Найти чат"
              onClick={() => { setChatSearchOpen((value) => !value); setChatSearch(""); }}
              style={{ cursor: "pointer", border: "none", background: "transparent", color: palette.text, padding: 6, fontSize: 22 }}
            >⌕</button>
          </div>
          {chatSearchOpen && (
            <div style={{ position: "relative", zIndex: 5, flexShrink: 0 }}>
              <div style={{ position: "absolute", top: 0, right: 8, width: "min(380px, calc(100% - 16px))", background: palette.headerBg, border: `1px solid ${palette.border}`, borderRadius: 12, padding: 12, boxShadow: "0 12px 30px rgba(0,0,0,.3)", boxSizing: "border-box" }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    aria-label="Поиск по перепискам"
                    autoFocus
                    placeholder="Имя или Public ID"
                    value={chatSearch}
                    onChange={(event) => setChatSearch(event.target.value)}
                    style={{ width: "100%", minWidth: 0, padding: "10px 12px", fontSize: 16, background: palette.cardBg, color: palette.text, border: `1px solid ${palette.border}`, borderRadius: 8 }}
                  />
                  <button type="button" aria-label="Закрыть поиск" onClick={() => setChatSearchOpen(false)} style={{ border: "none", background: "transparent", color: palette.text, cursor: "pointer", fontSize: 20 }}>×</button>
                </div>
                <div style={{ maxHeight: 280, overflowY: "auto", marginTop: 8 }}>
                  {filteredChatList.map((chat) => (
                    <button
                      type="button"
                      key={chat.chatId}
                      onClick={() => { setSelectedChatId(chat.chatId); setChatSearchOpen(false); setChatSearch(""); }}
                      style={{ display: "block", width: "100%", padding: "10px 12px", background: String(chat.chatId) === String(selectedChatId) ? palette.cardBg : "transparent", color: palette.text, border: "none", borderRadius: 8, cursor: "pointer", textAlign: "left", fontSize: 16 }}
                    >
                      {chat.otherUser?.username || `Чат ${chat.chatId}`}
                      <span style={{ color: palette.muted, paddingLeft: 8, fontSize: 12 }}>@{chat.otherUser?.publicId || ""}</span>
                    </button>
                  ))}
                  {filteredChatList.length === 0 && <p style={{ color: palette.muted, padding: 8 }}>Переписки не найдены</p>}
                </div>
              </div>
            </div>
          )}
          {chatError && <p style={{ margin: 16, color: "#ff5b5b" }}>{chatError}</p>}
          {selectedChatId ? (
            <div className="settings-embedded-chat" style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
              <ChatPage key={selectedChatId} embedded embeddedChatId={selectedChatId} isActive={isActive} />
            </div>
          ) : (
            <div style={{ flex: 1, display: "grid", placeItems: "center", color: palette.muted }}>
              {chatError || "Нет доступных переписок"}
            </div>
          )}
        </div>
      )}
      <style>{`.settings-embedded-chat > div, .settings-embedded-chat > div > div { height: 100% !important; }`}</style>
    </div>
  );
}

function MenuButton({ children, onClick, palette }) {
  return (
    <button
      onClick={onClick}
      style={{
        width: "100%",
        minHeight: 56,
        background: palette.cardBg,
        border: `1px solid ${palette.border}`,
        borderRadius: 14,
        color: palette.text,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 18px",
        fontSize: 18,
        cursor: "pointer",
        marginBottom: 12,
      }}
    >
      <span>{children}</span>
      <span style={{ color: palette.muted, fontSize: 24 }}>›</span>
    </button>
  );
}

export default SettingsPage;
