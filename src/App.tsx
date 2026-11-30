import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { androidDrive, isAndroidNative } from './services/android-drive';
import {
  Activity, ArrowDownToLine, ArrowRight, ArrowUpFromLine, Bell, Check,
  ChevronDown, ChevronRight, CircleHelp, Cloud, CloudOff,
  Command, File, FileAudio2, FileImage, FileSpreadsheet, FileText,
  Folder, FolderOpen, HardDrive, Home, LayoutGrid, ListFilter, LockKeyhole,
  MoreHorizontal, Plus, Search, Settings2, ShieldCheck, SlidersHorizontal,
  Sparkles, UploadCloud, X,
} from 'lucide-react';

const isAndroidPreview = import.meta.env.VITE_ANDROID_PREVIEW === 'true';

type Page = 'overview' | 'files' | 'transfers' | 'drives' | 'settings';
type FileKind = 'folder' | 'image' | 'document' | 'sheet' | 'audio' | 'archive';
type CloudFile = { name: string; kind: FileKind; size: string; modified: string; location: string };

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exponent).toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

const sampleFiles: CloudFile[] = [
  { name: 'Design resources', kind: 'folder', size: '—', modified: 'Today, 10:24 AM', location: 'My files' },
  { name: 'Product roadmap 2026.pdf', kind: 'document', size: '4.8 MB', modified: 'Today, 9:12 AM', location: 'My files' },
  { name: 'Summer collection', kind: 'folder', size: '—', modified: 'Yesterday', location: 'My files' },
  { name: 'Brand guide final.fig', kind: 'image', size: '18.2 MB', modified: 'Nov 28, 2026', location: 'Design resources' },
  { name: 'Quarterly plan.xlsx', kind: 'sheet', size: '2.1 MB', modified: 'Nov 27, 2026', location: 'My files' },
  { name: 'Field recordings.wav', kind: 'audio', size: '42.6 MB', modified: 'Nov 25, 2026', location: 'My files' },
  { name: 'Archive 2025.zip', kind: 'archive', size: '328 MB', modified: 'Nov 21, 2026', location: 'My files' },
];

const navItems: { id: Page; label: string; mobileLabel: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'Overview', mobileLabel: 'Home', icon: LayoutGrid },
  { id: 'files', label: 'My files', mobileLabel: 'Files', icon: FolderOpen },
  { id: 'transfers', label: 'Transfers', mobileLabel: 'Activity', icon: Activity },
  { id: 'drives', label: 'Accounts & drives', mobileLabel: 'Drives', icon: Cloud },
  { id: 'settings', label: 'Preferences', mobileLabel: 'Settings', icon: Settings2 },
];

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
  const [autoClear, setAutoClear] = useState(true);
  const [launchAtLogin, setLaunchAtLogin] = useState(false);
  const [notifications, setNotifications] = useState(true);
  const [appInfo, setAppInfo] = useState<{ version: string; platform: string } | null>(isAndroidNative ? { version: '0.2.1', platform: 'Android · Storage Access Framework' } : isAndroidPreview ? { version: '0.2.1', platform: 'Android build' } : null);
  const [accounts, setAccounts] = useState<TerraAccount[]>([]);
  const mountedDriveCount = accounts.filter((account) => account.mounted).length;
  const [accountNotice, setAccountNotice] = useState('');
  const [folder, setFolder] = useState('My files');

  useEffect(() => {
    try {
      const raw = localStorage.getItem('terradrive-preferences');
      if (raw) {
        const prefs = JSON.parse(raw) as { autoClear?: boolean; launchAtLogin?: boolean; notifications?: boolean };
        if (typeof prefs.autoClear === 'boolean') setAutoClear(prefs.autoClear);
        if (typeof prefs.launchAtLogin === 'boolean') setLaunchAtLogin(prefs.launchAtLogin);
        if (typeof prefs.notifications === 'boolean') setNotifications(prefs.notifications);
      }
    } catch { /* Ignore stale local preferences. */ }
    if (isAndroidNative) androidDrive.getAppInfo().then(setAppInfo).catch(() => undefined);
    else window.terraDesktop?.getAppInfo().then(setAppInfo).catch(() => undefined);
    let active = true;
    const refreshAccounts = () => {
      const request = isAndroidNative
        ? androidDrive.listAccounts().then(({ accounts: items }) => items)
        : window.terraDesktop?.accounts.list();
      request?.then((items) => { if (active) setAccounts(items); }).catch(() => undefined);
    };
    refreshAccounts();
    const refreshTimer = window.setInterval(refreshAccounts, 3000);
    return () => { active = false; window.clearInterval(refreshTimer); };
  }, []);

  const filteredFiles = useMemo(() => sampleFiles.filter((file) => {
    const matchesQuery = file.name.toLowerCase().includes(query.toLowerCase());
    const matchesFolder = folder === 'My files' || file.location === folder;
    return matchesQuery && matchesFolder;
  }), [query, folder]);

  function savePreferences() {
    localStorage.setItem('terradrive-preferences', JSON.stringify({ autoClear, launchAtLogin, notifications }));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2200);
  }

  function goToFiles() { setFolder('My files'); setPage('files'); }

  async function refreshAccountsNow() {
    if (isAndroidNative) { setAccounts((await androidDrive.listAccounts()).accounts); return; }
    if (window.terraDesktop) setAccounts(await window.terraDesktop.accounts.list());
  }

  async function openAndroidFiles() {
    try { await androidDrive.openFiles(); }
    catch (error) { setAccountNotice(error instanceof Error ? error.message : 'Could not open Android Files.'); }
  }

  function handleAccountAdded(account: TerraAccount, warning: string | null) {
    setAccounts((current) => [...current.filter((item) => item.id !== account.id), account]);
    setDialog(false);
    setAccountNotice(warning || `${account.email} connected and mounted at ${account.mountPath}.`);
  }

  async function changeMountState(accountId: string, mounted: boolean) {
    if (!window.terraDesktop && !isAndroidNative) return setAccountNotice('Mounting is available in the installed app.');
    try {
      if (isAndroidNative) await androidDrive.setMounted({ accountId, mounted: !mounted });
      else if (mounted) await window.terraDesktop!.accounts.unmount(accountId);
      else await window.terraDesktop!.accounts.mount(accountId);
      await refreshAccountsNow();
      setAccountNotice(mounted ? (isAndroidNative ? 'Account hidden from Android Files.' : 'Drive safely unmounted.') : (isAndroidNative ? 'Account is available in Android Files.' : 'Drive mounted and ready in File Manager.'));
    } catch (error) {
      setAccountNotice(error instanceof Error ? error.message : 'Could not change the drive state.');
    }
  }

  async function removeAccount(account: TerraAccount) {
    if (!window.terraDesktop && !isAndroidNative) return;
    if (!window.confirm(`Remove ${account.email} and its saved session?`)) return;
    try {
      if (isAndroidNative) await androidDrive.removeAccount({ accountId: account.id });
      else await window.terraDesktop!.accounts.remove(account.id);
      await refreshAccountsNow();
      setAccountNotice(`${account.email} removed.`);
    } catch (error) {
      setAccountNotice(error instanceof Error ? error.message : 'Could not remove this account.');
    }
  }

  return (
    <div className={`app-shell ${isAndroidNative || isAndroidPreview ? 'android-native' : ''}`}>
      <aside className="sidebar">
        <button className="brand" onClick={() => setPage('overview')} aria-label="TerraDrive home">
          <span className="brand-mark"><span /><span /><span /></span>
          <span className="brand-name">terra<span>drive</span></span>
        </button>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, mobileLabel, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => setPage(id)} aria-label={label}>
              <Icon size={18} strokeWidth={1.8} /> <span className="nav-full-label">{label}</span><span className="nav-mobile-label">{mobileLabel}</span>
              {id === 'transfers' && <span className="nav-count">0</span>}{id === 'drives' && <span className="nav-count">{accounts.length}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-storage">
          <div className="storage-heading"><span>Storage</span><span className="preview-label">{isAndroidNative ? 'ANDROID FILES' : 'PREVIEW'}</span></div>
          <div className="storage-track"><span /></div>
          <div className="storage-caption"><b>{isAndroidNative ? 'Connected' : '128 GB'}</b><span>{isAndroidNative ? 'through Android Files' : 'of 1 TB used'}</span></div>
          <button className="storage-link" onClick={() => setPage('settings')}>Manage storage <ArrowRight size={13} /></button>
        </div>

        <div className="sidebar-bottom">
          <div className="connection-card">
            <span className="connection-icon"><CloudOff size={16} /></span>
            <div><b>{mountedDriveCount} {isAndroidNative ? 'accounts in Android Files' : 'drives mounted'}</b><small>{accounts.length} account sessions</small></div>
            <span className={`status-dot ${mountedDriveCount > 0 ? 'connected' : ''}`} />
          </div>
          <button className="help-link" onClick={() => setDialog(true)}><CircleHelp size={16} /> Help & connection info</button>
          <div className="profile-row">
            <span className="profile-avatar">TD</span>
            <span className="profile-copy"><b>{accounts.length ? `${accounts.length} TeraBox account${accounts.length === 1 ? '' : 's'}` : 'No account connected'}</b><small>Sessions stored securely</small></span>
            <MoreHorizontal size={18} className="muted-icon" />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-brand" onClick={() => setPage('overview')} aria-label="TerraDrive home"><span className="brand-mark"><span /><span /><span /></span><span className="brand-name">terra<span>drive</span></span></button>
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><b>{navItems.find((item) => item.id === page)?.label}</b></div>
          <div className="topbar-actions">
            <label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search files" aria-label="Search files" /><kbd><Command size={11} /> K</kbd></label>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={17} /><i /></button>
            <button className="top-connect" onClick={() => setDialog(true)}><Plus size={16} /> Add session</button>
          </div>
        </header>

        <div className="page-scroll">
          <div className="preview-banner"><span className="banner-icon"><Sparkles size={16} /></span><span><b>{isAndroidNative ? 'Android Files integration' : window.terraDesktop ? 'Private multi-account drives' : isAndroidPreview ? 'Android build preview' : 'Preview workspace'}</b> — {isAndroidNative ? 'connect a browser session, then browse files through Android’s system file picker.' : window.terraDesktop ? 'session-based mounts are managed here; sample rows below are not live files.' : isAndroidPreview ? 'Android storage integration is being prepared.' : 'sample data only; use the desktop app to connect sessions and mount drives.'}</span>{isAndroidNative ? <button onClick={openAndroidFiles}>Browse files <ArrowRight size={14} /></button> : <button onClick={() => setDialog(true)}>{window.terraDesktop ? 'Add session' : 'How it works'} <ArrowRight size={14} /></button>}</div>
          {page === 'overview' && <Overview accounts={accounts} goToFiles={goToFiles} goToDrives={() => setPage('drives')} goToSettings={() => setPage('settings')} openConnect={() => setDialog(true)} androidNative={isAndroidNative} openAndroidFiles={openAndroidFiles} />}
          {page === 'files' && <FilesPage files={filteredFiles} query={query} folder={folder} setFolder={setFolder} androidNative={isAndroidNative} onBrowseAndroid={openAndroidFiles} />}
          {page === 'transfers' && <TransfersPage openConnect={() => setDialog(true)} />}
          {page === 'drives' && <AccountsPage accounts={accounts} notice={accountNotice} onAdd={() => setDialog(true)} onMountChange={changeMountState} onRemove={removeAccount} androidNative={isAndroidNative} onBrowseAndroid={openAndroidFiles} />}
          {page === 'settings' && <SettingsPage autoClear={autoClear} setAutoClear={setAutoClear} launchAtLogin={launchAtLogin} setLaunchAtLogin={setLaunchAtLogin} notifications={notifications} setNotifications={setNotifications} onSave={savePreferences} saved={saved} appInfo={appInfo} />}
          <footer className="page-footer"><span>TerraDrive <span className="footer-dot">·</span> private by design</span><span>Version {appInfo?.version ?? '0.2.1'} <span className="footer-dot">·</span> {appInfo?.platform ?? 'web preview'}</span></footer>
        </div>
      </main>

      {dialog && <ConnectDialog onClose={() => setDialog(false)} onAdded={handleAccountAdded} androidNative={isAndroidNative} />}
    </div>
  );
}

function Overview({ accounts, goToFiles, goToDrives, goToSettings, openConnect, androidNative, openAndroidFiles }: { accounts: TerraAccount[]; goToFiles: () => void; goToDrives: () => void; goToSettings: () => void; openConnect: () => void; androidNative: boolean; openAndroidFiles: () => void }) {
  const mounted = accounts.filter((account) => account.mounted).length;
  return (
    <section className="content-wrap">
      <div className="welcome-row"><div><div className="eyebrow">TERABOX VIRTUAL DRIVE <span className="eyebrow-line" /></div><h1>{androidNative ? <>Your TeraBox files, <span>right in Android Files.</span></> : <>Your 1 TB drive, <span>right in File Manager.</span></>}</h1><p className="intro-copy">{androidNative ? 'Connect a session once, then open and save files from Android’s file picker.' : 'Connect your browser session, mount the cloud drive, and work with files from your computer.'}</p></div><button className="button-primary" onClick={openConnect}><Plus size={17} /> Add session</button></div>

      <div className="overview-grid">
        <div className="overview-main">
          <div className="storage-hero panel">
            <div className="storage-hero-copy"><div className="section-kicker"><HardDrive size={15} /> {androidNative ? 'ANDROID STORAGE ACCESS' : 'TERABOX STORAGE'} <span className="preview-label">{androidNative ? 'SAF' : 'PREVIEW'}</span></div><h2>{androidNative ? 'Your TeraBox account in Android Files' : 'Your cloud drive, mounted like a disk'}</h2><p>{androidNative ? 'Browse, open, and save account files through Android’s built-in document provider.' : 'In the connected build, files saved to the mounted path will go to your TeraBox account.'}</p><div className="storage-total"><strong>{androidNative ? '—' : <>128 <small>GB</small></>}</strong><span>{androidNative ? 'quota is not reported' : 'used of 1 TB'}</span></div><div className="hero-track"><span style={androidNative ? { width: '0%' } : undefined} /></div><div className="storage-breakdown">{androidNative ? <span><i className="legend green" />Your live files are provided on demand by Android Files.</span> : <><span><i className="legend green" />Files <b>96 GB</b></span><span><i className="legend blue" />Cache <b>32 GB</b></span><span><i className="legend gray" />Available <b>872 GB</b></span></>}</div></div>
            <div className="ring-wrap"><div className="storage-ring"><div><strong>{androidNative ? 'SAF' : '13%'}</strong><span>{androidNative ? 'enabled' : 'used'}</span></div></div><div className="ring-caption"><span className="ring-check"><Check size={12} /></span>{androidNative ? 'Available in Android Files' : 'Storage looks good'}</div></div>
          </div>

          {androidNative ? <div className="section-heading"><div><h2>Cloud files</h2><p>Live files are browsed through Android Files</p></div><button className="text-action" onClick={openAndroidFiles}>Browse now <ArrowRight size={15} /></button></div> : <><div className="section-heading"><div><h2>Example files</h2><p>Illustrative rows only; use the mounted drive for real files</p></div><button className="text-action" onClick={goToFiles}>Browse all <ArrowRight size={15} /></button></div><FileTable files={sampleFiles.slice(0, 4)} /></>}

          <div className="feature-row">
            <div className="feature-card"><span className="feature-icon mint"><ShieldCheck size={18} /></span><div><b>{androidNative ? 'Private sessions' : 'Thoughtful by default'}</b><p>{androidNative ? 'Session values stay encrypted with Android Keystore.' : 'Your settings stay on this device in preview mode.'}</p></div></div>
            <div className="feature-card"><span className="feature-icon sand"><ArrowDownToLine size={18} /></span><div><b>{androidNative ? 'Open and save anywhere' : 'Transfers, made clear'}</b><p>{androidNative ? 'Choose TerraDrive from Android’s file picker in supported apps.' : 'Keep an eye on file activity from one simple queue.'}</p></div></div>
          </div>
        </div>

        <aside className="overview-side">
          <div className="connection-panel panel"><div className="side-panel-head"><span className="side-icon">{mounted > 0 ? <HardDrive size={18} /> : <CloudOff size={18} />}</span><span className="small-status">{androidNative ? `${mounted} ACCOUNT${mounted === 1 ? '' : 'S'} IN FILES` : `${mounted} DRIVE${mounted === 1 ? '' : 'S'} MOUNTED`}</span></div><h3>{mounted > 0 ? 'Your drives are ready' : 'Mount your TeraBox drive'}</h3><p>{androidNative ? (accounts.length > 0 ? `${accounts.length} session${accounts.length === 1 ? '' : 's'} saved. Your accounts are available in Android Files.` : 'Add a browser session to make your TeraBox files available in Android Files.') : (accounts.length > 0 ? `${accounts.length} account session${accounts.length === 1 ? '' : 's'} saved. Mounted drives appear in your computer’s file manager.` : 'Use the session from your own browser to make cloud storage appear in your computer’s file manager.')}</p><button className="button-dark" onClick={androidNative ? (accounts.length > 0 ? openAndroidFiles : openConnect) : (accounts.length > 0 ? goToDrives : openConnect)}>{androidNative ? (accounts.length > 0 ? 'Browse Android Files' : 'Add browser session') : (accounts.length > 0 ? 'Manage drives' : 'Add browser session')} <ArrowRight size={15} /></button><div className="mount-target"><HardDrive size={14} /><span><b>{androidNative ? 'Android storage location' : 'Virtual drive target'}</b><small>{androidNative ? 'Separate TerraDrive account roots in the system file picker' : 'T: on Windows · /Volumes/TeraDrive on macOS · /mnt/terradrive on Linux'}</small></span></div><div className="privacy-note"><LockKeyhole size={14} /><span>{androidNative ? 'Sessions are encrypted with Android Keystore. Never share a session cookie.' : 'A session cookie grants account access. Never share it.'}</span></div></div>
            <div className="activity-panel panel"><div className="side-heading"><h3>Recent activity</h3><button className="more-button" aria-label="More activity"><MoreHorizontal size={18} /></button></div><div className="activity-empty"><span className="activity-empty-icon"><Activity size={18} /></span><b>Nothing moving yet</b><p>Your recent cloud activity will show up here after connection.</p></div></div>
            <div className="tip-panel"><span className="tip-spark"><Sparkles size={16} /></span><div><b>A little tip</b><p>Choose what happens to local cache in Preferences.</p><button onClick={goToSettings}>Explore preferences <ArrowRight size={13} /></button></div></div>
        </aside>
      </div>
    </section>
  );
}

function FileTable({ files }: { files: CloudFile[] }) {
  return <div className="file-table panel"><div className="file-table-head"><span>Name</span><span>Location</span><span>Modified</span><span>Size</span><span /></div>{files.map((file) => <div className="file-row" key={file.name}><div className="file-name"><FileGlyph kind={file.kind} /><span>{file.name}</span></div><span className="file-location">{file.location}</span><span className="file-modified">{file.modified}</span><span className="file-size">{file.size}</span><button className="more-button" aria-label={`More about ${file.name}`}><MoreHorizontal size={17} /></button></div>)}</div>;
}

function FilesPage({ files, query, folder, setFolder, androidNative, onBrowseAndroid }: { files: CloudFile[]; query: string; folder: string; setFolder: (value: string) => void; androidNative: boolean; onBrowseAndroid: () => void }) {
  if (androidNative) return <section className="content-wrap files-content"><div className="files-title-row"><div><div className="eyebrow">ANDROID FILES <span className="eyebrow-line" /></div><h1>Browse cloud files</h1><p className="intro-copy">Open an account from the Android system file picker.</p></div><button className="button-primary" onClick={onBrowseAndroid}><FolderOpen size={17} /> Open Android Files</button></div><div className="transfer-empty panel"><span className="transfer-empty-icon"><HardDrive size={20} /></span><h2>Your cloud appears in Android Files</h2><p>Choose TerraDrive in the system picker’s storage locations to browse, open, and save files. For apps that support Android’s document picker, the same account can be selected from their Open and Save dialogs.</p><button className="button-dark" onClick={onBrowseAndroid}>Browse TeraBox accounts <ArrowRight size={15} /></button><span className="sample-note">Transfers stream through the TeraBox helper; large files may take time on slower connections.</span></div></section>;
  return <section className="content-wrap files-content"><div className="files-title-row"><div><div className="eyebrow">YOUR LIBRARY <span className="eyebrow-line" /></div><h1>My files</h1><p className="intro-copy">A tidy home for everything you keep.</p></div><button className="button-primary disabled-button" disabled title="Cloud connection is not configured"><UploadCloud size={17} /> Upload files</button></div>
    <div className="folder-tabs"><button className={folder === 'My files' ? 'selected' : ''} onClick={() => setFolder('My files')}><Home size={14} /> My files</button><ChevronRight size={14} /><button className={folder === 'Design resources' ? 'selected' : ''} onClick={() => setFolder(folder === 'Design resources' ? 'My files' : 'Design resources')}>Design resources</button><span className="folder-spacer" /><button className="filter-button"><SlidersHorizontal size={15} /> Filter <ChevronDown size={13} /></button><button className="filter-icon" aria-label="Filter files"><ListFilter size={16} /></button></div>
    <div className="files-toolbar"><span>{query ? `${files.length} search result${files.length === 1 ? '' : 's'}` : `${files.length} items`} <span className="preview-label">SAMPLE DATA</span></span><div className="view-switch"><button className="selected" aria-label="List view"><ListFilter size={15} /></button><button aria-label="Grid view"><LayoutGrid size={15} /></button></div></div>
    <FileTable files={files} />
    {files.length === 0 && <div className="empty-search panel"><Search size={20} /><b>No matching files</b><span>Try another name or clear your search.</span></div>}
    <p className="sample-note"><LockKeyhole size={13} /> These are illustrative sample files; they are not read from an account.</p>
  </section>;
}

function AccountsPage({ accounts, notice, onAdd, onMountChange, onRemove, androidNative, onBrowseAndroid }: { accounts: TerraAccount[]; notice: string; onAdd: () => void; onMountChange: (accountId: string, mounted: boolean) => void; onRemove: (account: TerraAccount) => void; androidNative: boolean; onBrowseAndroid: () => void }) {
  const mountedCount = accounts.filter((account) => account.mounted).length;
  return <section className="content-wrap accounts-content"><div className="accounts-title-row"><div><div className="eyebrow">SEPARATE SESSIONS, SEPARATE DRIVES <span className="eyebrow-line" /></div><h1>Accounts & drives</h1><p className="intro-copy">{androidNative ? 'Separate browser sessions appear as independent storage locations in Android Files.' : 'One TeraBox email, one browser session, and one separate virtual drive.'}</p></div><div className="topbar-actions">{androidNative && <button className="button-dark" onClick={onBrowseAndroid}><FolderOpen size={15} /> Browse files</button>}<button className="button-primary" onClick={onAdd}><Plus size={17} /> Connect another session</button></div></div>
    <div className="account-summary"><div className="account-stat"><span className="account-stat-icon"><Cloud size={17} /></span><div><b>{accounts.length}</b><span>Connected sessions</span></div></div><div className="account-stat"><span className="account-stat-icon blue"><HardDrive size={17} /></span><div><b>{mountedCount}</b><span>{androidNative ? 'Android Files roots' : 'Mounted drives'}</span></div></div><div className="account-stat account-stat-note"><ShieldCheck size={16} /><span>{androidNative ? 'Sessions are encrypted with Android Keystore; each account gets its own Files root.' : 'Each email has a separate encrypted session and mount path.'}</span></div></div>
    {notice && <div className="account-notice"><ShieldCheck size={15} /> {notice}</div>}
    {accounts.length === 0 ? <div className="accounts-empty panel"><span className="accounts-empty-icon"><CloudOff size={20} /></span><h2>No sessions connected</h2><p>{androidNative ? 'Add one browser session per TeraBox email. Each verified account appears as its own storage location in Android Files.' : 'Add one browser session per TeraBox email. Each verified account gets its own drive letter or mount folder in File Manager.'}</p><button className="button-dark" onClick={onAdd}><Plus size={15} /> Add first session</button><small>{androidNative ? 'NDUS sessions are verified before Android Keystore stores them.' : window.terraDesktop ? 'NDUS sessions are verified before being saved.' : 'Install the desktop build to add sessions and mount drives.'}</small></div> : <div className="account-list">{accounts.map((account, index) => <div className="account-card panel" key={account.id}><div className="account-avatar">{index + 1}</div><div className="account-copy"><b>{account.email}</b><span>{account.mountPath} · {account.quota ? `${formatBytes(account.quota.usedBytes)} of ${formatBytes(account.quota.totalBytes)} used` : 'Quota unavailable'}</span></div><span className={`account-status ${account.mounted ? 'mounted' : ''}`}>{account.mounted ? (androidNative ? 'In Android Files' : 'Mounted') : 'Not mounted'}</span><button className="account-action" onClick={() => onMountChange(account.id, account.mounted)}>{account.mounted ? (androidNative ? 'Hide' : 'Unmount') : (androidNative ? 'Show in Files' : 'Mount drive')}</button><button className="account-remove" onClick={() => onRemove(account)} aria-label={`Remove ${account.email}`}>Remove</button></div>)}</div>}
  </section>;
}

function TransfersPage({ openConnect }: { openConnect: () => void }) {
  return <section className="content-wrap transfers-content"><div className="eyebrow">FILE ACTIVITY <span className="eyebrow-line" /></div><h1>Transfers</h1><p className="intro-copy">A clear view of what is moving, waiting, or complete.</p><div className="transfer-summary"><div className="transfer-stat"><span className="transfer-stat-icon"><ArrowUpFromLine size={16} /></span><div><b>0</b><span>Uploading</span></div></div><div className="transfer-stat"><span className="transfer-stat-icon blue"><ArrowDownToLine size={16} /></span><div><b>0</b><span>Downloading</span></div></div><div className="transfer-stat"><span className="transfer-stat-icon gray"><Check size={16} /></span><div><b>0</b><span>Completed today</span></div></div></div><div className="transfer-empty panel"><span className="transfer-empty-icon"><ArrowUpFromLine size={20} /></span><h2>Your transfer queue is clear</h2><p>File-manager transfers run through the mounted drive. A detailed transfer queue is not surfaced in this screen yet.</p><button className="button-primary" onClick={openConnect}><Plus size={16} /> Add a drive session</button><span className="sample-note">Account-level mounts are managed in Accounts & drives.</span></div></section>;
}

function SettingsPage({ autoClear, setAutoClear, launchAtLogin, setLaunchAtLogin, notifications, setNotifications, onSave, saved, appInfo }: { autoClear: boolean; setAutoClear: (value: boolean) => void; launchAtLogin: boolean; setLaunchAtLogin: (value: boolean) => void; notifications: boolean; setNotifications: (value: boolean) => void; onSave: () => void; saved: boolean; appInfo: { version: string; platform: string } | null }) {
  return <section className="content-wrap settings-content"><div className="eyebrow">MAKE IT YOURS <span className="eyebrow-line" /></div><h1>Preferences</h1><p className="intro-copy">A few thoughtful choices for your desktop.</p>
    <div className="settings-layout"><div className="settings-main">
      <div className="settings-card panel"><div className="settings-card-heading"><span className="settings-icon"><HardDrive size={17} /></span><div><h2>Storage & cache</h2><p>Choose how temporary files are handled.</p></div></div><div className="settings-option"><div><b>Clear cache after uploads</b><p>Remove temporary upload data when a transfer completes.</p></div><Toggle checked={autoClear} onChange={setAutoClear} /></div><div className="cache-location"><div className="cache-location-icon"><Folder size={16} /></div><div><small>CACHE LOCATION</small><b>Default application folder</b></div><button disabled title="Available when desktop storage is connected">Change</button></div><div className="cache-meter"><div><span>Current cache in preview</span><b>32 GB <em>sample</em></b></div><div className="cache-track"><span /></div></div></div>
      <div className="settings-card panel"><div className="settings-card-heading"><span className="settings-icon blue"><Bell size={17} /></span><div><h2>Desktop behavior</h2><p>Decide how TerraDrive fits into your day.</p></div></div><div className="settings-option"><div><b>Launch when I sign in</b><p>Open TerraDrive automatically when your computer starts.</p></div><Toggle checked={launchAtLogin} onChange={setLaunchAtLogin} /></div><div className="settings-option no-border"><div><b>Transfer notifications</b><p>Get a desktop notice when file activity completes.</p></div><Toggle checked={notifications} onChange={setNotifications} /></div></div>
      <div className="settings-save-row"><span>{saved ? <><Check size={14} /> Preferences saved on this device</> : 'Changes are kept on this device.'}</span><button className="button-primary" onClick={onSave}>{saved ? 'Saved' : 'Save preferences'}</button></div>
    </div><aside className="settings-aside"><div className="about-card panel"><div className="about-mark"><span className="brand-mark"><span /><span /><span /></span></div><h3>TerraDrive</h3><p>A considered way to work with your cloud files.</p><div className="about-meta"><span>Version</span><b>{appInfo?.version ?? '0.2.1'}</b></div><div className="about-meta"><span>Environment</span><b>{appInfo?.platform ?? 'Web preview'}</b></div><div className="about-preview"><span className="status-dot" /> Preview build</div></div><div className="privacy-card"><LockKeyhole size={16} /><div><b>Privacy first</b><p>{isAndroidNative ? 'Sessions are encrypted with per-account Android Keystore keys; requests go directly from the bundled helper to TeraBox.' : window.terraDesktop ? 'Session values stay encrypted on this device; requests go directly from the native helper to TeraBox.' : 'This browser preview sends no account data. Preferences are stored locally in this browser.'}</p></div></div></aside></div>
  </section>;
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return <button className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} onClick={() => onChange(!checked)}><span /></button>;
}

function ConnectDialog({ onClose, onAdded, androidNative }: { onClose: () => void; onAdded: (account: TerraAccount, warning: string | null) => void; androidNative: boolean }) {
  const [email, setEmail] = useState('');
  const [sessionCookie, setSessionCookie] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const desktopAvailable = Boolean(window.terraDesktop) || androidNative;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.terraDesktop && !androidNative) {
      setError('Session connection is available in the installed app, not this browser preview.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = androidNative
        ? await androidDrive.addAccount({ email, sessionCookie })
        : await window.terraDesktop!.accounts.add({ email, sessionCookie });
      setSessionCookie('');
      onAdded(result.account, result.warning);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not verify this session.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><section className="connect-dialog" role="dialog" aria-modal="true" aria-labelledby="connect-title"><button className="dialog-close" onClick={onClose} aria-label="Close" disabled={busy}><X size={18} /></button><div className="dialog-mark"><Cloud size={23} /></div><div className="eyebrow">ADD A DRIVE SESSION <span className="eyebrow-line" /></div><h2 id="connect-title">Connect a TeraBox account</h2><p>{androidNative ? 'Each account appears as a separate storage location in Android Files.' : 'Each email gets its own isolated session and a separate drive mount.'} Your session ID is a password-equivalent secret.</p>
    {desktopAvailable ? <form className="session-form" onSubmit={submit}><label>Email used for this TeraBox account<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" required maxLength={254} placeholder="you@example.com" /></label><label>Browser session ID (NDUS)<input type="password" value={sessionCookie} onChange={(event) => setSessionCookie(event.target.value)} autoComplete="new-password" required maxLength={16000} spellCheck={false} placeholder="Paste NDUS value or ndus=…" /></label><small className="session-help">In your browser's site-cookie storage, copy the <b>ndus</b> cookie value for TeraBox. It is verified and stored encrypted {androidNative ? 'with Android Keystore' : 'with your OS credential store'}; it is never saved in browser storage or logs.</small>{error && <div className="session-error" role="alert">{error}</div>}<div className="dialog-actions"><button type="button" className="button-dark" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="button-primary" disabled={busy || !email.trim() || !sessionCookie.trim()}>{busy ? 'Verifying session…' : androidNative ? 'Verify and add to Android Files' : 'Verify and mount drive'}</button></div></form> : <><div className="dialog-checklist"><div><span><Check size={13} /></span> One email and one session per drive</div><div><span><Check size={13} /></span> Session values are never sent to this preview</div><div><span><Check size={13} /></span> {isAndroidPreview ? 'Android system file integration is available in the installed app' : 'Use the installed desktop build to connect securely'}</div></div>{isAndroidPreview && !androidNative && <p className="android-preview-note">This browser build cannot connect accounts. Install the Android app or desktop app to securely add a session.</p>}{error && <div className="session-error" role="alert">{error}</div>}<div className="dialog-actions"><button className="button-dark" onClick={onClose}>Understood</button></div></>}
  </section></div>;
}

export default App;
