import { memo } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Button } from './ui/Button';

interface ErrorBannerProps {
  message: string;
  onClose: () => void;
}

export const ErrorBanner = memo(function ErrorBanner({ message, onClose }: ErrorBannerProps) {
  return (
    <div className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-destructive">
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-start gap-2 text-sm">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message}</span>
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onClose}
          aria-label="Dismiss error"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
});
