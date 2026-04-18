# Video Processor

Production-style video processing application with:
- Frontend: React + Vite + TypeScript + Tailwind + shadcn UI + Zustand
- Backend: Node.js + Express + MongoDB (Mongoose)
- Queue: In-memory FIFO (`queue` + `isProcessing`)
- Conversion: FFmpeg via `fluent-ffmpeg` + `ffmpeg-static`
- Notifications: Nodemailer

## Quick Start

### Install

```bash
cd backend
pnpm install

cd ../frontend
pnpm install
```

### Run Project

Start the backend and frontend in separate terminals.

Backend:

```bash
cd backend
pnpm dev
```

Frontend:

```bash
cd frontend
pnpm dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:5000`

## Features

- Multi-file video upload (`POST /api/videos/upload`)
- File type and file size validation on frontend and backend
- MongoDB video metadata with strict status lifecycle
- In-memory scheduler with one-at-a-time conversion
- FFmpeg conversion to MP4 (`/uploads/converted`)
- Live progress persistence (0-100) from FFmpeg progress events
- Start/completion email notifications (graceful fallback to logs)
- Structured backend error responses
- Frontend polling every 3 seconds with status badges and progress bars
- Upload spam prevention via debounced action + disabled upload button

## Status Flow

`uploading -> pending -> converting -> completed`

If conversion fails:

`failed`

## Project Structure

```text
video-processor/
|-- backend/
|   |-- src/
|   |   |-- config/
|   |   |-- controllers/
|   |   |-- middleware/
|   |   |-- models/
|   |   |-- queue/
|   |   |-- routes/
|   |   |-- services/
|   |   `-- utils/
|   |-- .env.example
|   |-- package.json
|   `-- server.js
|-- frontend/
|   |-- src/
|   |   |-- components/
|   |   |-- pages/
|   |   |-- services/
|   |   |-- store/
|   |   `-- types/
|   |-- .env.example
|   `-- package.json
`-- README.md
```

## Development Environment

- IDE: No specific IDE is required for this project
- Recommended IDE: Visual Studio Code
- Package manager: `pnpm`

## Backend API

- Base URL: `http://localhost:5000`

- `POST /api/videos/upload`
  - Multipart field: `videos`
  - Multiple files supported
  - Validates file type + size
  - Stores metadata and enqueues jobs
- `POST /api/videos/cancel-all`
  - Cancels all queued videos that have not started converting
- `GET /api/videos/`
  - Returns all videos with status and progress
- `POST /api/videos/:id/cancel`
  - Cancels one queued video by id
- `GET /api/videos/:id/download`
  - Downloads the converted video file by id
- `GET /api/videos/:id`
  - Returns one video by id
- `POST /api/notifications/request-otp`
  - Sends an email OTP for notification verification
- `POST /api/notifications/verify-otp`
  - Verifies the submitted email OTP
- `GET /uploads/:filename`
  - Serves uploaded or converted files as static assets

## Error Response Shape

```json
{
  "success": false,
  "message": "Error message",
  "details": {}
}
```

## Setup

### 1) Install dependencies

```bash
cd backend
pnpm install

cd ../frontend
pnpm install
```

### 2) Configure environment

Backend:

```bash
cd backend
cp .env.example .env
```

Frontend:

```bash
cd frontend
cp .env.example .env
```

### 3) MongoDB

Make sure MongoDB is running locally and `MONGODB_URI` in `backend/.env` is valid.

### 4) FFmpeg setup

No separate FFmpeg installation is required. The backend uses the bundled binary from `ffmpeg-static`, so the same setup works across local, staging, Docker, and production environments.

### 5) Run backend

```bash
cd backend
pnpm dev
```

### 6) Run frontend

```bash
cd frontend
pnpm dev
```

Frontend default URL: `http://localhost:5173`

## Queue Design

- `let queue = []`
- `let isProcessing = false`
- `enqueue(videoId)` pushes to FIFO queue and triggers processing
- `processNext()` locks processing, converts one video, then auto-triggers next
- Exactly one conversion runs at a time

## Implementation Notes

- In-memory queue is intentionally simple and not durable across restarts
- On server boot, stale `pending/uploading/converting` jobs are rehydrated into queue
- To scale in production: move queue to Redis/BullMQ and add workers
