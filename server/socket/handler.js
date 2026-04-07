/**
 * Socket Handler
 * Registers all socket events and wires presence + session logic.
 * Supports multiple agents and multiple users with a FIFO queue for matchmaking.
 */

const PresenceManager = require('./presence');
const SessionManager = require('./session');

const presence = new PresenceManager();
const sessions = new SessionManager();

/**
 * FIFO queue for users waiting for an available agent.
 * Each entry: { socketId, userId }
 */
const waitingUsers = [];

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
        // No agent available — add user to waiting queue
        const user = presence.get(socket.id);
        waitingUsers.push({
          socketId: socket.id,
          userId: user ? user.userId : null,
        });
        socket.emit('queued_for_chat', { 
          message: 'No agent available right now. You are in the queue.',
          position: waitingUsers.length,
        });
        console.log(`[request_chat] No agent available. ${socket.id} queued. Queue length: ${waitingUsers.length}`);
        return typeof ack === 'function' && ack({ matched: false, queued: true });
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
      
      // Remove from waiting queue if present
      const queueIndex = waitingUsers.findIndex(entry => entry.socketId === socket.id);
      if (queueIndex !== -1) {
        waitingUsers.splice(queueIndex, 1);
        console.log(`[disconnect] Removed ${socket.id} from waiting queue. Queue length: ${waitingUsers.length}`);
      }
      
      endSession(io, socket.id, 'disconnect');
      presence.remove(socket.id);
    });
  });
}

/**
 * End a session associated with a socket and notify both parties.
 * If an agent becomes free, automatically assign the next user from the queue.
 */
function endSession(io, socketId, trigger) {
  const session = sessions.removeBySocketId(socketId);
  if (!session) return;

  const { sessionId, userSocketId, agentSocketId } = session;

  // Determine if the disconnected socket is an agent or user
  const isAgentDisconnect = socketId === agentSocketId;
  const isUserDisconnect = socketId === userSocketId;

  const payload = { sessionId, reason: trigger };

  // Notify both sides (the sender also gets confirmation)
  io.to(userSocketId).emit('chat_ended', payload);
  io.to(agentSocketId).emit('chat_ended', payload);

  console.log(`[end_session] session=${sessionId} trigger=${trigger}`);

  // If agent disconnects during session, requeue the user
  if (isAgentDisconnect && trigger === 'disconnect') {
    const user = presence.get(userSocketId);
    if (user && presence.isUser(userSocketId)) {
      waitingUsers.unshift({
        socketId: userSocketId,
        userId: user.userId,
      });
      io.to(userSocketId).emit('agent_disconnected', {
        message: 'Agent disconnected. You have been requeued.',
        position: 1,
      });
      console.log(`[end_session] Agent ${socketId} disconnected. User ${userSocketId} requeued.`);
    }
    return;
  }

  // If session ended normally or user disconnected, free the agent and process queue
  if (presence.isAgent(agentSocketId)) {
    presence.markAgentOnline(agentSocketId);
    assignNextUserInQueue(io, agentSocketId);
  }
}

/**
 * Assign the next waiting user to an available agent.
 * This is called when an agent becomes free.
 */
function assignNextUserInQueue(io, agentSocketId) {
  if (waitingUsers.length === 0) {
    console.log(`[queue] No waiting users. Agent ${agentSocketId} is ready.`);
    return;
  }

  const nextUserEntry = waitingUsers.shift();
  const userSocketId = nextUserEntry.socketId;
  const userId = nextUserEntry.userId;

  const agent = presence.get(agentSocketId);
  if (!agent) {
    // Agent gone, put user back in queue
    waitingUsers.unshift(nextUserEntry);
    console.log(`[queue] Agent ${agentSocketId} not found. User ${userSocketId} put back in queue.`);
    return;
  }

  // Check if user is still connected
  const user = presence.get(userSocketId);
  if (!user || !presence.isUser(userSocketId)) {
    console.log(`[queue] User ${userSocketId} not found or disconnected. Skipping.`);
    assignNextUserInQueue(io, agentSocketId); // Try next user
    return;
  }

  // Check if user already has a session (shouldn't happen)
  if (sessions.hasSession(userSocketId)) {
    console.log(`[queue] User ${userSocketId} already in session. Skipping.`);
    assignNextUserInQueue(io, agentSocketId); // Try next user
    return;
  }

  // Create session & mark agent busy
  const session = sessions.create(userSocketId, agentSocketId);
  presence.markAgentBusy(agentSocketId);

  const payload = {
    sessionId: session.sessionId,
    userId: userId,
    agentId: agent.userId,
  };

  // Notify both sides
  io.to(userSocketId).emit('chat_assigned', payload);
  io.to(agentSocketId).emit('chat_assigned', payload);

  console.log(`[queue_assigned] session=${session.sessionId} user=${userSocketId} agent=${agentSocketId}`);
}

module.exports = { attachHandlers };
