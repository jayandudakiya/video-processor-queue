import axios, { type AxiosProgressEvent } from 'axios';
import type {
  ApiErrorResponse,
  ApiSuccessResponse,
  CancelAllVideosResponsePayload,
  CancelVideoResponsePayload,
  RequestOtpResponsePayload,
  ValidateEmailSessionResponsePayload,
  VerifyOtpResponsePayload,
  Video,
  VideosResponsePayload
} from '../types/video';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/videos';
const NOTIFICATION_API_BASE_URL =
  import.meta.env.VITE_NOTIFICATION_API_BASE_URL || 'http://localhost:5000/api/notifications';
export const MAX_UPLOAD_FILES = Number(import.meta.env.VITE_MAX_UPLOAD_FILES || 10);
export const MAX_UPLOAD_FILE_SIZE_MB = Number(import.meta.env.VITE_MAX_UPLOAD_FILE_SIZE_MB || 500);
export const MAX_UPLOAD_FILE_SIZE_BYTES = MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024;

const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.mov',
  '.avi',
  '.webm',
  '.flv',
  '.wmv',
  '.m4v',
  '.mpg',
  '.mpeg',
  '.3gp'
]);

const SUPPORTED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/x-matroska',
  'video/quicktime',
  'video/x-msvideo',
  'video/webm',
  'video/x-flv',
  'video/x-ms-wmv',
  'video/x-m4v',
  'video/mpeg',
  'video/3gpp'
]);

export class ApiClientError extends Error {
  statusCode?: number;
  details?: unknown;

  constructor(message: string, statusCode?: number, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000
});

const notificationApi = axios.create({
  baseURL: NOTIFICATION_API_BASE_URL,
  timeout: 30000
});

const getFileExtension = (fileName: string): string => {
  const extension = fileName.split('.').pop()?.trim().toLowerCase();
  return extension ? `.${extension}` : '';
};

const isVideoFile = (file: File): boolean => {
  const extension = getFileExtension(file.name);
  const mimeType = file.type.toLowerCase();
  const hasSupportedExtension = extension ? SUPPORTED_VIDEO_EXTENSIONS.has(extension) : false;
  const hasSupportedMimeType = mimeType.startsWith('video/') || SUPPORTED_VIDEO_MIME_TYPES.has(mimeType);
  return hasSupportedExtension || hasSupportedMimeType;
};

const formatSize = (sizeInBytes: number): string => `${Math.round(sizeInBytes / (1024 * 1024))}MB`;

export const getReadableErrorMessage = (error: unknown): string => {
  if (error instanceof ApiClientError) {
    return error.message;
  }

  if (axios.isAxiosError<ApiErrorResponse>(error)) {
    return error.response?.data?.message || error.message || 'Unexpected server error.';
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Unexpected server error.';
};

export const validateUploadFiles = (files: File[]): string | null => {
  if (files.length === 0) {
    return 'Select at least one video before uploading.';
  }

  if (files.length > MAX_UPLOAD_FILES) {
    return `Only ${MAX_UPLOAD_FILES} videos can be uploaded in one request.`;
  }

  const oversizedFile = files.find((file) => file.size > MAX_UPLOAD_FILE_SIZE_BYTES);
  if (oversizedFile) {
    return `"${oversizedFile.name}" exceeds the ${formatSize(MAX_UPLOAD_FILE_SIZE_BYTES)} size limit.`;
  }

  const unsupportedFile = files.find((file) => !isVideoFile(file));
  if (unsupportedFile) {
    return `"${unsupportedFile.name}" is not a supported video format.`;
  }

  return null;
};

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (!axios.isAxiosError<ApiErrorResponse>(error)) {
      return Promise.reject(error);
    }

    const message = error.response?.data?.message || error.message || 'Unexpected server error.';
    const statusCode = error.response?.status;
    const details = error.response?.data?.details;

    return Promise.reject(new ApiClientError(message, statusCode, details));
  }
);

notificationApi.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (!axios.isAxiosError<ApiErrorResponse>(error)) {
      return Promise.reject(error);
    }

    const message = error.response?.data?.message || error.message || 'Unexpected server error.';
    const statusCode = error.response?.status;
    const details = error.response?.data?.details;

    return Promise.reject(new ApiClientError(message, statusCode, details));
  }
);

export const fetchVideosApi = async (notificationEmail?: string | null): Promise<Video[]> => {
  const response = await api.get<ApiSuccessResponse<VideosResponsePayload>>('/', {
    params: notificationEmail
      ? {
          notificationEmail
        }
      : undefined
  });

  return response.data.data.videos;
};

export const cancelVideoApi = async (videoId: string): Promise<CancelVideoResponsePayload> => {
  const response = await api.post<ApiSuccessResponse<CancelVideoResponsePayload>>(`/${videoId}/cancel`);
  return response.data.data;
};

export const cancelAllVideosApi = async (): Promise<CancelAllVideosResponsePayload> => {
  const response = await api.post<ApiSuccessResponse<CancelAllVideosResponsePayload>>('/cancel-all');
  return response.data.data;
};

export const requestOtpApi = async (email: string): Promise<RequestOtpResponsePayload> => {
  const response = await notificationApi.post<ApiSuccessResponse<RequestOtpResponsePayload>>('/request-otp', {
    email
  });

  return response.data.data;
};

export const verifyOtpApi = async (email: string, otp: string): Promise<VerifyOtpResponsePayload> => {
  const response = await notificationApi.post<ApiSuccessResponse<VerifyOtpResponsePayload>>('/verify-otp', {
    email,
    otp
  });

  return response.data.data;
};

export const validateVerifiedEmailSessionApi = async (
  email: string,
  verificationToken: string
): Promise<ValidateEmailSessionResponsePayload> => {
  const response = await notificationApi.post<ApiSuccessResponse<ValidateEmailSessionResponsePayload>>(
    '/validate-session',
    {
      email,
      verificationToken
    }
  );

  return response.data.data;
};

export const uploadVideosApi = async (
  files: File[],
  notificationOptions: {
    notificationEmail: string;
    verificationToken: string;
  },
  onUploadProgress?: (event: AxiosProgressEvent) => void
): Promise<Video[]> => {
  const validationMessage = validateUploadFiles(files);
  if (validationMessage) {
    throw new ApiClientError(validationMessage, 400);
  }

  const formData = new FormData();
  formData.append('notificationEmail', notificationOptions.notificationEmail);
  formData.append('verificationToken', notificationOptions.verificationToken);
  files.forEach((file) => {
    formData.append('videos', file);
  });

  const response = await api.post<ApiSuccessResponse<VideosResponsePayload>>('/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress
  });

  return response.data.data.videos;
};

export const getVideoDownloadUrl = (videoId: string): string =>
  `${API_BASE_URL}/${videoId}/download`;

export const saveBlobAsFile = (blob: Blob, fileName: string): void => {
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    window.URL.revokeObjectURL(objectUrl);
  }, 0);
};

export const downloadFileFromUrl = async (downloadUrl: string, fileName: string): Promise<void> => {
  const response = await fetch(downloadUrl, {
    method: 'GET'
  });

  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const payload = await response.json() as ApiErrorResponse;
      throw new ApiClientError(payload.message || 'Download failed.', response.status, payload.details);
    }

    throw new ApiClientError(`Download failed with status ${response.status}.`, response.status);
  }

  const blob = await response.blob();
  saveBlobAsFile(blob, fileName);
};

export default api;
