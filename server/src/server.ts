import express from 'express';
import http from 'http';
import cors from 'cors';
import { setupWebSocket } from './websocket/callHandler';
import { env } from './config/env';

const app = express();
app.use(cors({ origin: env.CLIENT_URL }));
app.use(express.json());

const server = http.createServer(app);

// Initialize WebSocket server
setupWebSocket(server);

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

server.listen(env.PORT, () => {
  console.log(`Server running on port ${env.PORT}`);
});
