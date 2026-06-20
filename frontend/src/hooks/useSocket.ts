import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import type { ActionEvent } from '../types';

type EventHandler = (event: ActionEvent) => void;
type UpdateHandler = (event: ActionEvent) => void;
type StatsHandler = () => void;

let sharedSocket: Socket | null = null;

function getSocket(): Socket {
  if (!sharedSocket) {
    sharedSocket = io(window.location.origin, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
    });
  }
  return sharedSocket;
}

export function useSocket(handlers: {
  onNewEvent?:    EventHandler;
  onEventUpdate?: UpdateHandler;
  onStatsUpdate?: StatsHandler;
}) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const socket = getSocket();

    const handleNew = (event: ActionEvent) => {
      handlersRef.current.onNewEvent?.(event);
    };
    const handleUpdate = (event: ActionEvent) => {
      handlersRef.current.onEventUpdate?.(event);
    };
    const handleStats = () => {
      handlersRef.current.onStatsUpdate?.();
    };

    socket.on('new_event',    handleNew);
    socket.on('event_update', handleUpdate);
    socket.on('stats_update', handleStats);

    return () => {
      socket.off('new_event',    handleNew);
      socket.off('event_update', handleUpdate);
      socket.off('stats_update', handleStats);
    };
  }, []);

  const isConnected = useCallback(() => sharedSocket?.connected ?? false, []);

  return { isConnected };
}
