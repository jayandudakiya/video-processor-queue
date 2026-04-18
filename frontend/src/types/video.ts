export type VideoStatus = 'pending' | 'uploading' | 'converting' | 'completed' | 'failed' | 'cancelled';

export interface Video {
  _id: string;
  originalName: string;
  fileSize?: number;
  filePath: string;
  convertedFilePath?: string | null;
  status: VideoStatus;
  progress: number;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VideosResponsePayload {
  videos: Video[];
}

export interface VideoResponsePayload {
  video: Video;
}

export interface CancelVideoResponsePayload {
  cancelled: boolean;
  scope: 'active' | 'pending';
  video: Video | null;
}

export interface CancelAllVideosResponsePayload {
  cancelledCount: number;
  cancelledVideoIds: string[];
}

export interface RequestOtpResponsePayload {
  email: string;
  maskedEmail: string;
  expiresAt: string;
}

export interface VerifyOtpResponsePayload {
  email: string;
  verificationToken: string;
  expiresAt: string;
}

export interface ValidateEmailSessionResponsePayload {
  email: string;
  expiresAt: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  message?: string;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  details?: unknown;
}
