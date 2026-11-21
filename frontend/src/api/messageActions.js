import { request } from './api.js';

const chatPath = chatId => `/api/chats/${encodeURIComponent(chatId)}`;
const body = (method, payload) => ({ method, body: JSON.stringify(payload) });

export const editMessage = (chatId, id, text, version) =>
  request(`${chatPath(chatId)}/messages/${encodeURIComponent(id)}`, body('PATCH', { text, version }));

export const deleteMessages = (chatId, ids, forEveryone) =>
  request(`${chatPath(chatId)}/messages/delete`, body('POST', { ids, forEveryone }));

export const pinMessage = (chatId, messageId) =>
  request(`${chatPath(chatId)}/pinned-message`, body('PUT', { messageId }));

export const forwardMessages = (chatId, destinationChatId, ids, clientRequestId, hideAuthor) =>
  request(`${chatPath(chatId)}/messages/forward`, body('POST', { destinationChatId, ids, clientRequestId, hideAuthor }));

export const aroundMessage = (chatId, messageId, options) =>
  request(`${chatPath(chatId)}/messages/around?messageId=${encodeURIComponent(messageId)}`, options);
