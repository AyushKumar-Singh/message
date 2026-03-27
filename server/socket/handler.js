/**
 * Socket Handler
 * Registers all socket events and wires presence + session logic.
 */

const PresenceManager = require('./presence');
const SessionManager = require('./session');

const presence = new PresenceManager();
const sessions = new SessionManager();

/**
 * Attach socket handlers to the Socket.IO server instance.
 */
function attachHandlers(io) {
  io.on('connection', (socket) => {
    console.log(`[connect] ${socket.id}`);

    // ─── REGISTER USER ─────────────────────────────────
    socket.on('register_user', (data, ack) => {
      const userId = data && data.userId;
      if (!userId) {
        return typeof ack === 'function' && ack({ error: 'userId is required' });
      }

      const entry = presence.registerUser(socket.id, userId);
      console.log(`[register_user] ${userId} → ${socket.id}`);
      if (typeof ack === 'function') ack({ success: true, entry });
    });

    // ─── REGISTER AGENT ────────────────────────────────
    socket.on('register_agent', (data, ack) => {
      const agentId = data && data.agentId;
      if (!agentId) {
        return typeof ack === 'function' && ack({ error: 'agentId is required' });
      }

      const entry = presence.registerAgent(socket.id, agentId);
      console.log(`[register_agent] ${agentId} → ${socket.id}`);
      if (typeof ack === 'function') ack({ success: true, entry });
    });

    // ─── REQUEST CHAT ──────────────────────────────────
    socket.on('request_chat', (_, ack) => {
      // Only users may request a chat
      if (!presence.isUser(socket.id)) {
        return typeof ack === 'function' && ack({ error: 'Only users can request chat' });
      }

      // Prevent duplicate sessions
      if (sessions.hasSession(socket.id)) {
        return typeof ack === 'function' && ack({ error: 'You are already in a chat session' });
      }

      const agent = presence.findAvailableAgent();

      if (!agent) {
        socket.emit('no_agent_available', { message: 'No agent available right now. Please try again later.' });
        console.log(`[request_chat] No agent available for ${socket.id}`);
        return typeof ack === 'function' && ack({ matched: false });
      }

      // Create session & mark agent busy
      const session = sessions.create(socket.id, agent.socketId);
      presence.markAgentBusy(agent.socketId);

      const user = presence.get(socket.id);

      const payload = {
        sessionId: session.sessionId,
        userId: user ? user.userId : null,
        agentId: agent.userId,
      };

      // Notify both sides
      socket.emit('chat_assigned', payload);
      io.to(agent.socketId).emit('chat_assigned', payload);

      console.log(`[chat_assigned] session=${session.sessionId} user=${socket.id} agent=${agent.socketId}`);
      if (typeof ack === 'function') ack({ matched: true, session: payload });
    });

    // ─── SEND MESSAGE ──────────────────────────────────
    socket.on('send_message', (data) => {
      const session = sessions.findBySocketId(socket.id);

      if (!session) {
        socket.emit('error_message', { error: 'No active session. Cannot send message.' });
        return;
      }

      const { sessionId, userSocketId, agentSocketId } = session;
      const sender = presence.get(socket.id);
      const targetSocketId = socket.id === userSocketId ? agentSocketId : userSocketId;

      const message = {
        sessionId,
        from: sender ? sender.userId : socket.id,
        fromType: sender ? sender.type : 'unknown',
        text: data && data.text ? data.text : '',
        timestamp: Date.now(),
      };

      // Send to the other party only (no echo to sender)
      io.to(targetSocketId).emit('receive_message', message);
      console.log(`[send_message] ${message.from} → ${targetSocketId}: ${message.text}`);
    });

    // ─── END CHAT ──────────────────────────────────────
    socket.on('end_chat', () => {
      endSession(io, socket.id, 'end_chat');
    });

    // ─── DISCONNECT ────────────────────────────────────
    socket.on('disconnect', (reason) => {
      console.log(`[disconnect] ${socket.id} reason=${reason}`);
      endSession(io, socket.id, 'disconnect');
      presence.remove(socket.id);
    });
  });
}

/**
 * End a session associated with a socket and notify both parties.
 */
function endSession(io, socketId, trigger) {
  const session = sessions.removeBySocketId(socketId);
  if (!session) return;

  const { sessionId, userSocketId, agentSocketId } = session;

  // Free the agent
  presence.markAgentOnline(agentSocketId);

  const payload = { sessionId, reason: trigger };

  // Notify both sides (the sender also gets confirmation)
  io.to(userSocketId).emit('chat_ended', payload);
  io.to(agentSocketId).emit('chat_ended', payload);

  console.log(`[end_session] session=${sessionId} trigger=${trigger}`);
}

module.exports = { attachHandlers };
