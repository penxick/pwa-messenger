import { useLocation, useNavigate } from "react-router-dom";
import "../PenxRedesign.css";

function BottomNav({ palette }) {
  const navigate = useNavigate();
  const location = useLocation();

  const isChats = location.pathname.startsWith("/chats");
  const isSettings =
    location.pathname.startsWith("/settings") ||
    location.pathname.startsWith("/profile") ||
    location.pathname.startsWith("/theme");

  const itemStyle = (active) => ({
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    border: "none",
    background: "transparent",
    color: active ? palette.accent : palette.text,
    fontSize: 15,
    fontWeight: active ? 700 : 500,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "0.2s ease",
  });

  return (
    <nav
      className="penx-bottom-nav" aria-label="Основные разделы"
      style={{
        width: "100%",
        flexShrink: 0,
        borderTop: `1px solid ${palette.border}`,
        background: palette.navBg || palette.panelBg || palette.headerBg,
        boxSizing: "border-box",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <div
        style={{
          width: "100%",
          display: "flex",
          alignItems: "stretch",
          justifyContent: "stretch",
        }}
      >
        <button type="button" aria-current={isChats ? 'page' : undefined} onClick={() => navigate("/chats", { replace: true })} style={itemStyle(isChats)}>
          Чаты
        </button>

        <button
          type="button" aria-current={isSettings ? 'page' : undefined} onClick={() => navigate("/settings", { replace: true })}
          style={itemStyle(isSettings)}
        >
          Настройки
        </button>
      </div>
    </nav>
  );
}

export default BottomNav;
