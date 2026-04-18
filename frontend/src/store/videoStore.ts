import type { AxiosProgressEvent } from 'axios';
import { create } from 'zustand';
import {
  cancelAllVideosApi,
  cancelVideoApi,
  fetchVideosApi,
  getReadableErrorMessage,
  uploadVideosApi
} from '../services/api';
import type { Video } from '../types/video';

interface FetchOptions {
  silent?: boolean;
}

interface UploadNotificationOptions {
  notificationEmail: string;
  verificationToken: string;
}

interface VideoStoreState {
  videos: Video[];
  activeNotificationEmail: string | null;
  isLoading: boolean;
  isUploading: boolean;
  uploadProgress: number;
  cancellingVideoIds: string[];
  isCancellingAll: boolean;
  error: string | null;
  setActiveNotificationEmail: (email: string | null) => void;
  fetchVideos: (options?: FetchOptions) => Promise<void>;
  uploadVideos: (
    files: File[],
    notificationOptions: UploadNotificationOptions,
    onUploadProgress?: (event: AxiosProgressEvent) => void
  ) => Promise<void>;
  cancelVideoById: (videoId: string) => Promise<void>;
  cancelAllQueuedVideos: () => Promise<void>;
  setError: (message: string | null) => void;
  clearError: () => void;
}

export const useVideoStore = create<VideoStoreState>((set, get) => ({
  videos: [],
  activeNotificationEmail: null,
  isLoading: false,
  isUploading: false,
  uploadProgress: 0,
  cancellingVideoIds: [],
  isCancellingAll: false,
  error: null,

  setActiveNotificationEmail: (email) => {
    const normalizedEmail = typeof email === 'string' && email.trim().length > 0 ? email.trim().toLowerCase() : null;

    set({
      activeNotificationEmail: normalizedEmail,
      videos: normalizedEmail ? get().videos : [],
      error: null
    });
  },

  fetchVideos: async (options = {}) => {
    const activeNotificationEmail = get().activeNotificationEmail;

    if (!options.silent) {
      set({ isLoading: true });
    }

    if (!activeNotificationEmail) {
      set({ videos: [], error: null });

      if (!options.silent) {
        set({ isLoading: false });
      }

      return;
    }

    try {
      const videos = await fetchVideosApi(activeNotificationEmail);

      if (get().activeNotificationEmail !== activeNotificationEmail) {
        return;
      }

      set({ videos, error: null });
    } catch (error) {
      if (get().activeNotificationEmail !== activeNotificationEmail) {
        return;
      }

      set({ error: getReadableErrorMessage(error) });
    } finally {
      if (!options.silent && get().activeNotificationEmail === activeNotificationEmail) {
        set({ isLoading: false });
      }
    }
  },

  uploadVideos: async (files, notificationOptions, externalProgressHandler) => {
    if (get().isUploading) {
      return;
    }

    set({ isUploading: true, uploadProgress: 0, error: null });

    try {
      await uploadVideosApi(files, notificationOptions, (event) => {
        const total = event.total || 1;
        const progress = Math.max(0, Math.min(100, Math.round((event.loaded * 100) / total)));
        set({ uploadProgress: progress });

        if (externalProgressHandler) {
          externalProgressHandler(event);
        }
      });

      set({ uploadProgress: 100 });
      await get().fetchVideos({ silent: true });
    } catch (error) {
      const message = getReadableErrorMessage(error);
      set({ error: message });
      throw error;
    } finally {
      set({ isUploading: false });
    }
  },

  cancelVideoById: async (videoId) => {
    const normalizedVideoId = String(videoId);

    if (get().cancellingVideoIds.includes(normalizedVideoId) || get().isCancellingAll) {
      return;
    }

    set((state) => ({
      cancellingVideoIds: [...state.cancellingVideoIds, normalizedVideoId],
      error: null
    }));

    try {
      await cancelVideoApi(normalizedVideoId);
      await get().fetchVideos({ silent: true });
    } catch (error) {
      const message = getReadableErrorMessage(error);
      set({ error: message });
      throw error;
    } finally {
      set((state) => ({
        cancellingVideoIds: state.cancellingVideoIds.filter((queuedVideoId) => queuedVideoId !== normalizedVideoId)
      }));
    }
  },

  cancelAllQueuedVideos: async () => {
    if (get().isCancellingAll) {
      return;
    }

    set({ isCancellingAll: true, error: null });

    try {
      await cancelAllVideosApi();
      await get().fetchVideos({ silent: true });
    } catch (error) {
      const message = getReadableErrorMessage(error);
      set({ error: message });
      throw error;
    } finally {
      set({ isCancellingAll: false, cancellingVideoIds: [] });
    }
  },

  setError: (message) => set({ error: message }),
  clearError: () => set({ error: null })
}));
