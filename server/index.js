/**
 * Server Entry Point
 * Express + Socket.IO — serves static client files and handles WebSocket connections.
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { attachHandlers } = require('./socket/handler');

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

// Serve client files
app.use(express.static(path.join(__dirname, '..', 'client')));

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// Attach socket handlers
attachHandlers(io);

server.listen(PORT, () => {
  console.log(`\n  ✦  Chat server running on http://localhost:${PORT}`);
  console.log(`     → User page:  http://localhost:${PORT}/user.html`);
  console.log(`     → Agent page: http://localhost:${PORT}/agent.html\n`);
});
