import { useCallback, useEffect, useMemo } from 'react';
import { Activity, CheckCircle2, Clock3, XCircle } from 'lucide-react';
import { ErrorBanner } from '../components/ErrorBanner';
import { Upload } from '../components/Upload';
import { VideoList } from '../components/VideoList';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent } from '../components/ui/Card';
import { useVideoStore } from '../store/videoStore';

const POLL_INTERVAL_MS = 3000;

export function Home() {
  const videos = useVideoStore((state) => state.videos);
  const activeNotificationEmail = useVideoStore((state) => state.activeNotificationEmail);
  const isLoading = useVideoStore((state) => state.isLoading);
  const error = useVideoStore((state) => state.error);
  const fetchVideos = useVideoStore((state) => state.fetchVideos);
  const clearError = useVideoStore((state) => state.clearError);

  useEffect(() => {
    void fetchVideos();
  }, [activeNotificationEmail, fetchVideos]);

  useEffect(() => {
    if (!activeNotificationEmail) {
      return undefined;
    }

    const intervalId = setInterval(() => {
      void fetchVideos({ silent: true });
    }, POLL_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [activeNotificationEmail, fetchVideos]);

  const stats = useMemo(() => {
    return {
      total: videos.length,
      active: videos.filter((video) => ['pending', 'uploading', 'converting'].includes(video.status)).length,
      completed: videos.filter((video) => video.status === 'completed').length,
      failed: videos.filter((video) => video.status === 'failed').length
    };
  }, [videos]);

  const handleUploadCompleted = useCallback(() => {
    void fetchVideos({ silent: true });
  }, [fetchVideos]);

  const handleRetry = useCallback(() => {
    void fetchVideos({ silent: true });
  }, [fetchVideos]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6">
        <header className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Live processing dashboard</p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Video Processing Pipeline</h1>
            <p className="text-sm text-muted-foreground sm:text-base">
              Upload multiple videos, process one conversion at a time, and track progress live.
            </p>
          </div>

          <Card>
            <CardContent className="grid grid-cols-2 gap-3 pt-6 sm:grid-cols-4">
              <div className="rounded-md border border-border/70 bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Total</p>
                <p className="mt-1 flex items-center gap-1 text-lg font-semibold">
                  <Activity className="h-4 w-4 text-primary" />
                  {stats.total}
                </p>
              </div>
              <div className="rounded-md border border-border/70 bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Active</p>
                <p className="mt-1 flex items-center gap-1 text-lg font-semibold">
                  <Clock3 className="h-4 w-4 text-amber-500" />
                  {stats.active}
                </p>
              </div>
              <div className="rounded-md border border-border/70 bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Completed</p>
                <p className="mt-1 flex items-center gap-1 text-lg font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                  {stats.completed}
                </p>
              </div>
              <div className="rounded-md border border-border/70 bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Failed</p>
                <p className="mt-1 flex items-center gap-1 text-lg font-semibold">
                  <XCircle className="h-4 w-4 text-red-600" />
                  {stats.failed}
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="flex items-center gap-2">
            <Badge variant="secondary">Auto refresh: 3s</Badge>
            <Badge variant={stats.active > 0 ? 'warning' : 'success'}>
              {stats.active > 0 ? 'Queue running' : 'Idle'}
            </Badge>
            <Badge variant={activeNotificationEmail ? 'info' : 'secondary'}>
              {activeNotificationEmail ? `Viewing: ${activeNotificationEmail}` : 'No email selected'}
            </Badge>
          </div>
        </header>

        {error && <ErrorBanner message={error} onClose={clearError} />}

        <section className="grid gap-6 lg:grid-cols-2">
          <Upload onUploadCompleted={handleUploadCompleted} />
          <VideoList
            activeNotificationEmail={activeNotificationEmail}
            videos={videos}
            isLoading={isLoading}
            onRetry={handleRetry}
          />
        </section>
      </div>
    </div>
  );
}
