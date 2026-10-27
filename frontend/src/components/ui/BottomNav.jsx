import { useLocation, useNavigate } from "react-router-dom";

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
    minHeight: 72,
    border: "none",
    background: "transparent",
    color: active ? palette.accent : palette.text,
    fontSize: 18,
    fontWeight: active ? 700 : 500,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "0.2s ease",
  });

  return (
    <div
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
        <button onClick={() => navigate("/chats", { replace: true })} style={itemStyle(isChats)}>
          Чаты
        </button>

        <button
          onClick={() => navigate("/settings", { replace: true })}
          style={itemStyle(isSettings)}
        >
          Настройки
        </button>
      </div>
    </div>
  );
}

export default BottomNav;