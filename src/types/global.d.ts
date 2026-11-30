export {};

declare global {
  interface Window {
    terraDesktop?: {
      getAppInfo: () => Promise<{ version: string; platform: string }>;
    };
  }
}
