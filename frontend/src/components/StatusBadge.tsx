import { memo, useMemo } from 'react';
import type { VideoStatus } from '../types/video';
import { Badge } from './ui/Badge';

interface StatusBadgeProps {
  status: VideoStatus;
}

const statusMeta: Record<
  VideoStatus,
  {
    label: string;
    variant: 'secondary' | 'info' | 'warning' | 'success' | 'destructive';
  }
> = {
  pending: { label: 'Pending', variant: 'secondary' },
  uploading: { label: 'Uploading', variant: 'info' },
  converting: { label: 'Converting', variant: 'warning' },
  completed: { label: 'Completed', variant: 'success' },
  failed: { label: 'Failed', variant: 'destructive' },
  cancelled: { label: 'Cancelled', variant: 'secondary' }
};

export const StatusBadge = memo(function StatusBadge({ status }: StatusBadgeProps) {
  const meta = useMemo(() => statusMeta[status], [status]);

  return (
    <Badge variant={meta.variant} className="capitalize">
      {meta.label}
    </Badge>
  );
});
