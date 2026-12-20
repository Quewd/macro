import type { FileOperation } from '@components/app/split-layout/components/SplitFileMenu';
import { DownloadIcon as DownloadSimple } from '@ui/icons';

export function downloadFileOperation(action: () => void): FileOperation {
  return {
    group: 'file',
    label: 'Download',
    icon: DownloadSimple,
    action,
  };
}
