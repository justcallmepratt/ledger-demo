import { api } from '@/lib/api/client';
export type { BatchItemResult } from '@/lib/api/models';

export function isBatchSuccess(code: string): boolean {
  return code === 'created' || code === 'exists';
}

export const createTransferBatch = api.createTransferBatch;
