/**
 * Shared Chat Client Logic
 * Used by both user.html and agent.html.
 * Expects the host page to set window.CHAT_CONFIG before loading this script.
 *
 * window.CHAT_CONFIG = {
 *   id:    'user_1' | 'agent_1',
 *   role:  'user'   | 'agent',
 * }
 */

(function () {
  'use strict';

  const defaultConfig = window.CHAT_CONFIG;
  if (!defaultConfig) throw new Error('CHAT_CONFIG not defined');

  const socket = io();

  // ── State ──
  const config = {
    id: defaultConfig.id,
    role: defaultConfig.role,
  };

  // ── DOM refs (set up per-role after DOMContentLoaded) ──
  let messagesArea, messageInput, sendBtn, endBtn, statusBadge, statusText, idleScreen, chatView;
  let nameModal, nameInput, nameSubmitBtn;

  // ── Current session ──
  let currentSession = null;

  // ── Helpers ──
  function $(sel) { return document.querySelector(sel); }

  function scrollToBottom() {
    if (messagesArea) messagesArea.scrollTop = messagesArea.scrollHeight;
  }

  function timeStr(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function appendMessage(text, type, timestamp) {
    const div = document.createElement('div');
    div.classList.add('message', type);

    if (type === 'system') {
      div.textContent = text;
    } else {
      const body = document.createTextNode(text);
      div.appendChild(body);
      if (timestamp) {
        const meta = document.createElement('span');
        meta.classList.add('meta');
        meta.textContent = timeStr(timestamp);
        div.appendChild(meta);
      }
    }

    messagesArea.appendChild(div);
    scrollToBottom();
  }

  function setStatus(label, cssClass) {
    if (!statusBadge) return;
    statusBadge.className = 'status-badge ' + (cssClass || '');
    if (statusText) statusText.textContent = label;
  }

  function showChat() {
    if (idleScreen) idleScreen.style.display = 'none';
    if (chatView) chatView.style.display = 'flex';
    if (endBtn) endBtn.style.display = '';
  }

  function showIdle() {
    if (chatView) chatView.style.display = 'none';
    if (idleScreen) idleScreen.style.display = 'flex';
    if (endBtn) endBtn.style.display = 'none';
    currentSession = null;
  }

  // ── Registration ──
  function register() {
    if (config.role === 'user') {
      socket.emit('register_user', { userId: config.id }, (res) => {
        console.log('[register_user]', res);
      });
    } else {
      socket.emit('register_agent', { agentId: config.id }, (res) => {
        console.log('[register_agent]', res);
      });
    }
  }

  // ── Socket Events ──

  socket.on('connect', () => {
    console.log('[connected]', socket.id);
    setStatus(config.role === 'agent' ? 'Online — Waiting' : 'Connected', '');
  });

  socket.on('disconnect', () => {
    console.log('[disconnected]');
    setStatus('Disconnected', 'offline');
  });

  socket.on('chat_assigned', (data) => {
    currentSession = data;
    showChat();
    setStatus('In Chat', 'busy');
    const partner = config.role === 'user' ? data.agentId : data.userId;
    appendMessage(`Chat started with ${partner}`, 'system');
  });

  socket.on('receive_message', (data) => {
    appendMessage(data.text, 'received', data.timestamp);
  });

  socket.on('no_agent_available', (data) => {
    appendMessage(data.message || 'No agent available', 'system');
  });

  socket.on('queued_for_chat', (data) => {
    appendMessage(data.message || `You are in queue at position ${data.position}`, 'system');
  });

  socket.on('agent_disconnected', (data) => {
    appendMessage(data.message || 'Agent disconnected', 'system');
  });

  socket.on('chat_ended', (data) => {
    appendMessage(`Chat ended (${data.reason})`, 'system');
    currentSession = null;
    setStatus(config.role === 'agent' ? 'Online — Waiting' : 'Connected', '');

    // Disable input but keep messages visible
    if (messageInput) messageInput.disabled = true;
    if (sendBtn) sendBtn.disabled = true;
    if (endBtn) endBtn.style.display = 'none';
  });

  socket.on('error_message', (data) => {
    appendMessage(data.error || 'An error occurred', 'system');
  });

  // ── Send message ──
  function sendMessage() {
    if (!messageInput || !currentSession) return;
    const text = messageInput.value.trim();
    if (!text) return;

    socket.emit('send_message', { text });
    appendMessage(text, 'sent', Date.now());
    messageInput.value = '';
    messageInput.focus();
  }

  // ── DOM ready ──
  document.addEventListener('DOMContentLoaded', () => {
    // Set up modal elements
    nameModal = $('#name-modal');
    nameInput = $('#name-input');
    nameSubmitBtn = $('#name-submit-btn');

    // Set up chat container elements
    messagesArea = $('#messages-area');
    messageInput = $('#message-input');
    sendBtn = $('#send-btn');
    endBtn = $('#end-btn');
    statusBadge = $('#status-badge');
    statusText = $('#status-text');
    idleScreen = $('#idle-screen');
    chatView = $('#chat-view');

    // Handle name submission
    if (nameSubmitBtn && nameInput) {
      nameSubmitBtn.addEventListener('click', () => {
        const enteredName = nameInput.value.trim();
        if (!enteredName) {
          nameInput.focus();
          return;
        }
        // Update config with user-entered name
        config.id = enteredName;
        // Update subtitle in header
        const subtitleEl = document.querySelector('.subtitle');
        if (subtitleEl) subtitleEl.textContent = enteredName;
        // Hide modal and show chat container
        if (nameModal) nameModal.style.display = 'none';
        const chatContainer = $('#chat-container');
        if (chatContainer) chatContainer.style.display = '';
        // Connect to socket
        register();
      });

      // Allow Enter key to submit name
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          nameSubmitBtn.click();
        }
      });

      // Focus on input for better UX
      nameInput.focus();
    }

    // Send button
    if (sendBtn) {
      sendBtn.addEventListener('click', sendMessage);
    }

    // Enter key sends
    if (messageInput) {
      messageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage();
        }
      });
    }

    // End chat
    if (endBtn) {
      endBtn.addEventListener('click', () => {
        socket.emit('end_chat');
      });
    }

    // Request chat button (user only)
    const requestBtn = $('#request-chat-btn');
    if (requestBtn) {
      requestBtn.addEventListener('click', () => {
        socket.emit('request_chat');
        requestBtn.disabled = true;
        setTimeout(() => { requestBtn.disabled = false; }, 2000);
      });
    }

    // Initial UI state
    if (config.role === 'agent') {
      showIdle();
    }
  });
})();
