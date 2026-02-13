import express from 'express';
import { createServer } from 'http';
import { Server, Socket } from 'socket.io';

const app = express();
const server = createServer(app);
const io = new Server(server, {
	cors: {
		origin: '*',
		methods: ['GET', 'POST'],
	},
});

// Store waiting users and active pairs
const waitingUsers = new Set();
const pairs = new Map();

function matchUsers() {
	if (waitingUsers.size < 2) return;

	const usersArray = Array.from(waitingUsers);

	// Random matchmaking: shuffle and pick first two
	const shuffled = usersArray.sort(() => Math.random() - 0.5);
	const user1 = shuffled[0];
	const user2 = shuffled[1];

	// Remove from waiting queue
	waitingUsers.delete(user1);
	waitingUsers.delete(user2);

	// Create bidirectional pair mapping
	pairs.set(user1, user2);
	pairs.set(user2, user1);

	// Notify both users of successful match
	io.to(user1).emit('userMatched', { peerId: user2 });
	io.to(user2).emit('userMatched', { peerId: user1 });

	console.log(`Matched users: ${user1} <-> ${user2}`);
}

// Disconnect a pair and notify partner

function disconnectPair(socketId) {
	const partnerId = pairs.get(socketId);

	if (partnerId) {
		pairs.delete(socketId);
		pairs.delete(partnerId);
		io.to(partnerId).emit('partnerDisconnected');
	}
}

// Forward signaling data to partner
function forwardToPartner(socket, event, data) {
	const partnerId = pairs.get(socket.id);
	if (partnerId) {
		io.to(partnerId).emit(event, data);
	}
}

// Socket.IO connection handling
io.on('connection', (socket) => {
	console.log(`User connected: ${socket.id}`);

	// Add user to waiting queue and attempt matching
	waitingUsers.add(socket.id);
	matchUsers();

	// WebRTC signaling handlers
	socket.on('offer', (data) => forwardToPartner(socket, 'offer', data));
	socket.on('answer', (data) => forwardToPartner(socket, 'answer', data));
	socket.on('candidate', (data) => forwardToPartner(socket, 'candidate', data));

	// Skip/Next handler
	socket.on('skip', () => {
		disconnectPair(socket.id);
		waitingUsers.add(socket.id);
		matchUsers();
	});

	// Disconnect handler
	socket.on('disconnect', () => {
		console.log(`User disconnected: ${socket.id}`);
		waitingUsers.delete(socket.id);
		disconnectPair(socket.id);
	});
});

// REST API endpoints
app.use(express.json());

app.get('/', (_, res) => {
	res.send('GuffTV Signaling Server is running!');
});

app.get('/stats', (_, res) => {
	res.json({
		waitingUsers: waitingUsers.size,
		activePairs: pairs.size / 2,
		totalConnections: io.engine.clientsCount,
	});
});

// Health check endpoint
app.get('/health', (_, res) => {
	res.status(200).json({ status: 'ok' });
});

const PORT = process.env.PORT || 4000;

server.listen(PORT, () => {
	console.log(`GuffTV Signaling Server running at http://localhost:${PORT}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
	console.log('SIGTERM received, closing server...');
	server.close(() => {
		console.log('Server closed');
		process.exit(0);
	});
});
