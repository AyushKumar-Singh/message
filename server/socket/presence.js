/**
 * Presence Manager
 * Tracks connected users and agents with their status.
 * In-memory only — no database.
 */

class PresenceManager {
  constructor() {
    /** @type {Map<string, {userId: string, role: string, type: string, status: string, socketId: string}>} */
    this.users = new Map();   // socketId → user info
    /** @type {Map<string, {userId: string, role: string, type: string, status: string, socketId: string}>} */
    this.agents = new Map();  // socketId → agent info
  }

  /**
   * Register a user by socket ID.
   */
  registerUser(socketId, userId) {
    const entry = {
      userId,
      role: 'user',
      type: 'user',
      status: 'online',
      socketId,
    };
    this.users.set(socketId, entry);
    return entry;
  }

  /**
   * Register an agent by socket ID.
   */
  registerAgent(socketId, agentId) {
    const entry = {
      userId: agentId,
      role: 'agent',
      type: 'agent',
      status: 'online',
      socketId,
    };
    this.agents.set(socketId, entry);
    return entry;
  }

  /**
   * Find the first available agent (status === 'online').
   * Returns the agent entry or null.
   */
  findAvailableAgent() {
    for (const [, agent] of this.agents) {
      if (agent.status === 'online') {
        return agent;
      }
    }
    return null;
  }

  /**
   * Mark an agent as busy.
   */
  markAgentBusy(socketId) {
    const agent = this.agents.get(socketId);
    if (agent) agent.status = 'busy';
  }

  /**
   * Mark an agent as online (free).
   */
  markAgentOnline(socketId) {
    const agent = this.agents.get(socketId);
    if (agent) agent.status = 'online';
  }

  /**
   * Remove a participant (user or agent) by socket ID.
   * Returns { type, entry } or null.
   */
  remove(socketId) {
    if (this.users.has(socketId)) {
      const entry = this.users.get(socketId);
      this.users.delete(socketId);
      return { type: 'user', entry };
    }
    if (this.agents.has(socketId)) {
      const entry = this.agents.get(socketId);
      this.agents.delete(socketId);
      return { type: 'agent', entry };
    }
    return null;
  }

  /**
   * Check if a socket belongs to a user.
   */
  isUser(socketId) {
    return this.users.has(socketId);
  }

  /**
   * Check if a socket belongs to an agent.
   */
  isAgent(socketId) {
    return this.agents.has(socketId);
  }

  /**
   * Get entry by socket ID (user or agent).
   */
  get(socketId) {
    return this.users.get(socketId) || this.agents.get(socketId) || null;
  }
}

module.exports = PresenceManager;
