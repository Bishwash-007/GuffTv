import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';

const SIGNALING_SERVER = 
  process.env.NEXT_PUBLIC_SIGNALING_SERVER || 
  'https://cantoral-bisectionally-domenica.ngrok-free.dev';

export interface SocketEvents {
  userMatched: { peerId: string };
  offer: { offer: RTCSessionDescriptionInit };
  answer: { answer: RTCSessionDescriptionInit };
  candidate: { candidate: RTCIceCandidateInit };
  partnerDisconnected: undefined;
  skip: undefined;
}

type EventKey = keyof SocketEvents;

export const useSocket = () => {
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    // Initialize socket connection
    socketRef.current = io(SIGNALING_SERVER, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5,
    });

    const socket = socketRef.current;

    socket.on('connect', () => {
      console.log('Connected:', socket.id);
    });

    socket.on('disconnect', () => {
      console.log('Disconnected');
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const emit = useCallback(<K extends EventKey>(
    event: K,
    data?: SocketEvents[K]
  ): void => {
    if (socketRef.current) {
      socketRef.current.emit(event as string, data);
    }
  }, []);

  const on = useCallback(<K extends EventKey>(
    event: K,
    callback: (data: SocketEvents[K]) => void
  ): void => {
    if (socketRef.current) {
      socketRef.current.on(event as string, callback);
    }
  }, []);

  const off = useCallback(<K extends EventKey>(
    event: K,
    callback?: (data: SocketEvents[K]) => void
  ): void => {
    if (socketRef.current) {
      socketRef.current.off(event as string, callback);
    }
  }, []);

  return { emit, on, off };
};