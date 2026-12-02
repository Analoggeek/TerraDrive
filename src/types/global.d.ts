export {};

declare global {
  interface TerraAccount {
    id: string;
    email: string;
    displayName?: string;
    provider?: string;
    authenticationType?: string;
    connectionStatus?: string;
    mountEnabled?: boolean;
    mountPath: string;
    quota: { totalBytes: number; usedBytes: number } | null;
    mounted: boolean;
    mountWarning?: string;
    createdAt: string;
  }

  interface TerraDesktopFile {
    name: string;
    path: string;
    kind: 'file' | 'folder';
    sizeBytes: number;
    modifiedAt: string;
  }

  interface TerraDesktopPreferences {
    launchAtLogin: boolean;
    notifications: boolean;
    autoMountAccounts: boolean;
    autoReconnect: boolean;
    defaultMountLocation: string;
  }

  interface Window {
    terraDesktop?: {
      getAppInfo: () => Promise<{ version: string; platform: string; arch: string; mountDriver: string; driverInstalled: boolean }>;
      downloadUpdate: (url: string) => Promise<{ ready: boolean }>;
      openDownloadedUpdate: () => Promise<void>;
      onUpdateProgress: (listener: (progress: { received: number; total: number }) => void) => () => void;
      openSetup: (driver: string) => Promise<void>;
      chooseMountLocation: () => Promise<string | null>;
      openMountFolder: (accountId: string) => Promise<void>;
      onCommand: (listener: (command: string) => void) => () => void;
      preferences: {
        get: () => Promise<TerraDesktopPreferences>;
        save: (preferences: TerraDesktopPreferences) => Promise<TerraDesktopPreferences>;
      };
      files: {
        list: (accountId: string, relativePath: string) => Promise<TerraDesktopFile[]>;
        upload: (accountId: string, relativePath: string) => Promise<{ cancelled: boolean; names?: string[] }>;
        download: (accountId: string, relativePath: string) => Promise<{ cancelled: boolean; name?: string; sizeBytes?: number }>;
        createFolder: (accountId: string, relativePath: string, name: string) => Promise<{ name: string }>;
        rename: (accountId: string, relativePath: string, name: string) => Promise<{ path: string }>;
        move: (accountId: string, relativePath: string, destinationFolder: string) => Promise<{ path: string }>;
        copy: (accountId: string, relativePath: string, destinationFolder: string) => Promise<{ path: string }>;
        remove: (accountId: string, relativePath: string) => Promise<void>;
      };
      accounts: {
        list: () => Promise<TerraAccount[]>;
        refreshQuota: (accountId: string) => Promise<TerraAccount>;
        setDisplayName: (accountId: string, displayName: string) => Promise<{ account: TerraAccount; warning: string | null }>;
        add: (payload: { email: string; sessionCookie: string }) => Promise<{ account: TerraAccount; warning: string | null }>;
        linkTeraBox: () => Promise<{ account: TerraAccount; warning: string | null }>;
        mount: (accountId: string) => Promise<{ mounted: boolean; mountPath?: string; finderWarning?: string }>;
        unmount: (accountId: string) => Promise<{ mounted: boolean }>;
        remove: (accountId: string) => Promise<void>;
      };
    };
  }
}
