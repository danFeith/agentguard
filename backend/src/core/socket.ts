import { Server as HttpServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import type { ActionEvent } from './types';

let io: SocketServer;

export function initSocket(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
      methods: ['GET', 'POST'],
    },
  });

  io.on('connection', (socket) => {
    console.log(`[Socket.IO] Client connected: ${socket.id}`);
    socket.on('disconnect', () => {
      console.log(`[Socket.IO] Client disconnected: ${socket.id}`);
    });
  });

  return io;
}

export function getIo(): SocketServer {
  if (!io) throw new Error('Socket.IO not initialized. Call initSocket() first.');
  return io;
}

// ─── Typed emit helpers ───────────────────────────────────────────────────────

export function emitNewEvent(event: ActionEvent): void {
  getIo().emit('new_event', event);
}

export function emitEventUpdate(event: ActionEvent): void {
  getIo().emit('event_update', event);
}

export function emitStatsUpdate(): void {
  getIo().emit('stats_update');
}
