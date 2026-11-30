/**
 * Clean interface for the session-backed cloud drive integration.
 *
 * A browser session is equivalent to a password. The secret must stay in the
 * Electron main process/OS credential store and must never be put in renderer
 * state, localStorage, logs, URLs, or crash reports. The current preview has no
 * provider implementation; methods are deliberately unavailable rather than
 * pretending that sample data is live.
 */

export type TeraBoxAccount = {
  accountId: string;
  email: string;
  mountPath: string;
};

export type AccountQuota = {
  usedBytes: number;
  totalBytes: number;
};

export type CloudEntry = {
  id: string;
  name: string;
  kind: 'file' | 'folder';
  sizeBytes: number;
  modifiedAt: string;
  parentId: string | null;
};

export type TransferSnapshot = {
  id: string;
  direction: 'upload' | 'download' | 'copy';
  name: string;
  bytesTransferred: number;
  totalBytes: number;
  state: 'queued' | 'running' | 'paused' | 'complete' | 'failed';
};

/** Implemented behind main-process IPC only; never expose this object to UI code. */
export interface SessionVault {
  hasSession(accountId: string): Promise<boolean>;
  storeSession(accountId: string, sessionCookie: string): Promise<void>;
  clearSession(accountId: string): Promise<void>;
}

/** Session-aware provider API. All operations must validate ownership and paths. */
export interface CloudDriveProvider {
  validateSession(accountId: string): Promise<{ accountLabel: string; quota: AccountQuota }>;
  list(accountId: string, parentId: string | null): Promise<CloudEntry[]>;
  upload(accountId: string, localPath: string, parentId: string | null): Promise<string>;
  download(accountId: string, entryId: string, destinationPath: string): Promise<void>;
  createFolder(accountId: string, name: string, parentId: string | null): Promise<string>;
  move(accountId: string, entryId: string, destinationParentId: string | null): Promise<void>;
  copy(accountId: string, entryId: string, destinationParentId: string | null): Promise<string>;
  delete(accountId: string, entryId: string): Promise<void>;
  transfers(accountId: string): Promise<TransferSnapshot[]>;
}

/** Native mount layer; platform-specific implementations belong in main/native code. */
export interface VirtualDriveMount {
  status(accountId: string): Promise<{ mounted: boolean; mountPath: string | null }>;
  mount(accountId: string, mountPath: string): Promise<void>;
  unmount(accountId: string): Promise<void>;
}

export class IntegrationUnavailableError extends Error {
  readonly code = 'INTEGRATION_UNAVAILABLE';

  constructor() {
    super('The TeraBox session provider and native virtual-drive adapter are not implemented yet.');
    this.name = 'IntegrationUnavailableError';
  }
}
