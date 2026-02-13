'use client';

import { ArrowRightToLine, Play, Square, Tv } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSocket } from '@/services/socket';

type ChatState = 'idle' | 'waiting' | 'connected' | 'error';

const ICE_SERVERS: RTCIceServer[] = [
	{ urls: 'stun:stun.l.google.com:19302' },
	{ urls: 'stun:stun.l.google.com:5349' },
	{ urls: 'stun:stun1.l.google.com:3478' },
	{ urls: 'stun:stun1.l.google.com:5349' },
	{ urls: 'stun:stun2.l.google.com:19302' },
	{ urls: 'stun:stun2.l.google.com:5349' },
	{ urls: 'stun:stun3.l.google.com:3478' },
	{ urls: 'stun:stun3.l.google.com:5349' },
	{ urls: 'stun:stun4.l.google.com:19302' },
	{ urls: 'stun:stun4.l.google.com:5349' },
];

export default function Home() {
	const [state, setState] = useState<ChatState>('idle');
	const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

	const localVideoRef = useRef<HTMLVideoElement>(null);
	const remoteVideoRef = useRef<HTMLVideoElement>(null);
	const localStreamRef = useRef<MediaStream | null>(null);
	const peerConnectionRef = useRef<RTCPeerConnection | null>(null);

	const { on, off, emit } = useSocket();

	// Cleanup peer connection
	const closePeerConnection = useCallback(() => {
		if (peerConnectionRef.current) {
			peerConnectionRef.current.close();
			peerConnectionRef.current = null;
		}
		setRemoteStream(null);
	}, []);

	// Setup WebRTC peer connection
	const setupPeerConnection = useCallback(
		(stream: MediaStream): RTCPeerConnection => {
			const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

			// Add local tracks to peer connection
			stream.getTracks().forEach((track) => {
				pc.addTrack(track, stream);
			});

			// Handle ICE candidates
			pc.onicecandidate = (event) => {
				if (event.candidate) {
					emit('candidate', { candidate: event.candidate });
				}
			};

			// Handle remote tracks
			pc.ontrack = (event) => {
				console.log('📹 Received remote track:', event.track.kind);
				const [remoteStream] = event.streams;
				setRemoteStream(remoteStream);
				if (remoteVideoRef.current) {
					remoteVideoRef.current.srcObject = remoteStream;
				}
				setState('connected');
			};

			// Handle connection state changes
			pc.onconnectionstatechange = () => {
				const connectionState = pc.connectionState;
				console.log('🔗 Connection state:', connectionState);

				if (
					connectionState === 'failed' ||
					connectionState === 'disconnected'
				) {
					setState('waiting');
					closePeerConnection();
				}
			};

			peerConnectionRef.current = pc;
			return pc;
		},
		[emit, closePeerConnection],
	);

	// Initialize local media stream
	const initializeMedia = useCallback(async (): Promise<void> => {
		try {
			// Check for secure context
			if (!window.isSecureContext) {
				throw new Error('Requires HTTPS or localhost');
			}

			if (!navigator.mediaDevices?.getUserMedia) {
				throw new Error('getUserMedia not supported in this browser');
			}

			const stream = await navigator.mediaDevices.getUserMedia({
				video: { width: { ideal: 1280 }, height: { ideal: 720 } },
				audio: true,
			});

			localStreamRef.current = stream;
			if (localVideoRef.current) {
				localVideoRef.current.srcObject = stream;
			}
			console.log('Local media initialized');
			setState('waiting');
		} catch (error) {
			console.error('Failed to get media:', error);
			// Show specific error to user
			if (error?.name === 'NotAllowedError') {
				alert('Camera/microphone permission denied');
			} else if (!window.isSecureContext) {
				alert('Please use HTTPS or localhost');
			}
			setState('error');
		}
	}, []);

	// Cleanup local media stream
	const cleanupMedia = useCallback(() => {
		if (localStreamRef.current) {
			localStreamRef.current.getTracks().forEach((track) => track.stop());
			localStreamRef.current = null;
		}
		if (localVideoRef.current) {
			localVideoRef.current.srcObject = null;
		}
	}, []);

	// Socket event handlers
	useEffect(() => {
		const handleUserMatched = async (): Promise<void> => {
			console.log('User matched');

			if (!localStreamRef.current) {
				console.error('No local stream available');
				return;
			}

			const pc = setupPeerConnection(localStreamRef.current);

			try {
				const offer = await pc.createOffer();
				await pc.setLocalDescription(offer);
				emit('offer', { offer });
				console.log('Offer sent');
			} catch (error) {
				console.error('Failed to create offer:', error);
				setState('error');
			}
		};

		const handleOffer = async (data: {
			offer: RTCSessionDescriptionInit;
		}): Promise<void> => {
			console.log('Received offer');

			if (!localStreamRef.current) {
				console.error('No local stream available');
				return;
			}

			const pc =
				peerConnectionRef.current ||
				setupPeerConnection(localStreamRef.current);

			try {
				await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
				const answer = await pc.createAnswer();
				await pc.setLocalDescription(answer);
				emit('answer', { answer });
				console.log('Answer sent');
			} catch (error) {
				console.error('Failed to handle offer:', error);
				setState('error');
			}
		};

		const handleAnswer = async (data: {
			answer: RTCSessionDescriptionInit;
		}): Promise<void> => {
			console.log('Received answer');

			const pc = peerConnectionRef.current;
			if (!pc || pc.signalingState !== 'have-local-offer') {
				console.warn('Invalid state for answer');
				return;
			}

			try {
				await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
			} catch (error) {
				console.error('Failed to handle answer:', error);
			}
		};

		const handleCandidate = async (data: {
			candidate: RTCIceCandidateInit;
		}): Promise<void> => {
			const pc = peerConnectionRef.current;
			if (pc?.remoteDescription) {
				try {
					await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
				} catch (error) {
					console.error('Failed to add ICE candidate:', error);
				}
			}
		};

		const handlePartnerDisconnected = (): void => {
			console.log('Partner disconnected');
			closePeerConnection();
			setState('waiting');
		};

		// Register event listeners
		on('userMatched', handleUserMatched);
		on('offer', handleOffer);
		on('answer', handleAnswer);
		on('candidate', handleCandidate);
		on('partnerDisconnected', handlePartnerDisconnected);

		return () => {
			off('userMatched', handleUserMatched);
			off('offer', handleOffer);
			off('answer', handleAnswer);
			off('candidate', handleCandidate);
			off('partnerDisconnected', handlePartnerDisconnected);
		};
	}, [on, off, emit, setupPeerConnection, closePeerConnection]);

	// Initialize media on mount
	useEffect(() => {
		initializeMedia();

		return () => {
			cleanupMedia();
			closePeerConnection();
		};
	}, [initializeMedia, cleanupMedia, closePeerConnection]);

	// Button handlers
	const handleStart = (): void => {
		if (state === 'idle' || state === 'error') {
			initializeMedia();
		}
	};

	const handleStop = (): void => {
		cleanupMedia();
		closePeerConnection();
		setState('idle');
	};

	const handleSkip = (): void => {
		closePeerConnection();
		setState('waiting');
		emit('skip');
	};

	return (
		<div className="flex flex-col h-screen bg-black text-white overflow-hidden">
			{/* Header */}
			<header className="flex items-center justify-center gap-3 py-4 px-4">
				<Tv size={28} strokeWidth={2} className="sm:w-8 sm:h-8" />
				<h1 className="text-3xl sm:text-4xl font-bold">Guff TV</h1>
			</header>

			{/* Video Grid */}
			<main className="flex-1 flex items-center justify-center px-4 sm:px-8 overflow-hidden">
				<div className="flex flex-col sm:grid sm:grid-cols-2 gap-3 sm:gap-4 w-full max-w-6xl h-full sm:h-auto">
					{/* Remote Video */}
					<div className="relative flex-1 sm:flex-none">
						<video
							ref={remoteVideoRef}
							autoPlay
							playsInline
							className="w-full h-full sm:aspect-video bg-gray-900 rounded-lg object-cover"
						/>
						{!remoteStream && (
							<div className="absolute inset-0 flex items-center justify-center text-gray-400">
								{state === 'waiting'
									? 'Finding someone...'
									: 'Press Start to begin'}
							</div>
						)}
					</div>

					{/* Local Video */}
					<div className="relative sm:flex-none">
						<video
							ref={localVideoRef}
							autoPlay
							muted
							playsInline
							className="w-full h-full sm:aspect-video bg-gray-900 rounded-lg object-cover"
						/>
					</div>
				</div>
			</main>

			{/* Controls */}
			<footer className="flex justify-center items-center gap-2 sm:gap-4 p-4 sm:pb-8">
				<button
					onClick={handleStart}
					disabled={state === 'waiting' || state === 'connected'}
					className="bg-white text-black px-4 sm:px-6 py-2.5 sm:py-3 flex items-center gap-1.5 sm:gap-2 rounded-lg font-medium hover:bg-gray-100 transition-colors text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
				>
					<Play size={18} className="sm:w-5 sm:h-5" />
					<span>Start</span>
				</button>

				<button
					onClick={handleStop}
					disabled={state === 'idle'}
					className="bg-white text-black px-4 sm:px-6 py-2.5 sm:py-3 flex items-center gap-1.5 sm:gap-2 rounded-lg font-medium hover:bg-gray-100 transition-colors text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
				>
					<Square size={18} className="sm:w-5 sm:h-5" />
					<span>Stop</span>
				</button>

				<button
					onClick={handleSkip}
					disabled={state !== 'connected'}
					className="bg-white text-black px-4 sm:px-6 py-2.5 sm:py-3 flex items-center gap-1.5 sm:gap-2 rounded-lg font-medium hover:bg-gray-100 transition-colors text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
				>
					<span>Skip</span>
					<ArrowRightToLine size={18} className="sm:w-5 sm:h-5" />
				</button>

				{/* Status Indicator */}
				<div className="flex items-center ml-4">
					<div
						className={`w-3 h-3 rounded-full mr-2 ${
							state === 'connected'
								? 'bg-green-500'
								: state === 'error'
									? 'bg-red-500'
									: state === 'waiting'
										? 'bg-yellow-500'
										: 'bg-gray-500'
						}`}
					/>
					<span className="text-gray-300 text-sm capitalize">{state}</span>
				</div>
			</footer>
		</div>
	);
}
