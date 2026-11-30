export {};

declare global {
  interface TerraAccount {
    id: string;
    email: string;
    mountPath: string;
    quota: { totalBytes: number; usedBytes: number } | null;
    mounted: boolean;
    createdAt: string;
  }

  interface Window {
    terraDesktop?: {
      getAppInfo: () => Promise<{ version: string; platform: string }>;
      accounts: {
        list: () => Promise<TerraAccount[]>;
        add: (payload: { email: string; sessionCookie: string }) => Promise<{ account: TerraAccount; warning: string | null }>;
        mount: (accountId: string) => Promise<{ mounted: boolean }>;
        unmount: (accountId: string) => Promise<{ mounted: boolean }>;
        remove: (accountId: string) => Promise<void>;
      };
    };
  }
}
