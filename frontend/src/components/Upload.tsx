import {
  memo,
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react';
import { AlertCircle, FileVideo, Mail, ShieldCheck, UploadCloud, X } from 'lucide-react';
import {
  ApiClientError,
  getReadableErrorMessage,
  validateVerifiedEmailSessionApi,
  validateUploadFiles
} from '../services/api';
import {
  type VerifiedEmailSession,
  isExpiredIsoTimestamp,
  persistVerifiedEmail,
  readStoredVerifiedEmail
} from '../lib/verifiedEmailSession';
import { useVideoStore } from '../store/videoStore';
import type { VerifyOtpResponsePayload } from '../types/video';
import { EmailVerificationDialog } from './EmailVerificationDialog';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/Card';
import { Input } from './ui/Input';
import { Progress } from './ui/Progress';

interface UploadProps {
  onUploadCompleted: () => void;
}

const FILE_BUFFER_DEBOUNCE_MS = 180;
const UPLOAD_BUTTON_DEBOUNCE_MS = 180;

const fileSignature = (file: File): string => `${file.name}-${file.size}-${file.lastModified}`;

const formatBytes = (bytes: number): string => {
  if (bytes <= 0) {
    return '0B';
  }

  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return `${value.toFixed(index < 2 ? 0 : 1)}${units[index]}`;
};

export const Upload = memo(function Upload({ onUploadCompleted }: UploadProps) {
  const isUploading = useVideoStore((state) => state.isUploading);
  const uploadProgress = useVideoStore((state) => state.uploadProgress);
  const uploadVideos = useVideoStore((state) => state.uploadVideos);
  const setActiveNotificationEmail = useVideoStore((state) => state.setActiveNotificationEmail);
  const initialVerifiedEmailSessionRef = useRef<VerifiedEmailSession | null | undefined>(undefined);

  if (initialVerifiedEmailSessionRef.current === undefined) {
    initialVerifiedEmailSessionRef.current = readStoredVerifiedEmail();
  }

  const initialVerifiedEmailSession = initialVerifiedEmailSessionRef.current ?? null;

  const [isDragging, setIsDragging] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [verifiedEmailSession, setVerifiedEmailSession] = useState<VerifiedEmailSession | null>(
    initialVerifiedEmailSession
  );
  const [isCheckingVerifiedEmail, setIsCheckingVerifiedEmail] = useState(Boolean(initialVerifiedEmailSession));
  const [isVerificationDialogOpen, setIsVerificationDialogOpen] = useState(false);
  const [shouldUploadAfterVerification, setShouldUploadAfterVerification] = useState(false);
  const selectedFilesRef = useRef<File[]>([]);
  const verifiedEmailSessionRef = useRef<VerifiedEmailSession | null>(initialVerifiedEmailSession);
  const addFileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uploadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    selectedFilesRef.current = selectedFiles;
  }, [selectedFiles]);

  const syncVerifiedEmailSession = useCallback((session: VerifiedEmailSession | null) => {
    verifiedEmailSessionRef.current = session;
    setVerifiedEmailSession(session);
    persistVerifiedEmail(session);
    setActiveNotificationEmail(session?.email ?? null);
  }, [setActiveNotificationEmail]);

  useEffect(() => {
    if (verifiedEmailSession && isExpiredIsoTimestamp(verifiedEmailSession.expiresAt)) {
      syncVerifiedEmailSession(null);
      setIsCheckingVerifiedEmail(false);
    }
  }, [syncVerifiedEmailSession, verifiedEmailSession]);

  const appendFiles = useCallback((incomingFiles: File[]) => {
    if (incomingFiles.length === 0) {
      return;
    }

    const uniqueFiles = new Map<string, File>();
    selectedFilesRef.current.forEach((file) => {
      uniqueFiles.set(fileSignature(file), file);
    });
    incomingFiles.forEach((file) => {
      uniqueFiles.set(fileSignature(file), file);
    });

    const mergedFiles = [...uniqueFiles.values()];
    const validationMessage = validateUploadFiles(mergedFiles);
    if (validationMessage) {
      setLocalError(validationMessage);
      return;
    }

    setSelectedFiles(mergedFiles);
    setLocalError(null);
  }, []);

  const bufferIncomingFiles = useCallback((incomingFiles: File[]) => {
    if (addFileTimerRef.current) {
      clearTimeout(addFileTimerRef.current);
    }

    addFileTimerRef.current = setTimeout(() => {
      appendFiles(incomingFiles);
    }, FILE_BUFFER_DEBOUNCE_MS);
  }, [appendFiles]);

  const removeFile = useCallback((signature: string) => {
    setSelectedFiles((previous) => previous.filter((file) => fileSignature(file) !== signature));
  }, []);

  const resetSelection = useCallback(() => {
    setSelectedFiles([]);
    setLocalError(null);
  }, []);

  const clearVerifiedEmailSession = useCallback((options?: { clearError?: boolean }) => {
    syncVerifiedEmailSession(null);
    setIsCheckingVerifiedEmail(false);

    if (options?.clearError) {
      setLocalError(null);
    }
  }, [syncVerifiedEmailSession]);

  useEffect(() => {
    const storedSession = initialVerifiedEmailSessionRef.current;
    if (!storedSession) {
      setIsCheckingVerifiedEmail(false);
      return;
    }

    let isCancelled = false;

    const validateStoredSession = async () => {
      try {
        const response = await validateVerifiedEmailSessionApi(
          storedSession.email,
          storedSession.verificationToken
        );

        if (
          isCancelled ||
          !verifiedEmailSessionRef.current ||
          verifiedEmailSessionRef.current.verificationToken !== storedSession.verificationToken
        ) {
          return;
        }

        const nextSession: VerifiedEmailSession = {
          email: response.email,
          verificationToken: storedSession.verificationToken,
          expiresAt: response.expiresAt
        };

        setActiveNotificationEmail(response.email);

        if (
          nextSession.email !== verifiedEmailSessionRef.current.email ||
          nextSession.expiresAt !== verifiedEmailSessionRef.current.expiresAt
        ) {
          syncVerifiedEmailSession(nextSession);
        }
      } catch (error) {
        if (
          isCancelled ||
          !verifiedEmailSessionRef.current ||
          verifiedEmailSessionRef.current.verificationToken !== storedSession.verificationToken
        ) {
          return;
        }

        if (
          error instanceof ApiClientError &&
          [401, 403, 404, 410].includes(error.statusCode ?? 0)
        ) {
          clearVerifiedEmailSession();
          setLocalError('Your saved email verification was cleared because it is no longer valid on the server.');
        }
      } finally {
        if (!isCancelled) {
          setIsCheckingVerifiedEmail(false);
        }
      }
    };

    void validateStoredSession();

    return () => {
      isCancelled = true;
    };
  }, [clearVerifiedEmailSession, setActiveNotificationEmail, syncVerifiedEmailSession]);

  const openVerificationDialog = useCallback((resumeUpload: boolean) => {
    setShouldUploadAfterVerification(resumeUpload);
    setIsVerificationDialogOpen(true);
  }, []);

  const startUpload = useCallback(async (sessionOverride?: VerifiedEmailSession) => {
    const filesToUpload = [...selectedFilesRef.current];
    if (filesToUpload.length === 0 || isUploading) {
      return;
    }

    const validationMessage = validateUploadFiles(filesToUpload);
    if (validationMessage) {
      setLocalError(validationMessage);
      return;
    }

    const activeSession = sessionOverride || verifiedEmailSessionRef.current;
    if (!activeSession || isExpiredIsoTimestamp(activeSession.expiresAt)) {
      clearVerifiedEmailSession();
      setLocalError('Verify your email before uploading so we can send conversion updates.');
      openVerificationDialog(true);
      return;
    }

    try {
      await uploadVideos(filesToUpload, {
        notificationEmail: activeSession.email,
        verificationToken: activeSession.verificationToken
      });
      setSelectedFiles([]);
      setLocalError(null);
      onUploadCompleted();
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        [401, 403, 404, 410].includes(error.statusCode ?? 0) &&
        /verification/i.test(error.message)
      ) {
        clearVerifiedEmailSession();
        setLocalError('Your saved email verification expired. Verify your email again to continue.');
        openVerificationDialog(true);
        return;
      }

      const message = getReadableErrorMessage(error);
      setLocalError(message);
    }
  }, [
    clearVerifiedEmailSession,
    isUploading,
    onUploadCompleted,
    openVerificationDialog,
    uploadVideos
  ]);

  const handleUploadClick = useCallback(() => {
    if (uploadTimerRef.current) {
      clearTimeout(uploadTimerRef.current);
    }

    uploadTimerRef.current = setTimeout(() => {
      void startUpload();
    }, UPLOAD_BUTTON_DEBOUNCE_MS);
  }, [startUpload]);

  useEffect(() => {
    return () => {
      if (addFileTimerRef.current) {
        clearTimeout(addFileTimerRef.current);
      }
      if (uploadTimerRef.current) {
        clearTimeout(uploadTimerRef.current);
      }
    };
  }, []);

  const handleVerificationSuccess = useCallback((payload: VerifyOtpResponsePayload) => {
    const nextSession: VerifiedEmailSession = {
      email: payload.email,
      verificationToken: payload.verificationToken,
      expiresAt: payload.expiresAt
    };

    syncVerifiedEmailSession(nextSession);
    setIsCheckingVerifiedEmail(false);
    setIsVerificationDialogOpen(false);
    setLocalError(null);

    if (shouldUploadAfterVerification && selectedFilesRef.current.length > 0) {
      setShouldUploadAfterVerification(false);
      void startUpload(nextSession);
      return;
    }

    setShouldUploadAfterVerification(false);
  }, [shouldUploadAfterVerification, startUpload, syncVerifiedEmailSession]);

  const hasSavedVerifiedEmail = Boolean(verifiedEmailSession);
  const showVerifiedEmailState = hasSavedVerifiedEmail && !isCheckingVerifiedEmail;

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);

    if (event.dataTransfer.files.length > 0) {
      bufferIncomingFiles(Array.from(event.dataTransfer.files));
    }
  }, [bufferIncomingFiles]);

  const handleInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      bufferIncomingFiles(Array.from(event.target.files));
    }

    event.target.value = '';
  }, [bufferIncomingFiles]);

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UploadCloud className="h-5 w-5 text-primary" />
          Upload Videos
        </CardTitle>
        <CardDescription>
          Drag and drop multiple videos or click to browse. Upload calls are debounced and blocked while processing.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        <div
          className={[
            'rounded-xl border px-4 py-3',
            hasSavedVerifiedEmail ? 'border-primary/20 bg-primary/5' : 'border-border/70 bg-muted/25'
          ].join(' ')}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex items-center gap-2 text-sm font-medium leading-5">
                  {hasSavedVerifiedEmail ? (
                    <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
                  ) : (
                    <Mail className="h-4 w-4 shrink-0 text-primary" />
                  )}
                  <span>
                    {showVerifiedEmailState
                      ? 'Notification Email Verified'
                      : hasSavedVerifiedEmail
                        ? 'Checking Saved Notification Email'
                        : 'Verify Notification Email'}
                  </span>
                </p>

                {hasSavedVerifiedEmail ? (
                  <>
                    <p className="break-all text-sm text-foreground">{verifiedEmailSession?.email}</p>
                    <p className="max-w-2xl text-xs leading-5 text-muted-foreground">
                      {showVerifiedEmailState
                        ? 'This email will be reused for uploads until the current verification expires.'
                        : 'Checking whether this saved email is still valid on the server.'}
                    </p>
                  </>
                ) : (
                  <p className="max-w-2xl text-sm leading-5 text-muted-foreground">
                    Verify one email once, then uploads can go straight to the queue without reopening the OTP dialog.
                  </p>
                )}
              </div>

              {hasSavedVerifiedEmail && (
                <Badge variant={showVerifiedEmailState ? 'success' : 'info'} className="shrink-0 self-start">
                  {showVerifiedEmailState ? 'Verified' : 'Checking...'}
                </Badge>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {hasSavedVerifiedEmail && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    clearVerifiedEmailSession({ clearError: true });
                  }}
                  className="w-full border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive sm:w-auto"
                >
                  Clear Email
                </Button>
              )}

              <Button
                type="button"
                variant={hasSavedVerifiedEmail ? 'outline' : 'default'}
                onClick={() => {
                  openVerificationDialog(false);
                }}
                className="w-full sm:w-auto"
              >
                {hasSavedVerifiedEmail ? 'Change Email' : 'Verify Email'}
              </Button>
            </div>
          </div>
        </div>

        <div
          className={[
            'relative rounded-xl border-2 border-dashed p-10 text-center transition-colors',
            isDragging ? 'border-primary bg-primary/5' : 'border-border bg-muted/20 hover:border-primary/60'
          ].join(' ')}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <Input
            type="file"
            multiple
            accept="video/*"
            disabled={isUploading}
            onChange={handleInputChange}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
          <UploadCloud className="mx-auto mb-3 h-10 w-10 text-primary" />
          <p className="text-base font-medium">Drop videos here or click to browse</p>
          <p className="text-sm text-muted-foreground">Supported: MP4, MOV, MKV, AVI, WebM, FLV, WMV, MPG, MPEG, 3GP</p>
        </div>

        {localError && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <p className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              {localError}
            </p>
          </div>
        )}

        {selectedFiles.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Selected files ({selectedFiles.length})</p>
              <Button
                variant="ghost"
                size="sm"
                onClick={resetSelection}
                disabled={isUploading}
              >
                Clear
              </Button>
            </div>

            <div className="max-h-64 space-y-2 overflow-auto rounded-md border border-border/70 p-2">
              {selectedFiles.map((file) => {
                const signature = fileSignature(file);
                return (
                  <div
                    key={signature}
                    className="flex items-center justify-between rounded-md border border-border/70 bg-background px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileVideo className="h-4 w-4 shrink-0 text-primary" />
                      <p className="truncate text-sm">{file.name}</p>
                    </div>
                    <div className="ml-2 flex items-center gap-2">
                      <Badge variant="secondary">{formatBytes(file.size)}</Badge>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        disabled={isUploading}
                        onClick={() => removeFile(signature)}
                        aria-label={`Remove ${file.name}`}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {isUploading && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span>Uploading to server...</span>
              <span>{uploadProgress}%</span>
            </div>
            <Progress value={uploadProgress} />
          </div>
        )}

        <Button
          type="button"
          className="w-full"
          disabled={selectedFiles.length === 0 || isUploading || isCheckingVerifiedEmail}
          onClick={handleUploadClick}
        >
          {isUploading
            ? 'Uploading...'
            : isCheckingVerifiedEmail
              ? 'Checking saved email...'
              : 'Upload and Queue'}
        </Button>
      </CardContent>

      <EmailVerificationDialog
        open={isVerificationDialogOpen}
        initialEmail={verifiedEmailSession?.email}
        onClose={() => {
          setIsVerificationDialogOpen(false);
          setShouldUploadAfterVerification(false);
        }}
        onVerified={handleVerificationSuccess}
      />
    </Card>
  );
});
