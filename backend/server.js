require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const connectDB = require('./src/config/db');
const videoRoutes = require('./src/routes/videoRoutes');
const notificationRoutes = require('./src/routes/notificationRoutes');
const notFound = require('./src/middleware/notFound');
const { errorHandler } = require('./src/middleware/errorHandler');
const { rehydrateQueue } = require('./src/queue/videoQueue');

const BACKEND_ROOT = __dirname;
const UPLOADS_DIR = path.join(BACKEND_ROOT, 'uploads');
const CONVERTED_DIR = path.join(UPLOADS_DIR, 'converted');

const ensureDirectory = (directoryPath) => {
  if (!fs.existsSync(directoryPath)) {
    fs.mkdirSync(directoryPath, { recursive: true });
    console.log(`[Server] Created directory: ${directoryPath}`);
  }
};

ensureDirectory(UPLOADS_DIR);
ensureDirectory(CONVERTED_DIR);

const app = express();
const PORT = Number(process.env.PORT) || 5000;

// Middleware
app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

// Routes
app.use('/api/videos', videoRoutes);
app.use('/api/notifications', notificationRoutes);
app.use(notFound);
app.use(errorHandler);

const startServer = async () => {
  try {
    await connectDB();
    const rehydratedJobsCount = await rehydrateQueue();

    app.listen(PORT, () => {
      console.log(`[Server] Running on port ${PORT}`);
      console.log(`[Server] Scheduler initialized. Rehydrated jobs: ${rehydratedJobsCount}`);
    });
  } catch (error) {
    console.error('[Server] Failed to start:', error);
    process.exit(1);
  }
};

void startServer();
