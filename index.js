import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import { Server } from 'socket.io';

import connectDB from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import patientRoutes from './routes/patientRoutes.js';
import clinicRoutes from './routes/clinicRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import { apiLimiter } from './middleware/rateLimitMiddleware.js';

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

const clientOrigin = process.env.CLIENT_URL || 'http://localhost:3000';

// Optional Socket.IO server for real-time queue updates
const io = new Server(server, {
  cors: {
    origin: clientOrigin,
    credentials: true,
  },
});

app.set('io', io);

io.on('connection', (socket) => {
  socket.on('disconnect', () => { });
});

// Core middleware
app.use(
  cors({
    origin: clientOrigin,
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API rate limiting (global baseline; skips /api/health)
app.use('/api', apiLimiter);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/clinic', clinicRoutes);
app.use('/api/ai', aiRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.originalUrl}` });
});

// Global error handler
app.use((err, req, res, next) => {
  if (err.name === 'ValidationError') {
    const firstMessage = Object.values(err.errors || {})[0]?.message || err.message;
    return res.status(400).json({ message: firstMessage });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({ message: `Invalid ${err.path}: ${err.value}` });
  }

  if (err.code === 11000) {
    const duplicateField = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({ message: `Duplicate value for ${duplicateField}` });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error(err);
  }
  return res.status(statusCode).json({
    message: err.message || 'Internal Server Error',
  });
});

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    console.log('Starting Clinic Booking API server...');
    await connectDB();
    server.listen(PORT, () => {
      const env = process.env.NODE_ENV || 'development';
      console.log('------------------------------------------------');
      console.log(`Server running in ${env} mode`);
      console.log(`API URL:       http://localhost:${PORT}/api`);
      console.log(`Health Check:  http://localhost:${PORT}/api/health`);
      console.log(`Client Origin: ${clientOrigin}`);
      console.log('Socket.IO:     enabled (real-time queue updates)');
      console.log('Routes:        /api/auth, /api/patients, /api/clinic, /api/ai');
      console.log('------------------------------------------------');
    });
  } catch (err) {
    console.error(`Server startup failed: ${err.message}`);
    process.exit(1);
  }
};

const shutdown = async (signal) => {
  console.log(`${signal} received, shutting down gracefully...`);
  server.close(async () => {
    await mongoose.connection.close();
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer();
