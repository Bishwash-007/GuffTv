# Frontend Integration Guide - Next.js + OmeTV Signaling Server

This guide covers integrating the OmeTV-like signaling server with a Next.js frontend application.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Installation](#installation)
3. [Project Setup](#project-setup)
4. [Core Implementation](#core-implementation)
5. [Components](#components)
6. [Usage](#usage)
7. [Troubleshooting](#troubleshooting)

## Prerequisites

- Node.js 16+ and npm/yarn
- Next.js 12+
- Understanding of WebRTC basics
- Signaling server running on `http://localhost:5500` (or your configured URL)

## Installation

### Step 1: Create a Next.js Project

```bash
npx create-next-app@latest webrtc-frontend --typescript
cd webrtc-frontend
```

### Step 2: Install Dependencies

```bash
npm install socket.io-client
```

## Project Setup

### Directory Structure

```
webrtc-frontend/
├── public/
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   └── chat/
│   │       └── page.tsx
│   ├── components/
│   │   ├── VideoChat.tsx
│   │   ├── LocalVideo.tsx
│   │   ├── RemoteVideo.tsx
│   │   └── Controls.tsx
│   ├── hooks/
│   │   ├── useWebRTC.ts
│   │   └── useSocket.ts
│   └── utils/
│       └── config.ts
├── next.config.js
└── package.json
```

### Environment Variables

Create `.env.local`:

```env
NEXT_PUBLIC_SIGNALING_SERVER=http://localhost:5500
```

## Core Implementation

### 1. WebRTC Hook (`src/hooks/useWebRTC.ts`)

```typescript
import { useRef, useState, useCallback } from 'react';

export interface WebRTCConfig {
  iceServers: RTCIceServer[];
}

const DEFAULT_CONFIG: WebRTCConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

export const useWebRTC = (onRemoteStream?: (stream: MediaStream) => void) => {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>('new');
  const [iceConnectionState, setIceConnectionState] = useState<RTCIceConnectionState>('new');

  const createPeerConnection = useCallback(() => {
    const peerConnection = new RTCPeerConnection({
      iceServers: DEFAULT_CONFIG.iceServers,
    });

    peerConnection.onconnectionstatechange = () => {
      setConnectionState(peerConnection.connectionState);
      console.log('Connection state:', peerConnection.connectionState);
    };

    peerConnection.oniceconnectionstatechange = () => {
      setIceConnectionState(peerConnection.iceConnectionState);
      console.log('ICE connection state:', peerConnection.iceConnectionState);
    };

    peerConnection.ontrack = (event) => {
      console.log('Received remote track:', event.track.kind);
      if (onRemoteStream) {
        onRemoteStream(event.streams[0]);
      }
    };

    peerConnectionRef.current = peerConnection;
    return peerConnection;
  }, [onRemoteStream]);

  const getLocalStream = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      localStreamRef.current = stream;
      return stream;
    } catch (error) {
      console.error('Failed to get local stream:', error);
      throw error;
    }
  }, []);

  const addLocalStream = useCallback((stream: MediaStream) => {
    if (!peerConnectionRef.current) {
      createPeerConnection();
    }

    stream.getTracks().forEach((track) => {
      peerConnectionRef.current?.addTrack(track, stream);
    });
  }, [createPeerConnection]);

  const createOffer = useCallback(async () => {
    if (!peerConnectionRef.current) {
      throw new Error('Peer connection not initialized');
    }

    const offer = await peerConnectionRef.current.createOffer();
    await peerConnectionRef.current.setLocalDescription(offer);
    return offer;
  }, []);

  const createAnswer = useCallback(async () => {
    if (!peerConnectionRef.current) {
      throw new Error('Peer connection not initialized');
    }

    const answer = await peerConnectionRef.current.createAnswer();
    await peerConnectionRef.current.setLocalDescription(answer);
    return answer;
  }, []);

  const setRemoteDescription = useCallback(
    async (description: RTCSessionDescription) => {
      if (!peerConnectionRef.current) {
        throw new Error('Peer connection not initialized');
      }
      await peerConnectionRef.current.setRemoteDescription(description);
    },
    []
  );

  const addIceCandidate = useCallback(async (candidate: RTCIceCandidate) => {
    if (!peerConnectionRef.current) {
      throw new Error('Peer connection not initialized');
    }
    try {
      await peerConnectionRef.current.addIceCandidate(candidate);
    } catch (error) {
      console.error('Error adding ICE candidate:', error);
    }
  }, []);

  const close = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    if (peerConnectionRef.current) {
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }

    setConnectionState('closed');
    setIceConnectionState('closed');
  }, []);

  return {
    peerConnectionRef,
    localStreamRef,
    connectionState,
    iceConnectionState,
    createPeerConnection,
    getLocalStream,
    addLocalStream,
    createOffer,
    createAnswer,
    setRemoteDescription,
    addIceCandidate,
    close,
  };
};
```

### 2. Socket Hook (`src/hooks/useSocket.ts`)

```typescript
import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';

const SIGNALING_SERVER = process.env.NEXT_PUBLIC_SIGNALING_SERVER || 'http://localhost:5500';

export const useSocket = () => {
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    socketRef.current = io(SIGNALING_SERVER, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: 5,
    });

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, []);

  const on = useCallback((event: string, callback: (...args: any[]) => void) => {
    if (socketRef.current) {
      socketRef.current.on(event, callback);
    }
  }, []);

  const off = useCallback((event: string, callback?: (...args: any[]) => void) => {
    if (socketRef.current) {
      socketRef.current.off(event, callback);
    }
  }, []);

  const emit = useCallback((event: string, data?: any) => {
    if (socketRef.current) {
      socketRef.current.emit(event, data);
    }
  }, []);

  return {
    socket: socketRef.current,
    on,
    off,
    emit,
  };
};
```

## Components

### 1. VideoChat Component (`src/components/VideoChat.tsx`)

```typescript
'use client';

import { useEffect, useState, useRef } from 'react';
import { useWebRTC } from '@/hooks/useWebRTC';
import { useSocket } from '@/hooks/useSocket';
import Controls from './Controls';
import LocalVideo from './LocalVideo';
import RemoteVideo from './RemoteVideo';

type ChatState = 'connecting' | 'waiting' | 'connected' | 'error';

export default function VideoChat() {
  const [state, setState] = useState<ChatState>('connecting');
  const [remotePeerId, setRemotePeerId] = useState<string | null>(null);
  const { socket, on, emit } = useSocket();
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const {
    createPeerConnection,
    getLocalStream,
    addLocalStream,
    createOffer,
    createAnswer,
    setRemoteDescription,
    addIceCandidate,
    close,
    connectionState,
  } = useWebRTC((stream) => {
    remoteStreamRef.current = stream;
    setRemoteStream(stream);
  });

  // Initialize local stream
  useEffect(() => {
    const initializeStream = async () => {
      try {
        const stream = await getLocalStream();
        createPeerConnection();
        addLocalStream(stream);
        setState('waiting');
      } catch (error) {
        console.error('Failed to initialize stream:', error);
        setState('error');
      }
    };

    initializeStream();

    return () => {
      close();
    };
  }, []);

  // Socket event listeners
  useEffect(() => {
    if (!socket) return;

    const handleUserMatched = async (data: { peerId: string }) => {
      console.log('Matched with:', data.peerId);
      setRemotePeerId(data.peerId);
      setState('connected');

      // We're the initiator - create offer
      try {
        const offer = await createOffer();
        emit('offer', { offer });
      } catch (error) {
        console.error('Failed to create offer:', error);
        setState('error');
      }
    };

    const handleOffer = async (data: any) => {
      console.log('Received offer');
      try {
        if (!createPeerConnection) {
          throw new Error('Peer connection not initialized');
        }
        await setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await createAnswer();
        emit('answer', { answer });
      } catch (error) {
        console.error('Failed to handle offer:', error);
        setState('error');
      }
    };

    const handleAnswer = async (data: any) => {
      console.log('Received answer');
      try {
        await setRemoteDescription(new RTCSessionDescription(data.answer));
      } catch (error) {
        console.error('Failed to handle answer:', error);
        setState('error');
      }
    };

    const handleCandidate = async (data: any) => {
      console.log('Received candidate');
      try {
        await addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch (error) {
        console.error('Failed to add candidate:', error);
      }
    };

    const handlePartnerDisconnected = () => {
      console.log('Partner disconnected');
      setRemoteStream(null);
      setRemotePeerId(null);
      setState('waiting');
    };

    on('userMatched', handleUserMatched);
    on('offer', handleOffer);
    on('answer', handleAnswer);
    on('candidate', handleCandidate);
    on('partnerDisconnected', handlePartnerDisconnected);

    return () => {
      // Cleanup listeners
    };
  }, [socket, on, emit, createOffer, createAnswer, setRemoteDescription, addIceCandidate]);

  // ICE candidate handler
  useEffect(() => {
    if (!socket) return;

    // This should be set up in the peer connection
    // See useWebRTC hook for proper implementation
  }, [socket]);

  const handleSkip = () => {
    close();
    setRemoteStream(null);
    setRemotePeerId(null);
    setState('waiting');
    emit('skip');
  };

  return (
    <div className="w-full h-screen bg-gray-900 flex flex-col">
      <div className="flex-1 flex gap-4 p-4">
        <LocalVideo />
        <RemoteVideo stream={remoteStream} />
      </div>
      <Controls onSkip={handleSkip} disabled={state !== 'connected'} state={state} />
    </div>
  );
}
```

### 2. Local Video Component (`src/components/LocalVideo.tsx`)

```typescript
'use client';

import { useRef, useEffect } from 'react';

export default function LocalVideo() {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const getStream = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch (error) {
        console.error('Failed to get media:', error);
      }
    };

    getStream();

    return () => {
      if (videoRef.current?.srcObject) {
        (videoRef.current.srcObject as MediaStream).getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  return (
    <div className="flex-1 bg-gray-800 rounded-lg overflow-hidden">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className="w-full h-full object-cover"
      />
      <div className="absolute bottom-2 left-2 text-white text-sm bg-black bg-opacity-50 px-2 py-1 rounded">
        You
      </div>
    </div>
  );
}
```

### 3. Remote Video Component (`src/components/RemoteVideo.tsx`)

```typescript
'use client';

import { useRef, useEffect } from 'react';

interface RemoteVideoProps {
  stream: MediaStream | null;
}

export default function RemoteVideo({ stream }: RemoteVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <div className="flex-1 bg-gray-800 rounded-lg overflow-hidden relative">
      {stream ? (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
          <div className="absolute bottom-2 right-2 text-white text-sm bg-black bg-opacity-50 px-2 py-1 rounded">
            Stranger
          </div>
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center text-gray-400">
          Waiting for connection...
        </div>
      )}
    </div>
  );
}
```

### 4. Controls Component (`src/components/Controls.tsx`)

```typescript
'use client';

interface ControlsProps {
  onSkip: () => void;
  disabled: boolean;
  state: 'connecting' | 'waiting' | 'connected' | 'error';
}

export default function Controls({ onSkip, disabled, state }: ControlsProps) {
  return (
    <div className="bg-gray-800 p-4 flex justify-center gap-4">
      <button
        onClick={onSkip}
        disabled={disabled}
        className="px-6 py-2 bg-red-600 text-white rounded-lg font-semibold hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Skip
      </button>
      <div className="flex items-center">
        <div
          className={`w-3 h-3 rounded-full mr-2 ${
            state === 'connected' ? 'bg-green-500' : 'bg-yellow-500'
          }`}
        ></div>
        <span className="text-gray-300 text-sm capitalize">{state}</span>
      </div>
    </div>
  );
}
```

## Usage

### Chat Page (`src/app/chat/page.tsx`)

```typescript
import VideoChat from '@/components/VideoChat';

export default function ChatPage() {
  return <VideoChat />;
}
```

### Main Layout (`src/app/layout.tsx`)

```typescript
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'OmeTV Video Chat',
  description: 'Random video chat with strangers',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

## Running the Application

### Terminal 1: Start the Signaling Server

```bash
cd /path/to/webrtc/server
npm run dev
```

### Terminal 2: Start the Next.js Frontend

```bash
cd /path/to/webrtc-frontend
npm run dev
```

Visit `http://localhost:3000/chat` in your browser.

## Configuration

### STUN/TURN Servers

For production, add your TURN servers to the `useWebRTC` hook:

```typescript
const DEFAULT_CONFIG: WebRTCConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    {
      urls: 'turn:your-turn-server.com',
      username: 'username',
      credential: 'password',
    },
  ],
};
```

### Environment Variables

Create `.env.local`:

```env
NEXT_PUBLIC_SIGNALING_SERVER=http://localhost:5500
```

For production:

```env
NEXT_PUBLIC_SIGNALING_SERVER=https://your-signaling-server.com
```

## Troubleshooting

### 1. "Failed to get media" Error

**Problem**: Camera/microphone permission denied.

**Solution**:
- Check browser permissions for camera/microphone
- Use HTTPS in production (some browsers require it)
- Clear site data and reload

### 2. No Remote Video

**Problem**: Peer connection established but remote video not showing.

**Solution**:
- Check console for errors
- Verify ICE candidates are being exchanged
- Check browser's WebRTC stats (`chrome://webrtc-internals/`)

### 3. Connection Fails

**Problem**: Users don't get matched or connection drops.

**Solution**:
- Verify signaling server is running
- Check `NEXT_PUBLIC_SIGNALING_SERVER` environment variable
- Look at server logs for pairing issues
- Check browser console for socket.io errors

### 4. Poor Video Quality

**Problem**: Lag or pixelation.

**Solution**:
- Reduce video resolution constraints
- Check network connection
- Add adaptive bitrate (WebRTC handles this, but check stats)
- Consider adding TURN server for better connectivity

### 5. Audio Not Working

**Problem**: No audio from either peer.

**Solution**:
- Verify `audio: true` in `getUserMedia` constraints
- Check system audio settings
- Ensure microphone is not muted in browser
- Check browser permissions

## Browser Support

- Chrome/Chromium 56+
- Firefox 55+
- Safari 15+
- Edge 79+

## Performance Tips

1. **Reduce video resolution** for lower bandwidth requirements
2. **Use H.264 codec** for better compatibility
3. **Enable VP9/VP8** as fallbacks
4. **Monitor connection stats** with WebRTC stats API
5. **Implement reconnection logic** for dropped connections
6. **Add bandwidth constraints** for limited connections

## Security Considerations

1. Use HTTPS in production
2. Validate all incoming messages from signaling server
3. Use authenticated signaling (add user tokens)
4. Implement rate limiting on server
5. Sanitize user input if adding chat features

## Production Deployment

1. Set up TURN server (coturn recommended)
2. Use HTTPS/WSS for socket.io
3. Add authentication to signaling server
4. Implement analytics and monitoring
5. Add error reporting (Sentry, LogRocket, etc.)
6. Optimize Docker container for WebRTC
7. Use CDN for static assets

## Resources

- [WebRTC Documentation](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API)
- [Socket.io Documentation](https://socket.io/docs/)
- [Next.js Documentation](https://nextjs.org/docs)
- [WebRTC Stats API](https://developer.mozilla.org/en-US/docs/Web/API/RTCStatsReport)

