import { isProtectedAvatarSource } from './mediaPolicy.js';

import { sessionSignal, endSession } from './session.js';

const API_BASE_URL = "";

// Максимальное время ожидания ответа сервера
const REQUEST_TIMEOUT = 25000;

// Выполнение запросов с JWT-токеном
export async function authFetch(url, options = {}) {
  const token = localStorage.getItem("authToken");
  const headers = {
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const signal = AbortSignal.any([sessionSignal(), ...(options.signal ? [options.signal] : [])]);
  const response = await fetch(url, {
    ...options,
    headers,
    signal,
  });
  if (signal.aborted || token !== localStorage.getItem('authToken')) throw new DOMException('Session changed', 'AbortError');
  if (response.status === 401 && token) endSession();
  return response;
}

// Общая функция API-запросов
export async function request(url, options = {}) {
  const {
    signal: externalSignal,
    timeout = REQUEST_TIMEOUT,
    ...fetchOptions
  } = options;

  const controller = new AbortController();
  const requestSession = sessionSignal();

  const onAbort = () => controller.abort();

  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener("abort", onAbort, {
      once: true,
    });
  }

  const timer = setTimeout(() => {
    controller.abort();
  }, timeout);

  try {
    const response = await authFetch(
      `${API_BASE_URL}${url}`,
      {
        ...fetchOptions,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(fetchOptions.headers || {}),
        },
      }
    );

    const contentType =
      response.headers.get("content-type") || "";

    let data;

    if (response.status === 204) {
      data = null;
    } else if (contentType.includes("application/json")) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    if (requestSession.aborted || controller.signal.aborted) {
      throw new DOMException('Request or session changed', 'AbortError');
    }

    if (!response.ok) {
      const message =
        typeof data === "string"
          ? data
          : data?.message ||
            data?.error ||
            "Ошибка запроса";

      const error = new Error(message);

      if (data && typeof data === "object") {
        error.code = data.code;
        error.userId = data.userId;
        error.email = data.email;
      }

      error.status = response.status;
      if (response.status === 429) {
        const retryAfter = response.headers.get('Retry-After');
        const seconds = Number(retryAfter);
        const delay = retryAfter && Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
        error.retryAfterMs = Number.isFinite(delay) ? Math.max(1000, Math.min(delay, 60000)) : 2000;
      }

      throw error;
    }

    return data;
  } catch (error) {
    if (
      error.name === "AbortError" &&
      !externalSignal?.aborted &&
      !requestSession.aborted
    ) {
      throw new Error(
        "Сервер слишком долго отвечает. Попробуйте ещё раз."
      );
    }

    throw error;
  } finally {
    clearTimeout(timer);

    externalSignal?.removeEventListener(
      "abort",
      onAbort
    );
  }
}

// Регистрация пользователя
export async function registerUser(payload) {
  return request("/api/users/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Авторизация пользователя
export async function loginUser(payload) {
  return request("/api/users/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Подтверждение электронной почты
export async function verifyEmail(payload) {
  return request("/api/email/verify", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Получение списка чатов пользователя
export async function getUserChats(userId, options = {}) {
  return request(
    `/api/chats/user/${userId}?compact=true`,
    options
  );
}

// Информация об одном чате, доступна также до первого сообщения.
export async function getChatInfo(chatId, options = {}) {
  return request(`/api/chats/${encodeURIComponent(chatId)}?compact=true`, options);
}

// Получение сообщений чата
export async function getChatMessages(chatId, options = {}) {
  return request(
    `/api/chats/${chatId}/messages`,
    options
  );
}

export function getMessagePage(chatId, params = {}, options = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value != null));
  return request(`/api/chats/${encodeURIComponent(chatId)}/messages/page?${query}`, options);
}

// Отправка текстового сообщения
export async function sendMessage(payload) {
  return request("/api/chats/messages", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Загрузка фото, видео, файлов и голосовых сообщений
export async function uploadAttachment(
  chatId,
  senderId,
  file,
  replyToMessageId,
  media = {}
) {
  // Reject oversized files before sending them to the server.
  const mib = 1024 * 1024;
  const mime = (file?.type || "").toLowerCase();
  const name = (file?.name || "").toLowerCase();
  const hasExt = (...extensions) => extensions.some((ext) => name.endsWith(ext));
  let limitMb = 90;
  if (mime.startsWith("image/") || hasExt(".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".heif", ".avif", ".bmp")) {
    limitMb = 20;
  } else if (mime.startsWith("audio/") || hasExt(".mp3", ".wav", ".m4a", ".ogg", ".opus", ".aac", ".flac") || (name.startsWith("voice-message.") && name.endsWith(".webm"))) {
    limitMb = 25;
  } else if (mime.startsWith("video/") || hasExt(".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v")) {
    limitMb = 90;
  }
  if (!file || typeof file.size !== "number") {
    throw new Error("Выберите файл");
  }
  if (file.size > limitMb * mib) {
    throw new Error(`Файл слишком большой. Максимум для этого типа: ${limitMb} МБ`);
  }

  const formData = new FormData();

  formData.append("senderId", String(senderId));
  formData.append("file", file);
    if (media.poster) formData.append("poster", media.poster, "poster.jpg");
    if (media.duration) formData.append("mediaDurationSeconds", String(media.duration));
    if (media.trim) {
      formData.append('trimStart', String(media.trim.start));
      formData.append('trimEnd', String(media.trim.end));
    }
  if (replyToMessageId != null) formData.append("replyToMessageId", String(replyToMessageId));

  const uploadSession = sessionSignal();
  const response = await authFetch(
    `${API_BASE_URL}/api/chats/${chatId}/attachments`,
    {
      method: "POST",
      body: formData,
    }
  );

  if (uploadSession.aborted) throw new DOMException('Session changed', 'AbortError');
  if (response.status === 413) {
    throw new Error(`Вложение превышает допустимый размер. Выберите файл меньшего размера (до ${limitMb} МБ для этого типа).`);
  }

  const contentType =
    response.headers.get("content-type") || "";

  let data;

  if (contentType.includes("application/json")) {
    data = await response.json();
  } else {
    data = await response.text();
  }

  if (uploadSession.aborted) throw new DOMException('Session changed', 'AbortError');

  if (!response.ok) {
    const message =
      typeof data === "string"
        ? data
        : data?.message ||
          data?.error ||
          "Не удалось загрузить файл";

    throw new Error(message);
  }

  return data;
}

// Поиск пользователя по публичному ID
export async function findUserByPublicId(publicId) {
  return request(
    `/api/users/public/${encodeURIComponent(publicId)}`
  );
}

// Открытие личного чата
export async function openPrivateChat(payload) {
  return request("/api/chats/private/open", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Повторная отправка кода подтверждения почты
export async function resendVerificationCode(userId) {
  return request("/api/email/resend", {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
}

// Загрузка защищённого вложения
export async function downloadProtectedFile(url, options = {}) {
  if (
    typeof url !== "string" ||
    !url.startsWith("/api/chats/files/")
  ) {
    throw new Error("Недопустимая ссылка на файл");
  }

  return downloadProtectedBlob(url, options);
}

export async function downloadProtectedAvatar(url, options = {}) {
  if (!isProtectedAvatarSource(url)) throw new Error('Invalid avatar URL');
  return downloadProtectedBlob(url, options);
}

async function downloadProtectedBlob(url, options) {
  const downloadSession = sessionSignal();
  const response = await authFetch(url, options);

  if (!response.ok) {
    throw new Error(
      `Ошибка загрузки вложения: ${response.status}`
    );
  }

  const blob = await response.blob();
  if (downloadSession.aborted || options.signal?.aborted) throw new DOMException('Request or session changed', 'AbortError');
  return blob;
}

// Read receipt: persisted separately for each user and chat.
export async function markChatRead(chatId, messageId) {
  return request(`/api/chats/${chatId}/read/${messageId}`, { method: "POST" });
}

export async function setChatPinned(chatId, pinned) {
  return request(`/api/chats/${chatId}/pin`, {
    method: "PUT",
    body: JSON.stringify({ pinned }),
  });
}

// Удаление личного диалога: только у себя либо у обоих участников.
export async function deleteChat(chatId, forEveryone = false) {
  return request(`/api/chats/${encodeURIComponent(chatId)}?forEveryone=${Boolean(forEveryone)}`, { method: "DELETE" });
}

// Поиск пользователей по началу Public ID, без учёта регистра на сервере.
export async function searchUsersByPublicId(query, requesterId, options = {}) {
  const params = new URLSearchParams({
    query: String(query ?? "").trim(),
    requesterId: String(requesterId),
    compact: 'true',
  });
  return request(`/api/users/search?${params.toString()}`, options);
}

// Отключает или включает push-уведомления только для одной переписки.
export async function setChatNotificationsMuted(chatId, muted) {
  return request(`/api/chats/${chatId}/mute`, {
    method: "PUT",
    body: JSON.stringify({ muted }),
  });
}
