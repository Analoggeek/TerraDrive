import { Capacitor, registerPlugin } from '@capacitor/core';

export type AndroidAccount = TerraAccount;

interface TerraMobileBridge {
  getAppInfo(): Promise<{ version: string; platform: string }>;
  listAccounts(): Promise<{ accounts: AndroidAccount[] }>;
  refreshQuota(payload: { accountId: string }): Promise<{ account: AndroidAccount }>;
  addAccount(payload: { email: string; sessionCookie: string }): Promise<{ account: AndroidAccount; warning: string | null }>;
  removeAccount(payload: { accountId: string }): Promise<void>;
  setMounted(payload: { accountId: string; mounted: boolean }): Promise<void>;
  setDisplayName(payload: { accountId: string; displayName: string }): Promise<void>;
  listFiles(payload: { accountId: string; path: string }): Promise<{ entries: TerraDesktopFile[] }>;
  uploadFiles(payload: { accountId: string; parentPath: string }): Promise<{ cancelled: boolean; queued?: Array<{ id: string; name: string }> }>;
  downloadFile(payload: { accountId: string; path: string }): Promise<{ cancelled: boolean; transferId?: string; name?: string }>;
  listTransfers(): Promise<{ transfers: AndroidTransfer[] }>;
  cancelTransfer(payload: { transferId: string }): Promise<void>;
  retryTransfer(payload: { transferId: string }): Promise<{ transferId: string }>;
  createFolder(payload: { accountId: string; parentPath: string; name: string }): Promise<void>;
  renameFile(payload: { accountId: string; path: string; name: string }): Promise<void>;
  moveFile(payload: { accountId: string; path: string; destinationFolder: string }): Promise<void>;
  copyFile(payload: { accountId: string; path: string; destinationFolder: string }): Promise<void>;
  deleteFile(payload: { accountId: string; path: string }): Promise<void>;
  openFiles(): Promise<void>;
  requestUpdateNotifications(): Promise<{ granted: boolean }>;
  downloadUpdate(payload: { url: string; version: string }): Promise<{ downloadId: number }>;
  getUpdateStatus(): Promise<{ status: 'idle' | 'downloading' | 'ready' | 'error' | 'paused'; downloaded?: number; total?: number }>;
}

export interface AndroidTransfer {
  id: string;
  state: 'enqueued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | string;
  direction: 'upload' | 'download';
  accountId: string;
  cloudPath?: string;
  name?: string;
  completed: number;
  total: number;
  bytesDone?: number;
  bytesTotal?: number;
  current?: string;
  error?: string;
}

export const androidDrive = registerPlugin<TerraMobileBridge>('TerraMobile');
export const isAndroidNative = Capacitor.getPlatform() === 'android';
