import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { androidDrive, isAndroidNative, type AndroidTransfer } from './services/android-drive';
import {
  Activity, ArrowRight, ArrowUpFromLine, Check,
  ChevronRight, CircleHelp, Cloud, CloudOff, Command, File, FileAudio2,
  FileImage, FileSpreadsheet, FileText, Folder, FolderOpen, HardDrive, Home,
  LayoutGrid, LockKeyhole, MoreHorizontal, Plus, RefreshCw, Search,
  Settings2, ShieldCheck, Sparkles, UploadCloud, X,
} from 'lucide-react';

const isAndroidPreview = import.meta.env.VITE_ANDROID_PREVIEW === 'true';
type Page = 'overview' | 'files' | 'transfers' | 'drives' | 'settings';
type FileKind = 'folder' | 'image' | 'document' | 'sheet' | 'audio' | 'archive';
type RecentAction = { id: number; text: string; at: string };
type DisplayFile = { entry: TerraDesktopFile; kind: FileKind; size: string; modified: string; location: string };

const navItems: { id: Page; label: string; mobileLabel: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'Overview', mobileLabel: 'Home', icon: LayoutGrid },
  { id: 'files', label: 'My files', mobileLabel: 'Files', icon: FolderOpen },
  { id: 'transfers', label: 'Transfers', mobileLabel: 'Activity', icon: Activity },
  { id: 'drives', label: 'Accounts & drives', mobileLabel: 'Drives', icon: Cloud },
  { id: 'settings', label: 'Preferences', mobileLabel: 'Settings', icon: Settings2 },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exponent).toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

function fileKind(entry: TerraDesktopFile): FileKind {
  if (entry.kind === 'folder') return 'folder';
  const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic'].includes(ext)) return 'image';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'sheet';
  if (['mp3', 'wav', 'm4a', 'ogg', 'flac'].includes(ext)) return 'audio';
  if (['zip', '7z', 'rar', 'tar', 'gz'].includes(ext)) return 'archive';
  return 'document';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function displayFile(entry: TerraDesktopFile, location = 'Drive root'): DisplayFile {
  return { entry, kind: fileKind(entry), size: entry.kind === 'folder' ? '—' : formatBytes(entry.sizeBytes), modified: formatDate(entry.modifiedAt), location };
}

function FileGlyph({ kind }: { kind: FileKind }) {
  const icons = { folder: Folder, image: FileImage, document: FileText, sheet: FileSpreadsheet, audio: FileAudio2, archive: File };
  const Icon = icons[kind];
  return <span className={`file-glyph ${kind}`}><Icon size={18} strokeWidth={1.8} /></span>;
}

function App() {
  const [page, setPage] = useState<Page>('overview');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState(false);
  const [saved, setSaved] = useState(false);
  const [launchAtLogin, setLaunchAtLogin] = useState(false);
  const [notifications, setNotifications] = useState(true);
  const [autoMountAccounts, setAutoMountAccounts] = useState(true);
  const [autoReconnect, setAutoReconnect] = useState(true);
  const [defaultMountLocation, setDefaultMountLocation] = useState('');
  const [linkingAccount, setLinkingAccount] = useState(false);
  const [appInfo, setAppInfo] = useState<{ version: string; platform: string; arch?: string; mountDriver?: string; driverInstalled?: boolean } | null>(
    isAndroidNative ? { version: '0.2.20', platform: 'Android · Storage Access Framework' }
      : isAndroidPreview ? { version: '0.2.20', platform: 'Android build' } : null,
  );
  const [accounts, setAccounts] = useState<TerraAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [folder, setFolder] = useState('');
  const [entries, setEntries] = useState<TerraDesktopFile[]>([]);
  const [accountsBusy, setAccountsBusy] = useState(true);
  const [filesBusy, setFilesBusy] = useState(false);
  const [accountNotice, setAccountNotice] = useState('');
  const [fileNotice, setFileNotice] = useState('');
  const [recentActions, setRecentActions] = useState<RecentAction[]>([]);
  const [selectedEntryPath, setSelectedEntryPath] = useState('');
  const selectedEntry = entries.find((entry) => entry.path === selectedEntryPath) ?? null;
  const searchRef = useRef<HTMLInputElement>(null);
  const mountedAccounts = accounts.filter((account) => account.mounted);
  const selectedAccount = accounts.find((account) => account.id === selectedAccountId) ?? mountedAccounts[0] ?? null;
  const mountedDriveCount = mountedAccounts.length;
  const desktopAvailable = Boolean(window.terraDesktop);
  const queryFiles = useMemo(() => entries.filter((entry) => entry.name.toLowerCase().includes(query.trim().toLowerCase())), [entries, query]);

  useEffect(() => {
    if (isAndroidNative) androidDrive.getAppInfo().then(setAppInfo).catch(() => undefined);
    else window.terraDesktop?.getAppInfo().then(setAppInfo).catch(() => undefined);
    if (window.terraDesktop) {
      window.terraDesktop.preferences.get().then((preferences) => {
        setLaunchAtLogin(preferences.launchAtLogin);
        setNotifications(preferences.notifications);
        setAutoMountAccounts(preferences.autoMountAccounts);
        setAutoReconnect(preferences.autoReconnect);
        setDefaultMountLocation(preferences.defaultMountLocation);
      }).catch(() => undefined);
    }
    let active = true;
    const refreshAccounts = async () => {
      try {
        const next = isAndroidNative
          ? (await androidDrive.listAccounts()).accounts
          : await window.terraDesktop?.accounts.list();
        if (active && next) {
          setAccounts(next);
          setAccountsBusy(false);
          const mountWarning = next.find((account) => account.mountWarning)?.mountWarning;
          if (mountWarning) setAccountNotice((current) => current || mountWarning);
        }
      } catch (error) {
        if (active) { setAccountsBusy(false); setAccountNotice(error instanceof Error ? error.message : 'Could not refresh accounts.'); }
      }
    };
    refreshAccounts();
    const timer = window.setInterval(refreshAccounts, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    const current = accounts.find((account) => account.id === selectedAccountId);
    if (current?.mounted) return;
    const next = mountedAccounts[0] ?? current ?? accounts[0];
    if (next && next.id !== selectedAccountId) setSelectedAccountId(next.id);
  }, [accounts, mountedAccounts, selectedAccountId]);

  const accountIds = accounts.map((account) => account.id).join(',');
  useEffect(() => {
    if (!accountIds || (!isAndroidNative && !window.terraDesktop)) return;
    const refreshQuota = async () => {
      try {
        if (isAndroidNative) {
          const current = (await androidDrive.listAccounts()).accounts;
          await Promise.allSettled(current.filter((account) => account.mounted).map((account) => androidDrive.refreshQuota({ accountId: account.id })));
          setAccounts((await androidDrive.listAccounts()).accounts);
        } else {
          const current = await window.terraDesktop!.accounts.list();
          await Promise.allSettled(current.filter((account) => account.mounted).map((account) => window.terraDesktop!.accounts.refreshQuota(account.id)));
          setAccounts(await window.terraDesktop!.accounts.list());
        }
      } catch { /* Keep last-known quota visible if the service is temporarily unavailable. */ }
    };
    void refreshQuota();
    const timer = window.setInterval(refreshQuota, 120000);
    return () => window.clearInterval(timer);
  }, [accountIds]);

  useEffect(() => {
    if ((!isAndroidNative && !window.terraDesktop) || !selectedAccount?.mounted) {
      setEntries([]);
      setFilesBusy(false);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        setFilesBusy(true);
        const items = isAndroidNative
          ? (await androidDrive.listFiles({ accountId: selectedAccount.id, path: folder })).entries
          : await window.terraDesktop!.files.list(selectedAccount.id, folder);
        if (active) { setEntries(items); setFileNotice(''); }
      } catch (error) {
        if (active) { setEntries([]); setFileNotice(error instanceof Error ? error.message : 'Could not read the mounted drive.'); }
      } finally {
        if (active) setFilesBusy(false);
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedAccount?.id, selectedAccount?.mounted, folder]);

  const refreshAccountsNow = async () => {
    if (isAndroidNative) setAccounts((await androidDrive.listAccounts()).accounts);
    else if (window.terraDesktop) setAccounts(await window.terraDesktop.accounts.list());
  };
  const refreshQuotaNow = async () => {
    if ((!window.terraDesktop && !isAndroidNative) || accounts.length === 0) return;
    setAccountNotice('Refreshing quota from TeraBox…');
    const results = await Promise.allSettled(accounts.map((account) => isAndroidNative
      ? androidDrive.refreshQuota({ accountId: account.id })
      : window.terraDesktop!.accounts.refreshQuota(account.id)));
    await refreshAccountsNow();
    const failed = results.filter((result) => result.status === 'rejected').length;
    setAccountNotice(failed ? `Quota refreshed for ${accounts.length - failed} account(s); ${failed} could not be refreshed.` : 'Live quota refreshed from TeraBox.');
  };
  const refreshFilesNow = async () => {
    if ((window.terraDesktop || isAndroidNative) && selectedAccount?.mounted) {
      setFilesBusy(true);
      try {
        const items = isAndroidNative
          ? (await androidDrive.listFiles({ accountId: selectedAccount.id, path: folder })).entries
          : await window.terraDesktop!.files.list(selectedAccount.id, folder);
        setEntries(items); setFileNotice('');
      }
      catch (error) { setFileNotice(error instanceof Error ? error.message : 'Could not refresh files.'); }
      finally { setFilesBusy(false); }
    }
  };
  const recordAction = (text: string) => setRecentActions((actions) => [{ id: Date.now(), text, at: new Date().toISOString() }, ...actions].slice(0, 40));
  const runFileAction = async (action: () => Promise<void>, label: string) => {
    if ((!window.terraDesktop && !isAndroidNative) || !selectedAccount?.mounted) return setFileNotice('Connect and enable an account before changing its files.');
    setFileNotice('');
    try { await action(); recordAction(label); await refreshFilesNow(); }
    catch (error) { setFileNotice(error instanceof Error ? error.message : 'The file operation did not complete.'); }
  };
  const uploadFiles = async () => {
    if (isAndroidNative) {
      if (!selectedAccount?.mounted) return setFileNotice('Enable an account before uploading.');
      try {
        const result = await androidDrive.uploadFiles({ accountId: selectedAccount.id, parentPath: folder });
        if (!result.cancelled) { recordAction('Queued ' + (result.queued?.length ?? 0) + ' upload(s)'); await refreshFilesNow(); }
      } catch (error) { setFileNotice(error instanceof Error ? error.message : 'Upload failed.'); }
      return;
    }
    if (!window.terraDesktop || !selectedAccount?.mounted) return setFileNotice('Mount an account before uploading.');
    try {
      const result = await window.terraDesktop.files.upload(selectedAccount.id, folder);
      if (!result.cancelled) { recordAction(`Uploaded ${result.names?.join(', ') ?? 'files'}`); await refreshFilesNow(); }
    } catch (error) { setFileNotice(error instanceof Error ? error.message : 'Upload failed.'); }
  };
  const createFolder = async () => {
    if ((!window.terraDesktop && !isAndroidNative) || !selectedAccount?.mounted) return setFileNotice('Enable an account before creating folders.');
    const name = window.prompt('New folder name');
    if (!name) return;
    await runFileAction(async () => {
      if (isAndroidNative) await androidDrive.createFolder({ accountId: selectedAccount!.id, parentPath: folder, name });
      else await window.terraDesktop!.files.createFolder(selectedAccount!.id, folder, name);
    }, `Created folder ${name}`);
  };
  const openFile = async (entry: TerraDesktopFile) => {
    if (!selectedAccount) return;
    if (entry.kind === 'folder') { setFolder(entry.path); setQuery(''); return; }
    if (isAndroidNative) {
      try {
        const result = await androidDrive.downloadFile({ accountId: selectedAccount.id, path: entry.path });
        if (!result.cancelled) recordAction('Queued download: ' + (result.name || entry.name));
      } catch (error) { setFileNotice(error instanceof Error ? error.message : 'Download failed.'); }
      return;
    }
    if (!window.terraDesktop) return;
    try {
      const result = await window.terraDesktop.files.download(selectedAccount.id, entry.path);
      if (!result.cancelled) recordAction(`Downloaded ${entry.name}`);
    } catch (error) { setFileNotice(error instanceof Error ? error.message : 'Download failed.'); }
  };
  const renameFile = async (entry: TerraDesktopFile) => {
    const name = window.prompt('Rename to', entry.name);
    if (!name || name === entry.name || (!window.terraDesktop && !isAndroidNative) || !selectedAccount) return;
    await runFileAction(async () => {
      if (isAndroidNative) await androidDrive.renameFile({ accountId: selectedAccount!.id, path: entry.path, name });
      else await window.terraDesktop!.files.rename(selectedAccount!.id, entry.path, name);
    }, `Renamed ${entry.name} to ${name}`);
  };
  const moveFile = async (entry: TerraDesktopFile) => {
    const destination = window.prompt('Move to folder path (leave empty for drive root)', '');
    if (destination == null || (!window.terraDesktop && !isAndroidNative) || !selectedAccount) return;
    await runFileAction(async () => {
      if (isAndroidNative) await androidDrive.moveFile({ accountId: selectedAccount!.id, path: entry.path, destinationFolder: destination });
      else await window.terraDesktop!.files.move(selectedAccount!.id, entry.path, destination);
    }, `Moved ${entry.name}`);
  };
  const deleteFile = async (entry: TerraDesktopFile) => {
    if (!window.confirm(`Delete “${entry.name}” from TeraBox? This cannot be undone.`) || (!window.terraDesktop && !isAndroidNative) || !selectedAccount) return;
    await runFileAction(async () => {
      if (isAndroidNative) await androidDrive.deleteFile({ accountId: selectedAccount!.id, path: entry.path });
      else await window.terraDesktop!.files.remove(selectedAccount!.id, entry.path);
    }, `Deleted ${entry.name}`);
  };
  const bulkDeleteFiles = async (entries: TerraDesktopFile[]) => {
    if (!selectedAccount || (!window.terraDesktop && !isAndroidNative) || entries.length === 0) return;
    if (!window.confirm('Delete ' + entries.length + ' selected item(s) from TeraBox? This cannot be undone.')) return;
    await runFileAction(async () => {
      for (const entry of entries) {
        if (isAndroidNative) await androidDrive.deleteFile({ accountId: selectedAccount.id, path: entry.path });
        else await window.terraDesktop!.files.remove(selectedAccount.id, entry.path);
      }
    }, 'Deleted ' + entries.length + ' item(s)');
  };
  const bulkMoveFiles = async (entries: TerraDesktopFile[]) => {
    if (!selectedAccount || (!window.terraDesktop && !isAndroidNative) || entries.length === 0) return;
    const destination = window.prompt('Move selected items to folder path (leave empty for drive root)', folder);
    if (destination == null) return;
    await runFileAction(async () => {
      for (const entry of entries) {
        if (isAndroidNative) await androidDrive.moveFile({ accountId: selectedAccount.id, path: entry.path, destinationFolder: destination });
        else await window.terraDesktop!.files.move(selectedAccount.id, entry.path, destination);
      }
    }, 'Moved ' + entries.length + ' item(s)');
  };
  const bulkCopyFiles = async (entries: TerraDesktopFile[]) => {
    if (!selectedAccount || (!window.terraDesktop && !isAndroidNative) || entries.length === 0) return;
    const destination = window.prompt('Copy selected items to folder path (leave empty for drive root)', folder);
    if (destination == null) return;
    await runFileAction(async () => {
      for (const entry of entries) {
        if (isAndroidNative) await androidDrive.copyFile({ accountId: selectedAccount.id, path: entry.path, destinationFolder: destination });
        else await window.terraDesktop!.files.copy(selectedAccount.id, entry.path, destination);
      }
    }, 'Copied ' + entries.length + ' item(s)');
  };
  const copyFile = async (entry: TerraDesktopFile) => {
    const destination = window.prompt('Copy to folder path (leave empty for drive root)', folder);
    if (destination == null || (!window.terraDesktop && !isAndroidNative) || !selectedAccount) return;
    await runFileAction(async () => {
      if (isAndroidNative) await androidDrive.copyFile({ accountId: selectedAccount!.id, path: entry.path, destinationFolder: destination });
      else await window.terraDesktop!.files.copy(selectedAccount!.id, entry.path, destination);
    }, `Copied ${entry.name}`);
  };

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const target = event.target;
      const editingText = target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (mod && event.key.toLowerCase() === 'k') { event.preventDefault(); searchRef.current?.focus(); return; }
      if (mod && /^[1-5]$/.test(event.key)) { event.preventDefault(); setPage(navItems[Number(event.key) - 1].id); return; }
      if (mod && event.key.toLowerCase() === 'r') { event.preventDefault(); void refreshFilesNow(); return; }
      if (mod && event.key.toLowerCase() === 'u') { event.preventDefault(); void uploadFiles(); return; }
      if (mod && event.shiftKey && event.key.toLowerCase() === 'n') { event.preventDefault(); void createFolder(); return; }
      if (!editingText && mod && event.shiftKey && event.key.toLowerCase() === 'm' && selectedEntry) { event.preventDefault(); void moveFile(selectedEntry); return; }
      if (!editingText && mod && event.key === 'Backspace' && selectedEntry) { event.preventDefault(); void deleteFile(selectedEntry); return; }
      if (!editingText && event.key === 'F2' && selectedEntry) { event.preventDefault(); void renameFile(selectedEntry); return; }
      if (event.key === 'Escape') { setDialog(false); searchRef.current?.blur(); }
    };
    window.addEventListener('keydown', listener);
    const unsubscribe = window.terraDesktop?.onCommand((command) => {
      if (command.startsWith('page:')) setPage(command.slice(5) as Page);
      else if (command === 'connect') setDialog(true);
      else if (command === 'search') searchRef.current?.focus();
      else if (command === 'refresh') void refreshFilesNow();
      else if (command === 'upload') void uploadFiles();
      else if (command === 'new-folder') void createFolder();
    });
    return () => { window.removeEventListener('keydown', listener); unsubscribe?.(); };
  });

  async function savePreferences() {
    try {
      if (window.terraDesktop) {
        const result = await window.terraDesktop.preferences.save({ launchAtLogin, notifications, autoMountAccounts, autoReconnect, defaultMountLocation });
        setLaunchAtLogin(result.launchAtLogin);
        setNotifications(result.notifications);
        setAutoMountAccounts(result.autoMountAccounts);
        setAutoReconnect(result.autoReconnect);
        setDefaultMountLocation(result.defaultMountLocation);
      }
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2200);
    } catch (error) { setAccountNotice(error instanceof Error ? error.message : 'Could not save preferences.'); }
  }

  function goToFiles() { setFolder(''); setQuery(''); setPage('files'); }
  async function openAndroidFiles() {
    try { await androidDrive.openFiles(); }
    catch (error) { setAccountNotice(error instanceof Error ? error.message : 'Could not open Android Files.'); }
  }
  function handleAccountAdded(account: TerraAccount, warning: string | null) {
    setAccounts((current) => [...current.filter((item) => item.id !== account.id), account]);
    setSelectedAccountId(account.id);
    setDialog(false);
    setAccountNotice(warning || `${account.displayName || account.email || 'TeraBox account'} connected. ${account.mounted ? 'Drive mounted.' : 'Mount the drive to browse files.'}`);
  }
  async function changeMountState(accountId: string, mounted: boolean) {
    if (!window.terraDesktop && !isAndroidNative) return setAccountNotice('Mounting is available in the installed app.');
    try {
      let mountResult: { mounted: boolean; mountPath?: string; finderWarning?: string } | undefined;
      if (isAndroidNative) await androidDrive.setMounted({ accountId, mounted: !mounted });
      else if (mounted) await window.terraDesktop!.accounts.unmount(accountId);
      else mountResult = await window.terraDesktop!.accounts.mount(accountId);
      await refreshAccountsNow();
      setSelectedAccountId(accountId);
      setFolder('');
      setAccountNotice(mounted ? (isAndroidNative ? 'Account hidden from Android Files.' : 'Drive unmounted.') : (isAndroidNative ? 'Account is available in Android Files.' : mountResult?.finderWarning ?? (mountResult?.mountPath ? `Drive mounted at ${mountResult.mountPath}${appInfo?.platform === 'macOS' ? '; Finder opened the drive folder.' : '.'}` : 'Drive mounted and ready.')));
    } catch (error) {
      setAccountNotice(error instanceof Error ? error.message : 'Could not mount the drive.');
    }
  }
  async function renameAccount(account: TerraAccount) {
    if (!isAndroidNative && !window.terraDesktop) { setAccountNotice('Drive naming is available in the installed desktop app.'); return; }
    const currentName = account.displayName || account.email || 'TeraBox account';
    const name = window.prompt('Drive display name (1–64 characters)', currentName);
    if (!name || name.trim() === currentName) return;
    try {
      let warning: string | null = null;
      if (isAndroidNative) await androidDrive.setDisplayName({ accountId: account.id, displayName: name });
      else {
        const result = await window.terraDesktop?.accounts.setDisplayName(account.id, name);
        warning = result?.warning ?? null;
      }
      await refreshAccountsNow();
      setAccountNotice(warning || `Drive name changed to “${name.trim()}”.`);
    } catch (error) { setAccountNotice(error instanceof Error ? error.message : 'Could not change the drive name.'); }
  }

  async function removeAccount(account: TerraAccount) {
    if (!window.terraDesktop && !isAndroidNative) return;
    const accountLabel = account.displayName || account.email || 'TeraBox account';
    if (!window.confirm(`Remove ${accountLabel} and its saved session?`)) return;
    try {
      if (isAndroidNative) await androidDrive.removeAccount({ accountId: account.id });
      else await window.terraDesktop!.accounts.remove(account.id);
      await refreshAccountsNow();
      setAccountNotice(`${accountLabel} removed.`);
    } catch (error) { setAccountNotice(error instanceof Error ? error.message : 'Could not remove this account.'); }
  }

  async function linkTeraBoxAccount() {
    if (isAndroidNative) {
      setAccountNotice('Android does not expose TeraBox browser cookies to TerraDrive, and no official OAuth/QR callback is configured. No account was linked.');
      return;
    }
    if (!window.terraDesktop) {
      setAccountNotice('Linking requires the installed desktop app.');
      return;
    }
    setLinkingAccount(true);
    setAccountNotice('Waiting for secure TeraBox sign-in…');
    try {
      const result = await window.terraDesktop.accounts.linkTeraBox();
      handleAccountAdded(result.account, result.warning);
      setPage('drives');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not link the TeraBox account.';
      setAccountNotice(message);
    } finally { setLinkingAccount(false); }
  }

  async function chooseDefaultMountLocation() {
    if (!window.terraDesktop) return;
    try {
      const selected = await window.terraDesktop.chooseMountLocation();
      if (selected) setDefaultMountLocation(selected);
    } catch (error) { setAccountNotice(error instanceof Error ? error.message : 'Could not choose a default mount location.'); }
  }

  const quotaAccounts = mountedAccounts.filter((account) => account.quota && account.quota.totalBytes > 0);
  const totalQuota = quotaAccounts.length ? {
    total: quotaAccounts.reduce((sum, account) => sum + (account.quota?.totalBytes ?? 0), 0),
    used: quotaAccounts.reduce((sum, account) => sum + (account.quota?.usedBytes ?? 0), 0),
  } : null;
  const filesForUi = queryFiles.map((entry) => displayFile(entry, folder || 'Drive root'));

  return (
    <div className={`app-shell ${isAndroidNative || isAndroidPreview ? 'android-native' : ''}`}>
      <aside className="sidebar">
        <button className="brand" onClick={() => setPage('overview')} aria-label="TerraDrive home"><img className="brand-image" src="/terradrive-mark.svg" alt="" /><span className="brand-name">terra<span>drive</span></span></button>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, mobileLabel, icon: Icon }) => <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => setPage(id)} aria-label={label}><Icon size={18} strokeWidth={1.8} /><span className="nav-full-label">{label}</span><span className="nav-mobile-label">{mobileLabel}</span>{id === 'drives' && accounts.length > 0 && <span className="nav-count">{accounts.length}</span>}</button>)}
        </nav>
        <div className="sidebar-storage">
          <div className="storage-heading"><span>Live storage</span><span className="preview-label">{totalQuota ? 'LIVE' : '—'}</span></div>
          <div className="storage-track"><span style={{ width: totalQuota ? `${Math.min(100, totalQuota.used / totalQuota.total * 100)}%` : '0%' }} /></div>
          <div className="storage-caption"><b>{totalQuota ? formatBytes(totalQuota.used) : 'No quota'}</b><span>{totalQuota ? `of ${formatBytes(totalQuota.total)}` : 'Mount an account'}</span></div>
          <button className="storage-link" onClick={() => setPage('settings')}>Storage details <ArrowRight size={13} /></button>
        </div>
        <div className="sidebar-bottom">
          <div className="connection-card"><span className="connection-icon"><CloudOff size={16} /></span><div><b>{mountedDriveCount} drives mounted</b><small>{accounts.length} saved sessions</small></div><span className={`status-dot ${mountedDriveCount > 0 ? 'connected' : ''}`} /></div>
          <button className="help-link" onClick={() => setPage('settings')}><CircleHelp size={16} /> Help & shortcuts</button>
          <div className="profile-row"><span className="profile-avatar">TD</span><span className="profile-copy"><b>{accounts.length ? `${accounts.length} TeraBox account${accounts.length === 1 ? '' : 's'}` : 'No account connected'}</b><small>Sessions encrypted on this device</small></span><MoreHorizontal size={18} className="muted-icon" /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-brand" onClick={() => setPage('overview')} aria-label="TerraDrive home"><img className="brand-image" src="/terradrive-mark.svg" alt="" /><span className="brand-name">terra<span>drive</span></span></button>
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><b>{navItems.find((item) => item.id === page)?.label}</b></div>
          <div className="topbar-actions">
            <label className="search-box"><Search size={16} /><input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this folder" aria-label="Search files in current folder" /><kbd><Command size={11} /> K</kbd></label>
            <button className="icon-button notification-button" aria-label="Refresh files" title="Refresh files (⌘/Ctrl+R)" onClick={() => void refreshFilesNow()}><RefreshCw size={16} /></button>
            <button className="top-connect" onClick={() => setDialog(true)}><Plus size={16} /> Add session</button>
          </div>
        </header>

        <div className="page-scroll">
          <div className="preview-banner"><span className="banner-icon"><Sparkles size={16} /></span><span><b>{isAndroidNative ? 'Android native file manager' : desktopAvailable ? 'Live mounted drives' : 'Desktop app required'}</b> — {isAndroidNative ? 'browse, upload, download and organize your cloud files inside TerraDrive.' : desktopAvailable ? 'file listings refresh automatically every five seconds from the mounted drive.' : 'connect a drive in the installed desktop app to see live account files.'}</span>{isAndroidNative ? <button onClick={goToFiles}>Open file manager <ArrowRight size={14} /></button> : desktopAvailable ? <button onClick={() => setPage('drives')}>Manage drives <ArrowRight size={14} /></button> : null}</div>
          {accountNotice && <div className="account-notice global-notice"><ShieldCheck size={15} /> <span>{accountNotice}</span>{appInfo?.mountDriver && !appInfo.driverInstalled && /macfuse|winfsp|fuse 3/i.test(accountNotice) && window.terraDesktop && <button className="text-action" onClick={() => void window.terraDesktop?.openSetup(appInfo.mountDriver!)}>Set up {appInfo.mountDriver} <ArrowRight size={14} /></button>}</div>}
          {page === 'overview' && <Overview accounts={accounts} files={entries} recentActions={recentActions} totalQuota={totalQuota} goToFiles={goToFiles} goToDrives={() => setPage('drives')} goToSettings={() => setPage('settings')} openConnect={() => setDialog(true)} androidNative={isAndroidNative} onOpenFile={openFile} />}
          {page === 'files' && <FilesPage accounts={accounts} selectedAccountId={selectedAccount?.id ?? ''} onSelectAccount={(id) => { setSelectedAccountId(id); setFolder(''); setSelectedEntryPath(''); }} files={filesForUi} query={query} folder={folder} setFolder={setFolder} androidNative={isAndroidNative} desktopAvailable={desktopAvailable} loading={filesBusy} notice={fileNotice} onRefresh={refreshFilesNow} onUpload={uploadFiles} onCreateFolder={createFolder} onOpen={openFile} onRename={renameFile} onMove={moveFile} onCopy={copyFile} onDelete={deleteFile} onSelectEntry={(entry) => setSelectedEntryPath(entry.path)} onBulkDelete={bulkDeleteFiles} onBulkMove={bulkMoveFiles} onBulkCopy={bulkCopyFiles} onAccounts={() => setPage('drives')} />}
          {page === 'transfers' && <TransfersPage actions={recentActions} androidNative={isAndroidNative} />}
          {page === 'drives' && <AccountsPage accounts={accounts} notice={accountNotice} busy={accountsBusy} mountDriver={appInfo?.mountDriver ?? ''} driverInstalled={appInfo?.driverInstalled ?? false} onAdd={() => setDialog(true)} onRefreshQuota={refreshQuotaNow} onMountChange={changeMountState} onRenameAccount={renameAccount} onRemove={removeAccount} androidNative={isAndroidNative} onBrowseAndroid={openAndroidFiles} onOpenMount={(id) => void window.terraDesktop?.openMountFolder(id)} onSetup={(driver) => void window.terraDesktop?.openSetup(driver)} onSelect={(id) => { setSelectedAccountId(id); setPage('files'); }} />}
          {page === 'settings' && <SettingsPage accounts={accounts} launchAtLogin={launchAtLogin} setLaunchAtLogin={setLaunchAtLogin} notifications={notifications} setNotifications={setNotifications} autoMountAccounts={autoMountAccounts} setAutoMountAccounts={setAutoMountAccounts} autoReconnect={autoReconnect} setAutoReconnect={setAutoReconnect} defaultMountLocation={defaultMountLocation} onChooseMountLocation={chooseDefaultMountLocation} onSave={savePreferences} saved={saved} appInfo={appInfo} linkingAccount={linkingAccount} onLinkTeraBox={() => void linkTeraBoxAccount()} notice={accountNotice} onManageAccounts={() => setPage('drives')} onDisconnect={removeAccount} onSetup={(driver) => void window.terraDesktop?.openSetup(driver)} />}
          <footer className="page-footer"><span>TerraDrive <span className="footer-dot">·</span> live account state</span><span>Version {appInfo?.version ?? '0.2.20'} <span className="footer-dot">·</span> {appInfo?.platform ?? 'web preview'}</span></footer>
        </div>
      </main>
      {dialog && <ConnectDialog onClose={() => setDialog(false)} onAdded={handleAccountAdded} androidNative={isAndroidNative} />}
    </div>
  );
}

function Overview({ accounts, files, recentActions, totalQuota, goToFiles, goToDrives, goToSettings, openConnect, androidNative, onOpenFile }: { accounts: TerraAccount[]; files: TerraDesktopFile[]; recentActions: RecentAction[]; totalQuota: { total: number; used: number } | null; goToFiles: () => void; goToDrives: () => void; goToSettings: () => void; openConnect: () => void; androidNative: boolean; onOpenFile: (entry: TerraDesktopFile) => void }) {
  const mounted = accounts.filter((account) => account.mounted).length;
  const quotaPercent = totalQuota ? Math.min(100, totalQuota.used / totalQuota.total * 100) : 0;
  const actualFiles = files.slice(0, 5);
  return <section className="content-wrap">
    <div className="welcome-row"><div><div className="eyebrow">TERABOX VIRTUAL DRIVE <span className="eyebrow-line" /></div><h1>{androidNative ? <>Your TeraBox files, <span>right inside TerraDrive.</span></> : <>Your cloud files, <span>always current.</span></>}</h1><p className="intro-copy">{androidNative ? 'Browse, upload, download and organize your cloud files directly in TerraDrive.' : 'Manage each verified session as its own real-time drive.'}</p></div><button className="button-primary" onClick={openConnect}><Plus size={17} /> Add session</button></div>
    <div className="overview-grid"><div className="overview-main">
      <div className="storage-hero panel"><div className="storage-hero-copy"><div className="section-kicker"><HardDrive size={15} /> {androidNative ? 'ANDROID STORAGE ACCESS' : 'LIVE DRIVE QUOTA'} <span className="preview-label">{totalQuota ? 'LIVE' : '—'}</span></div><h2>{androidNative ? 'Android cloud storage' : 'Storage from connected accounts'}</h2><p>{androidNative ? 'Your connected accounts appear as separate drives inside the app and Android Files.' : 'Quota is read from connected accounts; values are not estimated.'}</p><div className="storage-total"><strong>{totalQuota ? formatBytes(totalQuota.used) : '—'}</strong><span>{totalQuota ? `used of ${formatBytes(totalQuota.total)}` : 'quota unavailable'}</span></div><div className="hero-track"><span style={{ width: `${quotaPercent}%` }} /></div><div className="storage-breakdown"><span><i className="legend green" />{androidNative ? `${mounted} account${mounted === 1 ? '' : 's'} available` : `${mounted} mounted drive${mounted === 1 ? '' : 's'}`}</span>{totalQuota && <span>{quotaPercent.toFixed(1)}% used</span>}</div></div><div className="ring-wrap"><div className="storage-ring"><div><strong>{androidNative ? 'SAF' : totalQuota ? `${Math.round(quotaPercent)}%` : '—'}</strong><span>{androidNative ? 'enabled' : 'used'}</span></div></div><div className="ring-caption"><span className="ring-check"><Check size={12} /></span>{androidNative ? 'Android Files' : totalQuota ? 'Live quota' : 'No quota data'}</div></div></div>
      <div className="section-heading"><div><h2>{androidNative ? 'Cloud files' : 'Drive root'}</h2><p>{androidNative ? 'Browse your connected cloud account' : 'Live contents of the selected mounted account'}</p></div><button className="text-action" onClick={goToFiles}>Open files <ArrowRight size={15} /></button></div>
      {actualFiles.length ? <FileTable files={actualFiles.map((entry) => displayFile(entry))} onOpen={onOpenFile} /> : <div className="accounts-empty panel"><span className="accounts-empty-icon"><FolderOpen size={20} /></span><h2>{mounted ? 'This drive is empty' : 'Mount a drive to see files'}</h2><p>Only files returned by the mounted TeraBox drive are shown here; no sample rows are used.</p><button className="button-dark" onClick={mounted ? goToFiles : goToDrives}>{mounted ? 'Browse files' : 'Manage drives'} <ArrowRight size={15} /></button></div>}
      <div className="feature-row"><div className="feature-card"><span className="feature-icon mint"><ShieldCheck size={18} /></span><div><b>{androidNative ? 'Private sessions' : 'Encrypted sessions'}</b><p>{androidNative ? 'Session values stay encrypted with Android Keystore.' : 'Secrets are stored with the operating system credential service.'}</p></div></div><div className="feature-card"><span className="feature-icon sand"><RefreshCw size={18} /></span><div><b>Live file refresh</b><p>Visible directory contents refresh from the drive every five seconds.</p></div></div></div>
    </div><aside className="overview-side"><div className="connection-panel panel"><div className="side-panel-head"><span className="side-icon">{mounted ? <HardDrive size={18} /> : <CloudOff size={18} />}</span><span className="small-status">{mounted} MOUNTED</span></div><h3>{mounted ? 'Your drives are ready' : 'Connect a TeraBox drive'}</h3><p>{accounts.length ? `${accounts.length} saved account session${accounts.length === 1 ? '' : 's'}. Each drive appears independently in your file manager.` : 'Add a session from your own browser. It is verified and encrypted locally.'}</p><button className="button-dark" onClick={accounts.length ? goToDrives : openConnect}>{accounts.length ? 'Manage drives' : 'Connect account'} <ArrowRight size={15} /></button><div className="mount-target"><HardDrive size={14} /><span><b>{androidNative ? 'Android storage location' : 'OS mount requirement'}</b><small>{androidNative ? 'Separate account roots in Android Files' : 'macOS: macFUSE · Windows: WinFsp · Linux: FUSE 3'}</small></span></div><div className="privacy-note"><LockKeyhole size={14} /><span>Session values are secrets. Never share them in chat or screenshots.</span></div></div>
      <div className="activity-panel panel"><div className="side-heading"><h3>Recent activity</h3><button className="more-button" onClick={goToFiles} aria-label="View files"><ArrowRight size={16} /></button></div>{recentActions.length ? <div className="recent-activity-list">{recentActions.slice(0, 4).map((item) => <div key={item.id}><b>{item.text}</b><small>{formatDate(item.at)}</small></div>)}</div> : <div className="activity-empty"><span className="activity-empty-icon"><Activity size={18} /></span><b>No app actions yet</b><p>Uploads and file changes started in TerraDrive will appear here.</p></div>}</div>
      <div className="tip-panel"><span className="tip-spark"><Sparkles size={16} /></span><div><b>Keyboard shortcuts</b><p>⌘/Ctrl+K search · ⌘/Ctrl+U upload · ⌘/Ctrl+R refresh.</p><button onClick={goToSettings}>See all shortcuts <ArrowRight size={13} /></button></div></div>
    </aside></div>
  </section>;
}

function FileTable({ files, onOpen, onRename, onMove, onCopy, onDelete, onSelect, viewMode = 'list', selectedPaths = [], onToggleSelected }: { files: DisplayFile[]; onOpen: (entry: TerraDesktopFile) => void; onRename?: (entry: TerraDesktopFile) => void; onMove?: (entry: TerraDesktopFile) => void; onCopy?: (entry: TerraDesktopFile) => void; onDelete?: (entry: TerraDesktopFile) => void; onSelect?: (entry: TerraDesktopFile) => void; viewMode?: 'list' | 'grid'; selectedPaths?: string[]; onToggleSelected?: (path: string, checked: boolean) => void }) {
  return <div className={`file-table panel ${viewMode === 'grid' ? 'grid-view' : ''}`}><div className="file-table-head"><span><input className="file-select" type="checkbox" aria-label="Select all files" checked={files.length > 0 && selectedPaths.length === files.length} onChange={(event) => files.forEach((file) => onToggleSelected?.(file.entry.path, event.target.checked))} /></span><span>Name</span><span>Location</span><span>Modified</span><span>Size</span><span /></div>{files.map((file) => <div className="file-row" key={file.entry.path}><input className="file-select" type="checkbox" aria-label={'Select ' + file.entry.name} checked={selectedPaths.includes(file.entry.path)} onChange={(event) => onToggleSelected?.(file.entry.path, event.target.checked)} /><button className="file-name file-name-button" onFocus={() => onSelect?.(file.entry)} onClick={() => onOpen(file.entry)}><FileGlyph kind={file.kind} /><span>{file.entry.name}</span></button><span className="file-location">{file.location}</span><span className="file-modified">{file.modified}</span><span className="file-size">{file.size}</span>{onRename && onMove && onDelete ? <details className="file-actions"><summary className="more-button" aria-label={`Actions for ${file.entry.name}`}><MoreHorizontal size={17} /></summary><div><button onClick={() => onRename(file.entry)}>Rename</button><button onClick={() => onMove(file.entry)}>Move…</button>{onCopy && <button onClick={() => onCopy(file.entry)}>Copy…</button>}<button onClick={() => onDelete(file.entry)}>Delete</button></div></details> : <button className="more-button" aria-label={`Open ${file.entry.name}`} onClick={() => onOpen(file.entry)}><ArrowRight size={15} /></button>}</div>)}</div>;
}

function FilesPage({ accounts, selectedAccountId, onSelectAccount, files, query, folder, setFolder, androidNative, desktopAvailable, loading, notice, onRefresh, onUpload, onCreateFolder, onOpen, onRename, onMove, onCopy, onDelete, onSelectEntry, onBulkDelete, onBulkMove, onBulkCopy, onAccounts }: { accounts: TerraAccount[]; selectedAccountId: string; onSelectAccount: (id: string) => void; files: DisplayFile[]; query: string; folder: string; setFolder: (value: string) => void; androidNative: boolean; desktopAvailable: boolean; loading: boolean; notice: string; onRefresh: () => Promise<void>; onUpload: () => Promise<void>; onCreateFolder: () => Promise<void>; onOpen: (entry: TerraDesktopFile) => void; onRename: (entry: TerraDesktopFile) => void; onMove: (entry: TerraDesktopFile) => void; onCopy: (entry: TerraDesktopFile) => void; onDelete: (entry: TerraDesktopFile) => void; onSelectEntry: (entry: TerraDesktopFile) => void; onBulkDelete: (entries: TerraDesktopFile[]) => Promise<void>; onBulkMove: (entries: TerraDesktopFile[]) => Promise<void>; onBulkCopy: (entries: TerraDesktopFile[]) => Promise<void>; onAccounts: () => void }) {
  const [sortBy, setSortBy] = useState<'name' | 'modified' | 'size'>('name');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  useEffect(() => setSelectedPaths([]), [folder, selectedAccountId]);
  const selectedEntries = sortedFiles.filter((file) => selectedPaths.includes(file.entry.path)).map((file) => file.entry);
  const sortedFiles = [...files].sort((left, right) => {
    if (sortBy === 'size') return right.entry.sizeBytes - left.entry.sizeBytes;
    if (sortBy === 'modified') return new Date(right.entry.modifiedAt).getTime() - new Date(left.entry.modifiedAt).getTime();
    return left.entry.name.localeCompare(right.entry.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  const crumbs = folder ? folder.split('/') : [];
  if (!desktopAvailable && !androidNative) return <section className="content-wrap files-content"><div className="eyebrow">YOUR LIBRARY</div><h1>My files</h1><div className="accounts-empty panel"><h2>Desktop app required</h2><p>This browser does not have access to local drive mounts. Open TerraDrive desktop to browse live files.</p></div></section>;
  if (!accounts.some((account) => account.mounted)) return <section className="content-wrap files-content"><div className="eyebrow">YOUR LIBRARY</div><h1>My files</h1><div className="accounts-empty panel"><span className="accounts-empty-icon"><FolderOpen size={20} /></span><h2>Mount an account first</h2><p>After a drive is mounted, TerraDrive will list the live contents here.</p><button className="button-dark" onClick={onAccounts}>Manage drives <ArrowRight size={15} /></button></div></section>;
  return <section className="content-wrap files-content"><div className="files-title-row"><div><div className="eyebrow">{androidNative ? 'ANDROID CLOUD FILES' : 'LIVE DRIVE CONTENTS'}</div><h1>My files</h1><p className="intro-copy">{androidNative ? 'Browse and manage TeraBox files inside TerraDrive.' : 'Changes refresh automatically every five seconds.'}</p></div><div className="files-page-actions"><select value={selectedAccountId} onChange={(event) => onSelectAccount(event.target.value)} aria-label="Choose mounted account">{accounts.filter((account) => account.mounted).map((account) => <option key={account.id} value={account.id}>{account.displayName || account.email || 'TeraBox account'}</option>)}</select><button className="button-dark" onClick={() => void onRefresh()} title="Refresh (⌘/Ctrl+R)"><RefreshCw size={16} /> Refresh</button><label className="sort-control">Sort <select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)} aria-label="Sort files"><option value="name">Name</option><option value="modified">Modified</option><option value="size">Size</option></select></label><button className={`view-toggle ${viewMode === 'grid' ? 'active' : ''}`} onClick={() => setViewMode(viewMode === 'list' ? 'grid' : 'list')} aria-label={`Switch to ${viewMode === 'list' ? 'grid' : 'list'} view`}><LayoutGrid size={16} /></button><button className="button-dark" onClick={() => void onCreateFolder()} title="New folder (⌘/Ctrl+Shift+N)"><Plus size={16} /> New folder</button><button className="button-primary" onClick={() => void onUpload()} title="Upload (⌘/Ctrl+U)"><UploadCloud size={16} /> Upload</button></div></div>
    {selectedEntries.length > 0 && <div className="bulk-toolbar"><span>{selectedEntries.length} selected</span><button onClick={() => void onBulkMove(selectedEntries).then(() => setSelectedPaths([]))}>Move</button><button onClick={() => void onBulkCopy(selectedEntries).then(() => setSelectedPaths([]))}>Copy</button><button onClick={() => setSelectedPaths([])}>Clear</button><button className="bulk-delete" onClick={() => { void onBulkDelete(selectedEntries).then(() => setSelectedPaths([])); }}>Delete selected</button></div>}
    <div className="folder-tabs"><button className={!folder ? 'selected' : ''} onClick={() => setFolder('')}><Home size={14} /> Drive root</button>{crumbs.map((part, index) => <span className="crumb-part" key={`${part}-${index}`}><ChevronRight size={14} /><button className={index === crumbs.length - 1 ? 'selected' : ''} onClick={() => setFolder(crumbs.slice(0, index + 1).join('/'))}>{part}</button></span>)}<span className="folder-spacer" /><span className="folder-live">{loading ? 'Refreshing…' : `${files.length} item${files.length === 1 ? '' : 's'}`}</span></div>
    {notice && <div className="account-notice">{notice}</div>}{query && <div className="files-toolbar">Search in this folder: “{query}”</div>}
    {sortedFiles.length ? <FileTable files={sortedFiles} viewMode={viewMode} onOpen={onOpen} onRename={onRename} onMove={onMove} onCopy={onCopy} onDelete={onDelete} onSelect={onSelectEntry} selectedPaths={selectedPaths} onToggleSelected={(path, checked) => setSelectedPaths((current) => checked ? [...new Set([...current, path])] : current.filter((item) => item !== path))} /> : <div className="empty-search panel">{loading ? <RefreshCw size={20} /> : <FolderOpen size={20} />}<b>{loading ? 'Reading live drive…' : query ? 'No matching files' : 'This folder is empty'}</b><span>{query ? 'Try another name or clear the search.' : 'Upload a file or create a folder to get started.'}</span></div>}
  </section>;
}

function AccountsPage({ accounts, notice, busy, mountDriver, driverInstalled, onAdd, onRefreshQuota, onMountChange, onRenameAccount, onRemove, androidNative, onBrowseAndroid, onOpenMount, onSetup, onSelect }: { accounts: TerraAccount[]; notice: string; busy: boolean; mountDriver: string; driverInstalled: boolean; onAdd: () => void; onRefreshQuota: () => Promise<void>; onMountChange: (accountId: string, mounted: boolean) => void; onRenameAccount: (account: TerraAccount) => void; onRemove: (account: TerraAccount) => void; androidNative: boolean; onBrowseAndroid: () => void; onOpenMount: (accountId: string) => void; onSetup: (driver: string) => void; onSelect: (accountId: string) => void }) {
  const mountedCount = accounts.filter((account) => account.mounted).length;
  return <section className="content-wrap accounts-content"><div className="accounts-title-row"><div><div className="eyebrow">SEPARATE SESSIONS, SEPARATE DRIVES</div><h1>Accounts & drives</h1><p className="intro-copy">One verified session per account, with isolated storage.</p></div><div className="topbar-actions">{androidNative && <button className="button-dark" onClick={onBrowseAndroid}><FolderOpen size={15} /> Browse files</button>}{accounts.length > 0 && <button className="button-dark" onClick={() => void onRefreshQuota()}><RefreshCw size={15} /> Refresh quota</button>}<button className="button-primary" onClick={onAdd}><Plus size={17} /> Connect another session</button></div></div>
    <div className="account-summary"><div className="account-stat"><span className="account-stat-icon"><Cloud size={17} /></span><div><b>{accounts.length}</b><span>Connected sessions</span></div></div><div className="account-stat"><span className="account-stat-icon blue"><HardDrive size={17} /></span><div><b>{mountedCount}</b><span>{androidNative ? 'Android Files roots' : 'Mounted drives'}</span></div></div><div className="account-stat account-stat-note"><ShieldCheck size={16} /><span>{androidNative ? 'Sessions are encrypted with Android Keystore.' : 'Sessions are stored encrypted; each drive has its own mount path.'}</span></div></div>
    {!androidNative && mountDriver && <div className={`account-notice driver-notice ${driverInstalled ? 'driver-ready' : 'driver-missing'}`}><HardDrive size={15} /><span>{mountDriver}: {driverInstalled ? (mountDriver === 'macFUSE' ? 'macFUSE and libfuse detected; reinstall is not needed.' : 'detected and available.') : 'not detected on this device.'}</span>{!driverInstalled && <button className="text-action" onClick={() => onSetup(mountDriver)}>{mountDriver === 'macFUSE' ? 'Install macFUSE' : `Set up ${mountDriver}`} <ArrowRight size={14} /></button>}{mountDriver === 'macFUSE' && !driverInstalled && <small className="driver-steps-inline">Install macFUSE, approve its system software in macOS Privacy & Security (or the installer prompt), restart if requested, then try mounting again.</small>}</div>}
    {notice && <div className="account-notice"><ShieldCheck size={15} /> <span>{notice}</span>{!androidNative && !driverInstalled && /macfuse|winfsp|fuse 3/i.test(notice) && <button className="text-action" onClick={() => onSetup(mountDriver)}>Set up {mountDriver} <ArrowRight size={14} /></button>}</div>}
    {busy ? <div className="accounts-empty panel"><RefreshCw size={20} /><h2>Loading saved accounts…</h2></div> : accounts.length === 0 ? <div className="accounts-empty panel"><span className="accounts-empty-icon"><CloudOff size={20} /></span><h2>No sessions connected</h2><p>{androidNative ? 'Add a browser session for each TeraBox account.' : 'Connect your TeraBox session to create a separate mounted drive.'}</p><button className="button-dark" onClick={onAdd}><Plus size={15} /> Add first session</button></div> : <div className="account-list">{accounts.map((account, index) => <div className="account-card panel" key={account.id}><div className="account-avatar">{index + 1}</div><div className="account-copy"><b>{account.displayName || account.email || 'TeraBox account'}</b><span>{account.email || 'Identity not provided by TeraBox'} · {account.mountPath} · {account.quota ? `${formatBytes(account.quota.usedBytes)} of ${formatBytes(account.quota.totalBytes)} used` : 'Storage information unavailable.'}</span></div><span className={`account-status ${account.mounted ? 'mounted' : ''}`}>{account.mounted ? (androidNative ? 'In Android Files' : 'Mounted') : 'Not mounted'}</span>{!androidNative && account.mounted && <button className="account-action" onClick={() => onSelect(account.id)}>Browse</button>}<button className="account-action" onClick={() => onRenameAccount(account)}>Rename</button><button className="account-action" onClick={() => onMountChange(account.id, account.mounted)}>{account.mounted ? (androidNative ? 'Hide' : 'Unmount') : (androidNative ? 'Show in Files' : 'Mount drive')}</button>{!androidNative && account.mounted && <button className="account-action" onClick={() => onOpenMount(account.id)}>{mountDriver === 'macFUSE' ? 'Show in Finder' : 'Open folder'}</button>}<button className="account-remove" onClick={() => onRemove(account)} aria-label={`Remove account ${index + 1}`}>Remove</button></div>)}</div>}
  </section>;
}

function TransfersPage({ actions, androidNative }: { actions: RecentAction[]; androidNative: boolean }) {
  const [transfers, setTransfers] = useState<AndroidTransfer[]>([]);
  const [loading, setLoading] = useState(androidNative);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!androidNative) return;
    let active = true;
    const refresh = async () => {
      try {
        const result = await androidDrive.listTransfers();
        if (active) { setTransfers(result.transfers); setLoading(false); }
      } catch (error) {
        if (active) { setNotice(error instanceof Error ? error.message : 'Could not refresh transfers.'); setLoading(false); }
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [androidNative]);
  const cancel = async (id: string) => {
    try { await androidDrive.cancelTransfer({ transferId: id }); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not cancel this transfer.'); }
  };
  const retry = async (id: string) => {
    try { await androidDrive.retryTransfer({ transferId: id }); setNotice('Transfer queued again.'); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not retry this transfer.'); }
  };
  const activeTransfers = transfers.filter((item) => item.state === 'running' || item.state === 'enqueued' || item.state === 'blocked');
  const history = transfers.filter((item) => !activeTransfers.includes(item));
  const label = (state: string) => state === 'enqueued' ? 'Queued' : state === 'running' ? 'In progress' : state === 'succeeded' ? 'Completed' : state === 'failed' ? 'Failed' : state === 'cancelled' ? 'Cancelled' : state;
  const name = (item: AndroidTransfer) => item.current || item.name || (item.cloudPath ? item.cloudPath.split('/').pop() : '') || (item.direction === 'upload' ? 'Upload' : 'Download');
  return <section className="content-wrap transfers-content">
    <div className="eyebrow">FILE ACTIVITY</div><h1>Transfers & activity</h1>
    <p className="intro-copy">{androidNative ? 'Android transfers are managed by WorkManager and can continue while TerraDrive is in the background.' : 'Completed uploads and downloads started in TerraDrive are recorded here.'}</p>
    {androidNative ? <>
      {notice && <div className="account-notice">{notice}</div>}
      <div className="transfer-section-heading"><h2>In progress</h2><span>{activeTransfers.length} active</span></div>
      {activeTransfers.length ? <div className="transfer-cards">{activeTransfers.map((item) => <div className="transfer-card panel" key={item.id}>
        <div className="transfer-card-top"><span className="transfer-direction"><ArrowUpFromLine size={16} /></span><div className="transfer-card-copy"><b>{name(item)}</b><span>{item.direction === 'upload' ? 'Uploading to cloud' : 'Downloading from cloud'} · {label(item.state)}</span></div><button className="account-action" onClick={() => void cancel(item.id)}>Cancel</button></div>
        <div className="transfer-progress-track"><span style={{ width: (item.bytesTotal && item.bytesTotal > 0 ? Math.min(100, (item.bytesDone || 0) / item.bytesTotal * 100) : Math.min(100, item.completed / Math.max(1, item.total) * 100)) + "%" }} /></div>
        <div className="transfer-progress-meta"><span>{item.bytesTotal && item.bytesTotal > 0 ? formatBytes(item.bytesDone || 0) + " of " + formatBytes(item.bytesTotal) : item.state === "running" ? "Preparing transfer…" : "Waiting for network"}</span><span>{item.bytesTotal && item.bytesTotal > 0 ? Math.round((item.bytesDone || 0) / item.bytesTotal * 100) + "%" : item.completed + "/" + item.total}</span></div>
      </div>)}</div> : <div className="transfer-empty panel"><span className="transfer-empty-icon"><ArrowUpFromLine size={20} /></span><h2>{loading ? 'Loading transfer queue…' : 'No active transfers'}</h2><p>Uploads and downloads started from My files appear here and in Android notifications.</p></div>}
      <div className="transfer-section-heading"><h2>Transfer history</h2><span>{history.length} tasks</span></div>
      {history.length ? <div className="transfer-history panel">{history.slice().reverse().map((item) => <div className="transfer-history-row" key={item.id}>
        <span className={'transfer-history-status ' + item.state}>{item.state === 'succeeded' ? <Check size={14} /> : item.state === 'failed' ? <X size={14} /> : <Activity size={14} />}</span>
        <div><b>{name(item)}</b><small>{item.direction === 'upload' ? 'Upload' : 'Download'} · {label(item.state)}</small>{item.error && <small className="transfer-error">{item.error}</small>}</div>{item.state === 'failed' && <button className="account-action" onClick={() => void retry(item.id)}>Retry</button>}
      </div>)}</div> : <p className="transfer-history-empty">Completed and failed tasks will be listed here.</p>}
    </> : <div className="transfer-empty panel"><span className="transfer-empty-icon"><ArrowUpFromLine size={20} /></span><h2>{actions.length ? actions.length + ' recent actions' : 'No app transfers yet'}</h2>{actions.length ? <div className="transfer-activity-list">{actions.map((action) => <div key={action.id}><Check size={15} /><b>{action.text}</b><span>{formatDate(action.at)}</span></div>)}</div> : <p>Use Upload or open a file from My files. Each confirmed operation appears here; no placeholder counts are shown.</p>}</div>}
  </section>;
}

function SettingsPage({ accounts, launchAtLogin, setLaunchAtLogin, notifications, setNotifications, autoMountAccounts, setAutoMountAccounts, autoReconnect, setAutoReconnect, defaultMountLocation, onChooseMountLocation, onSave, saved, appInfo, linkingAccount, onLinkTeraBox, notice, onManageAccounts, onDisconnect, onSetup }: { accounts: TerraAccount[]; launchAtLogin: boolean; setLaunchAtLogin: (value: boolean) => void; notifications: boolean; setNotifications: (value: boolean) => void; autoMountAccounts: boolean; setAutoMountAccounts: (value: boolean) => void; autoReconnect: boolean; setAutoReconnect: (value: boolean) => void; defaultMountLocation: string; onChooseMountLocation: () => void; onSave: () => void; saved: boolean; appInfo: { version: string; platform: string; arch?: string; mountDriver?: string; driverInstalled?: boolean } | null; linkingAccount: boolean; onLinkTeraBox: () => void; notice: string; onManageAccounts: () => void; onDisconnect: (account: TerraAccount) => void; onSetup: (driver: string) => void }) {
  const desktopReady = Boolean(appInfo?.mountDriver);
  return <section className="content-wrap settings-content"><div className="eyebrow">MAKE IT YOURS</div><h1>Preferences</h1><p className="intro-copy">{desktopReady ? 'Shortcuts work with ⌘ on Mac and Ctrl on Windows/Linux.' : 'App information and device-specific settings.'}</p><div className="settings-layout"><div className="settings-main">
    {desktopReady ? <>
      <div className="settings-card panel"><div className="settings-card-heading"><span className="settings-icon"><HardDrive size={17} /></span><div><h2>Desktop behavior</h2><p>Closing the window keeps TerraDrive in the system tray/menu bar where supported; quit from the tray to close the app. If no tray is available, the UI closes normally. Detached mounted drives stay mounted until unmounted or the computer shuts down.</p></div></div><div className="settings-option"><div><b>Launch when I sign in</b><p>Start in the tray and restore saved mounts in your user session.</p></div><Toggle checked={launchAtLogin} onChange={setLaunchAtLogin} /></div><div className="settings-option no-border"><div><b>Transfer notifications</b><p>Show a system notification when an in-app upload or download completes.</p></div><Toggle checked={notifications} onChange={setNotifications} /></div></div>
      <div className="settings-card panel"><div className="settings-card-heading"><span className="settings-icon blue"><Command size={17} /></span><div><h2>Keyboard shortcuts</h2><p>Available in the desktop app from any page.</p></div></div><Shortcut label="Search current folder" keys="⌘/Ctrl + K" /><Shortcut label="Upload files" keys="⌘/Ctrl + U" /><Shortcut label="Create folder" keys="⌘/Ctrl + Shift + N" /><Shortcut label="Refresh live files" keys="⌘/Ctrl + R" /><Shortcut label="Rename selected item" keys="F2" /><Shortcut label="Move selected item" keys="⌘/Ctrl + Shift + M" /><Shortcut label="Delete selected item" keys="⌘/Ctrl + Backspace" /><Shortcut label="Overview · Files · Transfers · Drives · Preferences" keys="⌘/Ctrl + 1–5" /><Shortcut label="Close dialog / clear focus" keys="Esc" /></div>
    </> : <div className="settings-card panel"><div className="settings-card-heading"><span className="settings-icon"><ShieldCheck size={17} /></span><div><h2>{appInfo?.platform === 'Android · Storage Access Framework' ? 'Android app' : 'Desktop settings'}</h2><p>{appInfo?.platform === 'Android · Storage Access Framework' ? 'Android system settings and the file picker control device-level permissions.' : 'Open the installed desktop build to manage login behavior, notifications, and keyboard shortcuts.'}</p></div></div>{appInfo?.platform === 'Android · Storage Access Framework' ? <p className="intro-copy">Account sessions are encrypted with Android Keystore. Use Android Files to browse mounted accounts.</p> : <p className="intro-copy">This browser preview cannot change computer startup settings.</p>}</div>}
    <div className="settings-card panel cloud-accounts-settings"><div className="settings-card-heading"><span className="settings-icon"><Cloud size={17} /></span><div><div className="eyebrow">CLOUD ACCOUNTS</div><h2>Linked Accounts</h2><p>Manage your connected cloud storage providers.</p></div></div>
      {notice && <div className="account-notice">{notice}</div>}{accounts.length ? <div className="cloud-linked-list">{accounts.map((account) => <div className="cloud-linked-card" key={account.id}><div className="cloud-linked-copy"><b>{account.displayName || account.email || 'TeraBox account'}</b><span>{account.connectionStatus === 'connected' || !account.connectionStatus ? 'Connected' : account.connectionStatus} · {account.quota ? `${formatBytes(account.quota.usedBytes)} used of ${formatBytes(account.quota.totalBytes)}` : 'Storage information unavailable.'} · {account.mounted ? 'Mounted' : 'Not mounted'}</span></div><div className="cloud-linked-actions"><button className="account-action" onClick={onManageAccounts}>Manage</button><button className="account-remove" onClick={() => onDisconnect(account)}>Disconnect</button></div></div>)}</div> : <p className="cloud-empty">No linked TeraBox accounts yet.</p>}
      <div className="settings-option"><div><b>Automatically reconnect</b><p>Transient network failures only; expired credentials require interactive sign-in.</p></div>{desktopReady ? <Toggle checked={autoReconnect} onChange={setAutoReconnect} /> : <span className="cloud-desktop-only">Desktop only</span>}</div>
      <div className="settings-option"><div><b>Automatically mount on startup</b><p>Restore saved drives when TerraDrive launches.</p></div>{desktopReady ? <Toggle checked={autoMountAccounts} onChange={setAutoMountAccounts} /> : <span className="cloud-desktop-only">Desktop only</span>}</div>
      <div className="settings-option"><div><b>Default mount location</b><p>{appInfo?.platform === 'Windows' ? 'Windows selects a free drive letter automatically.' : appInfo?.platform === 'Android · Storage Access Framework' ? 'Android uses separate roots in the system Files provider.' : defaultMountLocation || 'Platform default · future accounts only'}</p></div>{desktopReady && appInfo?.platform !== 'Windows' && <button className="account-action" onClick={onChooseMountLocation}>Choose…</button>}</div>
      <div className="auth-compatibility-note"><b>Sign-in availability</b><span>Official OAuth and QR authorization are not configured. Desktop can offer an isolated, user-consented TeraBox web-session compatibility flow. Android cannot read Custom Tab or external-browser cookies, so linking is not available there without a supported OAuth/QR callback.</span></div>
      <div className="cloud-link-actions"><button className="button-primary" disabled={!desktopReady || linkingAccount} onClick={onLinkTeraBox}><Plus size={17} /> {linkingAccount ? 'Waiting for TeraBox…' : 'Link TeraBox Account'}</button><button className="button-dark" onClick={onManageAccounts}>Manage Accounts <ArrowRight size={15} /></button></div>
      {desktopReady && <div className="settings-save-row"><span>{saved ? <><Check size={14} /> Preferences saved</> : 'Preferences are stored on this device.'}</span><button className="button-primary" onClick={onSave}>{saved ? 'Saved' : 'Save preferences'}</button></div>}
    </div>
  </div><aside className="settings-aside"><div className="about-card panel"><div className="about-mark"><img className="brand-image" src="/terradrive-mark.svg" alt="" /></div><h3>TerraDrive</h3><p>Separate TeraBox sessions, managed locally.</p><div className="about-meta"><span>Version</span><b>{appInfo?.version ?? '0.2.20'}</b></div><div className="about-meta"><span>System</span><b>{appInfo?.platform ?? 'Browser preview'}</b></div></div>{appInfo?.mountDriver && <div className="privacy-card"><LockKeyhole size={16} /><div>{appInfo.mountDriver === 'macFUSE' ? appInfo.driverInstalled ? <><b>macFUSE detected</b><p>macFUSE and its libfuse runtime are present. No reinstall is needed. Mount status is checked against macOS’s live mount table; if mounting fails, the account notice will show the driver’s actual error.</p></> : <><b>macFUSE not detected</b><ol className="driver-steps"><li><b>Step 1:</b> Install macFUSE from its official website.</li><li><b>Step 2:</b> Approve its system software in macOS Privacy & Security or the installer prompt; restart if requested.</li><li><b>Step 3:</b> Return here and mount the drive.</li></ol><button className="text-action" onClick={() => onSetup(appInfo.mountDriver!)}>Install macFUSE <ArrowRight size={13} /></button></> : <><b>{appInfo.mountDriver} setup</b><p>{appInfo.mountDriver} is {appInfo.driverInstalled ? 'detected and available' : 'not detected'}. It is required by the operating system for virtual drives.</p>{!appInfo.driverInstalled && <button className="text-action" onClick={() => onSetup(appInfo.mountDriver!)}>Open {appInfo.mountDriver} setup <ArrowRight size={13} /></button>}</>}</div></div>}<UpdateCard version={appInfo?.version ?? '0.2.20'} platform={appInfo?.platform ?? 'Browser preview'} arch={appInfo?.arch} /></aside></div></section>;
}

function UpdateCard({ version, platform, arch }: { version: string; platform: string; arch?: string }) {
  const [state, setState] = useState<'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error'>('idle');
  const [progress, setProgress] = useState({ received: 0, total: 0 });
  const [androidNotifications, setAndroidNotifications] = useState(true);
  const [androidDownloadStarted, setAndroidDownloadStarted] = useState(false);
  const [latest, setLatest] = useState<{ tag: string; url: string; assetUrl: string } | null>(null);
  const [message, setMessage] = useState('Check GitHub for a newer TerraDrive build.');
  const current = version.replace(/^v/, '');
  useEffect(() => {
    if (!isAndroidNative || state !== 'downloading' || !androidDownloadStarted) return;
    const timer = window.setInterval(() => {
      androidDrive.getUpdateStatus().then((result) => {
        setProgress({ received: result.downloaded ?? 0, total: result.total ?? 0 });
        if (result.status === 'ready') { setState('ready'); setMessage(androidNotifications ? 'Update downloaded. Tap the Android download notification to review and install it.' : 'Update downloaded. Open Android Downloads to review and install the APK.'); }
        else if (result.status === 'error') { setState('error'); setMessage('Android could not download the update. Check free space and try again.'); }
      }).catch(() => undefined);
    }, 1200);
    return () => window.clearInterval(timer);
  }, [state, androidNotifications, androidDownloadStarted]);
  const startDownload = async () => {
    if (!latest) return;
    setState('downloading'); setAndroidDownloadStarted(false); setProgress({ received: 0, total: 0 }); setMessage(`Downloading TerraDrive ${latest.tag}…`);
    if (isAndroidNative) {
      try { const permission = await androidDrive.requestUpdateNotifications(); setAndroidNotifications(permission.granted); await androidDrive.downloadUpdate({ url: latest.assetUrl, version: latest.tag }); setAndroidDownloadStarted(true); }
      catch (error) { setState('error'); setMessage(error instanceof Error ? error.message : 'Could not start the APK download.'); }
      return;
    }
    const unsubscribe = window.terraDesktop?.onUpdateProgress((value) => setProgress(value));
    try { await window.terraDesktop?.downloadUpdate(latest.assetUrl); setState('ready'); setMessage('Installer downloaded. Open it below and approve the operating system install prompt.'); }
    catch (error) { setState('error'); setMessage(error instanceof Error ? error.message : 'Could not download the installer.'); }
    finally { unsubscribe?.(); }
  };
  const check = async () => {
    setState('checking'); setMessage('Checking the latest published release…');
    try {
      const response = await fetch('https://api.github.com/repos/Analoggeek/TerraDrive/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
      if (!response.ok) throw new Error('Release service is unavailable.');
      const release = await response.json();
      const releaseVersion = String(release.tag_name || '').replace(/^v/, '');
      const platformAsset = platform.includes('Android') ? /Android.*\.apk$/i
        : platform.includes('Windows') ? /Setup.*\.exe$/i
          : platform.includes('macOS') ? new RegExp(`${arch === 'arm64' ? 'arm64' : 'x64'}\.dmg$`, 'i')
            : platform.includes('Linux') ? /\.AppImage$/i : null;
      const asset = platformAsset ? release.assets?.find((item: { name: string }) => platformAsset.test(item.name)) : null;
      const result = { tag: release.tag_name, url: release.html_url, assetUrl: asset?.browser_download_url || release.html_url };
      setLatest(result);
      if (releaseVersion.localeCompare(current, undefined, { numeric: true }) > 0) {
        setState('available'); setMessage(`TerraDrive ${release.tag_name} is ready to download.`);
      } else { setState('current'); setMessage(`You’re up to date · ${version}.`); }
    } catch (error) { setState('error'); setMessage(error instanceof Error ? error.message : 'Could not check for updates.'); }
  };
  return <div className="settings-card panel update-card"><div className="settings-card-heading"><span className="settings-icon blue"><RefreshCw size={17} /></span><div><h2>App updates</h2><p>Current version {version}</p></div></div><p className="update-message" aria-live="polite">{message}</p>{state === 'available' && latest && <p className="update-note">Download the matching installer, then approve the OS install prompt. TerraDrive never installs updates silently.{isAndroidNative && ' Android may reject an APK signed with a different CI key; do not uninstall until your account sessions can be re-entered locally.'}</p>}{state === 'downloading' && <div className="update-progress"><progress max={progress.total || 1} value={progress.total ? Math.min(progress.received, progress.total) : undefined} /><span>{progress.total > 0 ? `${Math.min(100, Math.round(progress.received / progress.total * 100))}%` : 'Downloading…'}</span></div>}<div className="update-actions">{state === 'available' && latest && <button className="button-primary" onClick={() => void startDownload()}>Download update <ArrowRight size={14} /></button>}{state === 'ready' && !isAndroidNative && <button className="button-primary" onClick={() => void window.terraDesktop?.openDownloadedUpdate().catch((error) => { setState('error'); setMessage(error instanceof Error ? error.message : 'Could not open the installer.'); })}>Open installer <ArrowRight size={14} /></button>}<button className="button-dark" onClick={() => void check()} disabled={state === 'checking' || state === 'downloading'}>{state === 'checking' ? 'Checking…' : state === 'error' ? 'Try again' : state === 'current' ? 'Check again' : 'Check for updates'}</button></div>{(state === 'available' || state === 'ready') && <small>{isAndroidNative ? 'Open the download notification or Android Downloads to review and approve installation; allow APK installs if prompted.' : 'The installer will open only when you choose. Follow its prompts to replace the current app.'}</small>}</div>;
}

function Shortcut({ label, keys }: { label: string; keys: string }) { return <div className="settings-option shortcut-row"><div><b>{label}</b></div><kbd>{keys}</kbd></div>; }
function Toggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) { return <button className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} onClick={() => onChange(!checked)}><span /></button>; }

function ConnectDialog({ onClose, onAdded, androidNative }: { onClose: () => void; onAdded: (account: TerraAccount, warning: string | null) => void; androidNative: boolean }) {
  const [email, setEmail] = useState('');
  const [sessionCookie, setSessionCookie] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const desktopAvailable = Boolean(window.terraDesktop) || androidNative;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!desktopAvailable) { setError('Session connection is available in the installed app, not this browser preview.'); return; }
    setBusy(true); setError('');
    try {
      const result = androidNative ? await androidDrive.addAccount({ email, sessionCookie }) : await window.terraDesktop!.accounts.add({ email, sessionCookie });
      setSessionCookie(''); onAdded(result.account, result.warning);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not verify this session.'); }
    finally { setBusy(false); }
  }
  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><section className="connect-dialog" role="dialog" aria-modal="true" aria-labelledby="connect-title"><button className="dialog-close" onClick={onClose} aria-label="Close" disabled={busy}><X size={18} /></button><div className="dialog-mark"><Cloud size={23} /></div><div className="eyebrow">ADD A DRIVE SESSION</div><h2 id="connect-title">Connect a TeraBox account</h2><p>{androidNative ? 'Each account appears as a separate storage location in Android Files.' : 'Each email gets its own isolated session and drive.'} Your session ID is equivalent to a password.</p>
    {desktopAvailable ? <form className="session-form" onSubmit={submit}><label>Email used for this TeraBox account<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" required maxLength={254} placeholder="you@example.com" disabled={busy} /></label><label>Browser session ID (NDUS)<input type="password" value={sessionCookie} onChange={(event) => setSessionCookie(event.target.value)} autoComplete="new-password" required maxLength={16000} spellCheck={false} placeholder="Paste NDUS value or ndus=…" disabled={busy} /></label><small className="session-help">Only use a session from an account you own. The NDUS value is verified and stored encrypted {androidNative ? 'with Android Keystore' : 'with your OS credential store'}; never share it in chat or screenshots.</small>{error && <div className="session-error" role="alert">{error}</div>}<div className="dialog-actions"><button type="button" className="button-dark" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="button-primary" disabled={busy || !email.trim() || !sessionCookie.trim()}>{busy ? 'Verifying session…' : androidNative ? 'Verify and add to Android Files' : 'Verify and mount drive'}</button></div></form> : <><p className="android-preview-note">Use the installed TerraDrive app to connect accounts. This web preview does not access your credentials or files.</p><div className="dialog-actions"><button className="button-dark" onClick={onClose}>Close</button></div></>}
  </section></div>;
}
export default App;
