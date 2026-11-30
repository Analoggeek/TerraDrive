import { Capacitor, registerPlugin } from '@capacitor/core';

export type AndroidAccount = TerraAccount;

interface TerraMobileBridge {
  getAppInfo(): Promise<{ version: string; platform: string }>;
  listAccounts(): Promise<{ accounts: AndroidAccount[] }>;
  addAccount(payload: { email: string; sessionCookie: string }): Promise<{ account: AndroidAccount; warning: string | null }>;
  removeAccount(payload: { accountId: string }): Promise<void>;
  setMounted(payload: { accountId: string; mounted: boolean }): Promise<void>;
  openFiles(): Promise<void>;
}

export const androidDrive = registerPlugin<TerraMobileBridge>('TerraMobile');
export const isAndroidNative = Capacitor.getPlatform() === 'android';
