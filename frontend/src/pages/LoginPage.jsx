
import { useState } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { loginUser } from "../api/api";
import { startSession } from "../api/session";

function LoginPage() {
  const [publicId, setPublicId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [verification, setVerification] = useState(null);
  const [loading, setLoading] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();

  async function handleSubmit(e) {
    e.preventDefault();

    if (loading) return;

    setError("");
    setVerification(null);
    setLoading(true);

    try {
      const { user, token } = await loginUser({
        publicId: publicId.trim(),
        password,
      });

      startSession(user, token);

      const destination = location.state?.returnTo;
      navigate(typeof destination === 'string' && /^\/(?:invite|channel-invite|channel)\/[A-Za-z0-9_-]+$/.test(destination) ? destination : '/chats', { replace: true });
    } catch (err) {
      setError(err.message || "Не удалось войти в аккаунт");

      if (
        err.code === "EMAIL_NOT_VERIFIED" &&
        err.userId != null
      ) {
        setVerification({
          userId: err.userId,
          email: err.email,
        });
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={pageStyle}>
      <form onSubmit={handleSubmit} style={cardStyle}>
        <h2 style={titleStyle}>Вход</h2>

        <input
          type="text"
          placeholder="Public ID"
          value={publicId}
          onChange={(e) => setPublicId(e.target.value)}
          autoComplete="username"
          required
          disabled={loading}
          style={inputStyle}
        />

        <input
          type="password"
          placeholder="Пароль"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
          disabled={loading}
          style={inputStyle}
        />

        <button
          type="submit"
          disabled={loading}
          style={{
            ...buttonStyle,
            opacity: loading ? 0.75 : 1,
            cursor: loading ? "wait" : "pointer",
          }}
        >
          {loading ? "Выполняется вход..." : "Войти"}
        </button>

        {error && (
          <p style={errorStyle} role="alert">
            {error}
          </p>
        )}

        {verification && (
          <button
            type="button"
            style={buttonStyle}
            onClick={() =>
              navigate("/verify-email", {
                state: verification,
              })
            }
          >
            Подтвердить почту
          </button>
        )}

        <div style={registrationBlockStyle}>
          <span style={registrationTextStyle}>
            Нет аккаунта?
          </span>

          <Link to="/register" style={registrationLinkStyle}>
            Регистрация
            <span aria-hidden="true"> →</span>
          </Link>
        </div>
      </form>
    </div>
  );
}

const pageStyle = {
  minHeight: "100dvh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#f3f5fb",
  padding: 12,
  boxSizing: "border-box",
};

const cardStyle = {
  width: "100%",
  maxWidth: 400,
  background: "#ffffff",
  padding: 30,
  borderRadius: 20,
  boxShadow: "0 4px 20px rgba(0,0,0,0.08)",
  display: "flex",
  flexDirection: "column",
  gap: 14,
  boxSizing: "border-box",
};

const titleStyle = {
  margin: "12px 0 18px",
  fontSize: 28,
  fontWeight: 700,
  color: "#111827",
};

const inputStyle = {
  width: "100%",
  padding: "14px 15px",
  borderRadius: 12,
  border: "1px solid #cccccc",
  background: "#ffffff",
  color: "#111827",
  fontSize: 16,
  outlineColor: "#2563eb",
  boxSizing: "border-box",
};

const buttonStyle = {
  width: "100%",
  padding: "14px",
  borderRadius: 12,
  border: "none",
  background: "#2563eb",
  color: "#ffffff",
  fontSize: 16,
  fontWeight: 600,
  cursor: "pointer",
};

const errorStyle = {
  color: "#dc2626",
  fontSize: 14,
  lineHeight: 1.5,
  margin: "2px 0",
};

const registrationBlockStyle = {
  marginTop: 18,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexWrap: "wrap",
  gap: 7,
};

const registrationTextStyle = {
  color: "#111827",
  fontSize: 16,
};

const registrationLinkStyle = {
  color: "#2563eb",
  fontSize: 16,
  fontWeight: 700,
  textDecoration: "underline",
  textUnderlineOffset: 4,
  cursor: "pointer",
  padding: "5px 2px",
};

export default LoginPage;
