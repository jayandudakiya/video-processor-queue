import { memo, useCallback, useMemo, useState } from 'react';
import { Download, Film, Loader2, RefreshCw, X } from 'lucide-react';
import type { Video } from '../types/video';
import {
  downloadFileFromUrl,
  getReadableErrorMessage,
  getVideoDownloadUrl
} from '../services/api';
import { useVideoStore } from '../store/videoStore';
import { ConfirmDialog } from './ConfirmDialog';
import { StatusBadge } from './StatusBadge';
import { Button } from './ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/Card';
import { Progress } from './ui/Progress';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/Tooltip';

interface VideoListProps {
  activeNotificationEmail: string | null;
  videos: Video[];
  isLoading: boolean;
  onRetry: () => void;
}

interface SingleCancelRequest {
  type: 'single';
  videoId: string;
  videoName: string;
  videoStatus: 'pending' | 'converting';
}

interface CancelAllRequest {
  type: 'all';
  pendingCount: number;
  convertingCount: number;
}

type ConfirmRequest = SingleCancelRequest | CancelAllRequest | null;

const isCancelableStatus = (video: Video): boolean =>
  video.status === 'pending' || video.status === 'converting';

const hasDownloadableOutput = (video: Video): boolean =>
  video.status === 'completed' && Boolean(video.convertedFilePath);

const buildDownloadFileName = (video: Video): string => {
  const parsedName = video.originalName.split('.').slice(0, -1).join('.') || video.originalName;
  const safeName = parsedName
    .trim()
    .replace(/[^a-zA-Z0-9-_ ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return `${safeName || `video-${video._id}`}.mp4`;
};

const resolveProgress = (video: Video): number => {
  if (video.status === 'completed') {
    return 100;
  }

  if (video.status === 'pending' || video.status === 'uploading') {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(video.progress || 0)));
};

const formatDateTime = (isoValue: string): string => {
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) {
    return 'n/a';
  }

  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    month: 'short',
    day: '2-digit'
  }).format(date);
};

const formatBytes = (bytes?: number): string => {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes < 0) {
    return 'n/a';
  }

  if (bytes === 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  const decimals = value >= 100 || index === 0 ? 0 : 1;

  return `${value.toFixed(decimals)} ${units[index]}`;
};

interface VideoRowProps {
  video: Video;
  isActionPending: boolean;
  isDownloadPending: boolean;
  onRequestCancel: (video: Video) => void;
  onDownload: (video: Video) => void;
}

const VideoRow = memo(function VideoRow({
  video,
  isActionPending,
  isDownloadPending,
  onRequestCancel,
  onDownload
}: VideoRowProps) {
  const progressValue = useMemo(() => resolveProgress(video), [video]);
  const updatedAt = useMemo(() => formatDateTime(video.updatedAt), [video.updatedAt]);
  const formattedSize = useMemo(() => formatBytes(video.fileSize), [video.fileSize]);
  const canCancel = isCancelableStatus(video);
  const canDownload = hasDownloadableOutput(video);
  const cancelLabel = video.status === 'pending' ? 'Cancel queued video' : 'Cancel conversion';
  const shouldShowProgress = video.status !== 'cancelled';

  return (
    <div className="rounded-lg border border-border/70 bg-background/70 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{video.originalName}</p>
          <p className="text-xs text-muted-foreground">Last update: {updatedAt}</p>
          <p className="text-xs text-muted-foreground">Size: {formattedSize}</p>
          {video.status === 'failed' && video.errorMessage && (
            <p className="mt-2 text-xs text-destructive">{video.errorMessage}</p>
          )}
          {video.status === 'cancelled' && video.errorMessage && (
            <p className="mt-2 text-xs text-muted-foreground">{video.errorMessage}</p>
          )}
        </div>

        <div className="flex items-center gap-1.5 self-start sm:self-auto">
          <StatusBadge status={video.status} />

          {canDownload && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 rounded-full text-primary hover:bg-primary/10 hover:text-primary"
                  disabled={isActionPending || isDownloadPending}
                  onClick={() => onDownload(video)}
                  aria-label={`Download MP4: ${video.originalName}`}
                >
                  {isDownloadPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>Download MP4</TooltipContent>
            </Tooltip>
          )}

          {canCancel && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={isActionPending || isDownloadPending}
                  onClick={() => onRequestCancel(video)}
                  aria-label={`${cancelLabel}: ${video.originalName}`}
                >
                  <X className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{cancelLabel}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {shouldShowProgress && (
        <div className="mt-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Progress</span>
            <span>{progressValue}%</span>
          </div>
          <Progress value={progressValue} />
        </div>
      )}
    </div>
  );
});

export const VideoList = memo(function VideoList({
  activeNotificationEmail,
  videos,
  isLoading,
  onRetry
}: VideoListProps) {
  const cancelVideoById = useVideoStore((state) => state.cancelVideoById);
  const cancelAllQueuedVideos = useVideoStore((state) => state.cancelAllQueuedVideos);
  const cancellingVideoIds = useVideoStore((state) => state.cancellingVideoIds);
  const isCancellingAll = useVideoStore((state) => state.isCancellingAll);
  const setError = useVideoStore((state) => state.setError);

  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest>(null);
  const [downloadingVideoIds, setDownloadingVideoIds] = useState<string[]>([]);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const hasActiveNotificationEmail = Boolean(activeNotificationEmail);

  const sortedVideos = useMemo(
    () => [...videos].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [videos]
  );

  const activeCount = useMemo(
    () => sortedVideos.filter((video) => ['pending', 'uploading', 'converting'].includes(video.status)).length,
    [sortedVideos]
  );

  const processingVideos = useMemo(
    () => sortedVideos.filter((video) => ['pending', 'uploading', 'converting'].includes(video.status)),
    [sortedVideos]
  );

  const completedAndOtherVideos = useMemo(
    () => sortedVideos.filter((video) => !['pending', 'uploading', 'converting'].includes(video.status)),
    [sortedVideos]
  );

  const pendingCount = useMemo(
    () => sortedVideos.filter((video) => video.status === 'pending').length,
    [sortedVideos]
  );

  const convertingCount = useMemo(
    () => sortedVideos.filter((video) => video.status === 'converting').length,
    [sortedVideos]
  );

  const downloadableVideos = useMemo(
    () => sortedVideos.filter((video) => hasDownloadableOutput(video)),
    [sortedVideos]
  );

  const isConfirmPending = useMemo(() => {
    if (!confirmRequest) {
      return false;
    }

    if (confirmRequest.type === 'all') {
      return isCancellingAll;
    }

    return cancellingVideoIds.includes(confirmRequest.videoId);
  }, [cancellingVideoIds, confirmRequest, isCancellingAll]);

  const handleRequestCancel = useCallback((video: Video) => {
    if (video.status !== 'pending' && video.status !== 'converting') {
      return;
    }

    setConfirmRequest({
      type: 'single',
      videoId: video._id,
      videoName: video.originalName,
      videoStatus: video.status
    });
  }, []);

  const handleRequestCancelAll = useCallback(() => {
    if (pendingCount + convertingCount === 0) {
      return;
    }

    setConfirmRequest({
      type: 'all',
      pendingCount,
      convertingCount
    });
  }, [convertingCount, pendingCount]);

  const handleCloseDialog = useCallback(() => {
    if (isConfirmPending) {
      return;
    }

    setConfirmRequest(null);
  }, [isConfirmPending]);

  const handleConfirmAction = useCallback(async () => {
    if (!confirmRequest) {
      return;
    }

    try {
      if (confirmRequest.type === 'single') {
        await cancelVideoById(confirmRequest.videoId);
      } else {
        await cancelAllQueuedVideos();
      }
    } finally {
      setConfirmRequest(null);
    }
  }, [cancelAllQueuedVideos, cancelVideoById, confirmRequest]);

  const handleDownloadVideo = useCallback((video: Video) => {
    if (!hasDownloadableOutput(video)) {
      return;
    }

    const normalizedVideoId = String(video._id);
    if (downloadingVideoIds.includes(normalizedVideoId) || isDownloadingAll) {
      return;
    }

    setDownloadingVideoIds((currentIds) => [...currentIds, normalizedVideoId]);
    setError(null);

    void downloadFileFromUrl(getVideoDownloadUrl(video._id), buildDownloadFileName(video))
      .catch((error) => {
        setError(getReadableErrorMessage(error));
      })
      .finally(() => {
        setDownloadingVideoIds((currentIds) =>
          currentIds.filter((queuedVideoId) => queuedVideoId !== normalizedVideoId)
        );
      });
  }, [downloadingVideoIds, isDownloadingAll, setError]);

  const handleDownloadAll = useCallback(async () => {
    if (downloadableVideos.length === 0 || isDownloadingAll) {
      return;
    }

    setIsDownloadingAll(true);
    setError(null);

    try {
      for (const video of downloadableVideos) {
        setDownloadingVideoIds((currentIds) => [...new Set([...currentIds, video._id])]);
        await downloadFileFromUrl(getVideoDownloadUrl(video._id), buildDownloadFileName(video));
        setDownloadingVideoIds((currentIds) =>
          currentIds.filter((queuedVideoId) => queuedVideoId !== video._id)
        );
      }
    } catch (error) {
      setError(getReadableErrorMessage(error));
    } finally {
      setDownloadingVideoIds([]);
      setIsDownloadingAll(false);
    }
  }, [downloadableVideos, isDownloadingAll, setError]);

  const confirmTitle = !confirmRequest
    ? ''
    : confirmRequest.type === 'single'
      ? `Cancel ${confirmRequest.videoStatus === 'pending' ? 'queued video' : 'active conversion'}?`
      : 'Cancel all active and pending videos?';

  const confirmDescription = !confirmRequest
    ? ''
    : confirmRequest.type === 'single'
      ? confirmRequest.videoStatus === 'pending'
        ? `"${confirmRequest.videoName}" will be removed from the queue and marked as cancelled.`
        : `"${confirmRequest.videoName}" will stop converting immediately, any partial MP4 will be removed, and the next queued job can continue.`
      : `This will cancel ${confirmRequest.pendingCount} pending video(s) and ${confirmRequest.convertingCount} active conversion(s).`;

  const confirmLabel = !confirmRequest
    ? 'Confirm'
    : confirmRequest.type === 'single'
      ? 'Confirm Cancel'
      : 'Cancel All';

  return (
    <TooltipProvider>
      <div className="space-y-4">
        <Card className="w-full">
          <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Film className="h-5 w-5 text-primary" />
                Processing Queue
              </CardTitle>
              <CardDescription>
                {!hasActiveNotificationEmail
                  ? 'Verify a notification email to view that email\'s queue.'
                  : activeCount > 0
                  ? `${activeCount} video(s) currently uploading, pending, or converting.`
                  : 'No active jobs. Upload videos to start processing.'}
              </CardDescription>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full border-destructive/25 text-destructive hover:bg-destructive/10 hover:text-destructive sm:w-auto"
                disabled={!hasActiveNotificationEmail || pendingCount + convertingCount === 0 || isCancellingAll}
                onClick={handleRequestCancelAll}
              >
                <X className="mr-2 h-4 w-4" />
                {isCancellingAll ? 'Cancelling...' : 'Cancel All'}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={onRetry}
                aria-label="Refresh queue"
                disabled={!hasActiveNotificationEmail}
                className="self-end sm:self-auto"
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>

          <CardContent>
            {!hasActiveNotificationEmail ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                Clear email hides its videos. Verify an email again to see that email&apos;s queue.
              </div>
            ) : isLoading && sortedVideos.length === 0 ? (
              <div className="rounded-lg border border-border/70 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                Loading videos...
              </div>
            ) : processingVideos.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                No videos are processing right now.
              </div>
            ) : (
              <div className="space-y-3">
                {processingVideos.map((video) => (
                  <VideoRow
                    key={video._id}
                    video={video}
                    isActionPending={isCancellingAll || cancellingVideoIds.includes(video._id)}
                    isDownloadPending={isDownloadingAll || downloadingVideoIds.includes(video._id)}
                    onRequestCancel={handleRequestCancel}
                    onDownload={handleDownloadVideo}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="w-full">
          <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Download className="h-5 w-5 text-primary" />
                Completed / Others
              </CardTitle>
              <CardDescription>
                {!hasActiveNotificationEmail
                  ? 'Verify a notification email to view its previous uploads.'
                  : completedAndOtherVideos.length > 0
                  ? `${completedAndOtherVideos.length} processed, cancelled, or failed video(s) in history.`
                  : 'Completed, failed, and cancelled videos will appear here.'}
              </CardDescription>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="w-full border-primary/20 text-primary hover:bg-primary/10 hover:text-primary sm:w-auto"
                disabled={!hasActiveNotificationEmail || downloadableVideos.length === 0 || isDownloadingAll}
                onClick={() => {
                  void handleDownloadAll();
                }}
              >
                {isDownloadingAll ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                {isDownloadingAll ? 'Downloading...' : 'Download All'}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={onRetry}
                aria-label="Refresh completed and history"
                disabled={!hasActiveNotificationEmail}
                className="self-end sm:self-auto"
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>

          <CardContent>
            {!hasActiveNotificationEmail ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                If you verify the same email again later, its older videos will show here again.
              </div>
            ) : completedAndOtherVideos.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                No completed or historical videos yet.
              </div>
            ) : (
              <div className="space-y-3">
                {completedAndOtherVideos.map((video) => (
                  <VideoRow
                    key={video._id}
                    video={video}
                    isActionPending={isCancellingAll || cancellingVideoIds.includes(video._id)}
                    isDownloadPending={isDownloadingAll || downloadingVideoIds.includes(video._id)}
                    onRequestCancel={handleRequestCancel}
                    onDownload={handleDownloadVideo}
                  />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(confirmRequest)}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={confirmLabel}
        isPending={isConfirmPending}
        onConfirm={() => {
          void handleConfirmAction();
        }}
        onClose={handleCloseDialog}
      />
    </TooltipProvider>
  );
});
