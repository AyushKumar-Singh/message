/**
 * Session Manager
 * Manages 1-to-1 chat sessions between users and agents.
 * In-memory only — no database.
 */

const crypto = require('crypto');

class SessionManager {
  constructor() {
    /** @type {Map<string, {sessionId: string, userSocketId: string, agentSocketId: string}>} */
    this.sessions = new Map(); // sessionId → session
    /** @type {Map<string, string>} */
    this.socketToSession = new Map(); // socketId → sessionId (for fast lookup)
  }

  /**
   * Create a new session between a user and an agent.
   * Returns the session object.
   */
  create(userSocketId, agentSocketId) {
    const sessionId = crypto.randomUUID();
    const session = {
      sessionId,
      userSocketId,
      agentSocketId,
    };
    this.sessions.set(sessionId, session);
    this.socketToSession.set(userSocketId, sessionId);
    this.socketToSession.set(agentSocketId, sessionId);
    return session;
  }

  /**
   * Find a session by socket ID (user or agent).
   * Returns the session object or null.
   */
  findBySocketId(socketId) {
    const sessionId = this.socketToSession.get(socketId);
    if (!sessionId) return null;
    return this.sessions.get(sessionId) || null;
  }

  /**
   * Find a session by session ID.
   */
  findById(sessionId) {
    return this.sessions.get(sessionId) || null;
  }

  /**
   * Remove a session and clean up lookup maps.
   * Returns the removed session or null.
   */
  remove(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    this.socketToSession.delete(session.userSocketId);
    this.socketToSession.delete(session.agentSocketId);
    this.sessions.delete(sessionId);
    return session;
  }

  /**
   * Remove a session by socket ID.
   * Returns the removed session or null.
   */
  removeBySocketId(socketId) {
    const sessionId = this.socketToSession.get(socketId);
    if (!sessionId) return null;
    return this.remove(sessionId);
  }

  /**
   * Check if a socket is currently in a session.
   */
  hasSession(socketId) {
    return this.socketToSession.has(socketId);
  }
}

module.exports = SessionManager;
