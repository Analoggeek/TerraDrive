import { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDownToLine, ArrowRight, ArrowUpFromLine, Bell, Check,
  ChevronDown, ChevronRight, CircleHelp, Cloud, CloudOff,
  Command, File, FileAudio2, FileImage, FileSpreadsheet, FileText,
  Folder, FolderOpen, HardDrive, Home, LayoutGrid, ListFilter, LockKeyhole,
  MoreHorizontal, Plus, Search, Settings2, ShieldCheck, SlidersHorizontal,
  Sparkles, UploadCloud, X,
} from 'lucide-react';

type Page = 'overview' | 'files' | 'transfers' | 'drives' | 'settings';
type FileKind = 'folder' | 'image' | 'document' | 'sheet' | 'audio' | 'archive';
type CloudFile = { name: string; kind: FileKind; size: string; modified: string; location: string };

const sampleFiles: CloudFile[] = [
  { name: 'Design resources', kind: 'folder', size: '—', modified: 'Today, 10:24 AM', location: 'My files' },
  { name: 'Product roadmap 2026.pdf', kind: 'document', size: '4.8 MB', modified: 'Today, 9:12 AM', location: 'My files' },
  { name: 'Summer collection', kind: 'folder', size: '—', modified: 'Yesterday', location: 'My files' },
  { name: 'Brand guide final.fig', kind: 'image', size: '18.2 MB', modified: 'Nov 28, 2026', location: 'Design resources' },
  { name: 'Quarterly plan.xlsx', kind: 'sheet', size: '2.1 MB', modified: 'Nov 27, 2026', location: 'My files' },
  { name: 'Field recordings.wav', kind: 'audio', size: '42.6 MB', modified: 'Nov 25, 2026', location: 'My files' },
  { name: 'Archive 2025.zip', kind: 'archive', size: '328 MB', modified: 'Nov 21, 2026', location: 'My files' },
];

const navItems: { id: Page; label: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'files', label: 'My files', icon: FolderOpen },
  { id: 'transfers', label: 'Transfers', icon: Activity },
  { id: 'drives', label: 'Accounts & drives', icon: Cloud },
  { id: 'settings', label: 'Preferences', icon: Settings2 },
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
  const [appInfo, setAppInfo] = useState<{ version: string; platform: string } | null>(null);
  const accounts: Array<{ id: string; email: string; mountPath: string }> = [];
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
    window.terraDesktop?.getAppInfo().then(setAppInfo).catch(() => undefined);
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

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setPage('overview')} aria-label="TerraDrive home">
          <span className="brand-mark"><span /><span /><span /></span>
          <span className="brand-name">terra<span>drive</span></span>
        </button>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => setPage(id)}>
              <Icon size={18} strokeWidth={1.8} /> <span>{label}</span>
              {id === 'transfers' && <span className="nav-count">0</span>}{id === 'drives' && <span className="nav-count">{accounts.length}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-storage">
          <div className="storage-heading"><span>Storage</span><span className="preview-label">PREVIEW</span></div>
          <div className="storage-track"><span /></div>
          <div className="storage-caption"><b>128 GB</b><span>of 1 TB used</span></div>
          <button className="storage-link" onClick={() => setPage('settings')}>Manage storage <ArrowRight size={13} /></button>
        </div>

        <div className="sidebar-bottom">
          <div className="connection-card">
            <span className="connection-icon"><CloudOff size={16} /></span>
            <div><b>{accounts.length} drives mounted</b><small>Connect a session per account</small></div>
            <span className="status-dot" />
          </div>
          <button className="help-link" onClick={() => setDialog(true)}><CircleHelp size={16} /> Help & connection info</button>
          <div className="profile-row">
            <span className="profile-avatar">TD</span>
            <span className="profile-copy"><b>Local preview</b><small>On this device</small></span>
            <MoreHorizontal size={18} className="muted-icon" />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><b>{navItems.find((item) => item.id === page)?.label}</b></div>
          <div className="topbar-actions">
            <label className="search-box"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search files" aria-label="Search files" /><kbd><Command size={11} /> K</kbd></label>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={17} /><i /></button>
            <button className="top-connect" onClick={() => setDialog(true)}><Cloud size={16} /> Connect account</button>
          </div>
        </header>

        <div className="page-scroll">
          <div className="preview-banner"><span className="banner-icon"><Sparkles size={16} /></span><span><b>Preview workspace</b> — sample data only. Session sign-in and file-manager mounting are not enabled yet.</span><button onClick={() => setDialog(true)}>How it works <ArrowRight size={14} /></button></div>
          {page === 'overview' && <Overview goToFiles={goToFiles} goToSettings={() => setPage('settings')} openConnect={() => setDialog(true)} />}
          {page === 'files' && <FilesPage files={filteredFiles} query={query} folder={folder} setFolder={setFolder} />}
          {page === 'transfers' && <TransfersPage openConnect={() => setDialog(true)} />}
          {page === 'drives' && <AccountsPage accounts={accounts} onAdd={() => setDialog(true)} />}
          {page === 'settings' && <SettingsPage autoClear={autoClear} setAutoClear={setAutoClear} launchAtLogin={launchAtLogin} setLaunchAtLogin={setLaunchAtLogin} notifications={notifications} setNotifications={setNotifications} onSave={savePreferences} saved={saved} appInfo={appInfo} />}
          <footer className="page-footer"><span>TerraDrive <span className="footer-dot">·</span> private by design</span><span>Version {appInfo?.version ?? '0.1.0'} <span className="footer-dot">·</span> {appInfo?.platform ?? 'web preview'}</span></footer>
        </div>
      </main>

      {dialog && <ConnectDialog onClose={() => setDialog(false)} />}
    </div>
  );
}

function Overview({ goToFiles, goToSettings, openConnect }: { goToFiles: () => void; goToSettings: () => void; openConnect: () => void }) {
  return (
    <section className="content-wrap">
      <div className="welcome-row"><div><div className="eyebrow">TERABOX VIRTUAL DRIVE <span className="eyebrow-line" /></div><h1>Your 1 TB drive, <span>right in File Manager.</span></h1><p className="intro-copy">Connect your browser session, mount the cloud drive, and work with files from your computer.</p></div><button className="button-primary" onClick={openConnect}><Cloud size={17} /> Connect cloud</button></div>

      <div className="overview-grid">
        <div className="overview-main">
          <div className="storage-hero panel">
            <div className="storage-hero-copy"><div className="section-kicker"><HardDrive size={15} /> TERABOX STORAGE <span className="preview-label">PREVIEW</span></div><h2>Your cloud drive, mounted like a disk</h2><p>In the connected build, files saved to the mounted path will go to your TeraBox account.</p><div className="storage-total"><strong>128 <small>GB</small></strong><span>used of 1 TB</span></div><div className="hero-track"><span /></div><div className="storage-breakdown"><span><i className="legend green" />Files <b>96 GB</b></span><span><i className="legend blue" />Cache <b>32 GB</b></span><span><i className="legend gray" />Available <b>872 GB</b></span></div></div>
            <div className="ring-wrap"><div className="storage-ring"><div><strong>13%</strong><span>used</span></div></div><div className="ring-caption"><span className="ring-check"><Check size={12} /></span>Storage looks good</div></div>
          </div>

          <div className="section-heading"><div><h2>Recent files</h2><p>Your latest files and folders</p></div><button className="text-action" onClick={goToFiles}>Browse all <ArrowRight size={15} /></button></div>
          <FileTable files={sampleFiles.slice(0, 4)} />

          <div className="feature-row">
            <div className="feature-card"><span className="feature-icon mint"><ShieldCheck size={18} /></span><div><b>Thoughtful by default</b><p>Your settings stay on this device in preview mode.</p></div></div>
            <div className="feature-card"><span className="feature-icon sand"><ArrowDownToLine size={18} /></span><div><b>Transfers, made clear</b><p>Keep an eye on file activity from one simple queue.</p></div></div>
          </div>
        </div>

        <aside className="overview-side">
          <div className="connection-panel panel"><div className="side-panel-head"><span className="side-icon"><CloudOff size={18} /></span><span className="small-status">DRIVE NOT MOUNTED</span></div><h3>Mount your TeraBox drive</h3><p>Use the session from your own browser to make cloud storage appear in your computer’s file manager.</p><button className="button-dark" onClick={openConnect}>Browser session setup <ArrowRight size={15} /></button><div className="mount-target"><HardDrive size={14} /><span><b>Virtual drive target</b><small>T: on Windows · /Volumes/TeraDrive on macOS · /mnt/terradrive on Linux</small></span></div><div className="privacy-note"><LockKeyhole size={14} /><span>A session cookie grants account access. Never share it.</span></div></div>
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

function FilesPage({ files, query, folder, setFolder }: { files: CloudFile[]; query: string; folder: string; setFolder: (value: string) => void }) {
  return <section className="content-wrap files-content"><div className="files-title-row"><div><div className="eyebrow">YOUR LIBRARY <span className="eyebrow-line" /></div><h1>My files</h1><p className="intro-copy">A tidy home for everything you keep.</p></div><button className="button-primary disabled-button" disabled title="Cloud connection is not configured"><UploadCloud size={17} /> Upload files</button></div>
    <div className="folder-tabs"><button className={folder === 'My files' ? 'selected' : ''} onClick={() => setFolder('My files')}><Home size={14} /> My files</button><ChevronRight size={14} /><button className={folder === 'Design resources' ? 'selected' : ''} onClick={() => setFolder(folder === 'Design resources' ? 'My files' : 'Design resources')}>Design resources</button><span className="folder-spacer" /><button className="filter-button"><SlidersHorizontal size={15} /> Filter <ChevronDown size={13} /></button><button className="filter-icon" aria-label="Filter files"><ListFilter size={16} /></button></div>
    <div className="files-toolbar"><span>{query ? `${files.length} search result${files.length === 1 ? '' : 's'}` : `${files.length} items`} <span className="preview-label">SAMPLE DATA</span></span><div className="view-switch"><button className="selected" aria-label="List view"><ListFilter size={15} /></button><button aria-label="Grid view"><LayoutGrid size={15} /></button></div></div>
    <FileTable files={files} />
    {files.length === 0 && <div className="empty-search panel"><Search size={20} /><b>No matching files</b><span>Try another name or clear your search.</span></div>}
    <p className="sample-note"><LockKeyhole size={13} /> These are illustrative sample files; they are not read from an account.</p>
  </section>;
}

function AccountsPage({ accounts, onAdd }: { accounts: Array<{ id: string; email: string; mountPath: string }>; onAdd: () => void }) {
  return <section className="content-wrap accounts-content"><div className="accounts-title-row"><div><div className="eyebrow">SEPARATE SESSIONS, SEPARATE DRIVES <span className="eyebrow-line" /></div><h1>Accounts & drives</h1><p className="intro-copy">One TeraBox email, one browser session, and one separate 1 TB drive mount.</p></div><button className="button-primary" onClick={onAdd}><Plus size={17} /> Connect another session</button></div>
    <div className="account-summary"><div className="account-stat"><span className="account-stat-icon"><Cloud size={17} /></span><div><b>{accounts.length}</b><span>Connected sessions</span></div></div><div className="account-stat"><span className="account-stat-icon blue"><HardDrive size={17} /></span><div><b>{accounts.length}</b><span>Separate drive paths</span></div></div><div className="account-stat account-stat-note"><ShieldCheck size={16} /><span>Keep every email's session isolated and assign each account its own 1 TB drive mount.</span></div></div>
    {accounts.length === 0 ? <div className="accounts-empty panel"><span className="accounts-empty-icon"><CloudOff size={20} /></span><h2>No sessions connected</h2><p>Add one browser session per TeraBox email. Each verified account can then have its own drive letter or mount folder.</p><button className="button-dark" onClick={onAdd}><Plus size={15} /> Add first session</button><small>Preview mode: account sign-in and mounting are not active yet.</small></div> : <div className="account-list">{accounts.map((account, index) => <div className="account-card panel" key={account.id}><div className="account-avatar">{index + 1}</div><div className="account-copy"><b>{account.email}</b><span>{account.mountPath}</span></div><span className="account-status">Not mounted</span><button className="more-button" aria-label={`Options for ${account.email}`}><MoreHorizontal size={17} /></button></div>)}</div>}
  </section>;
}

function TransfersPage({ openConnect }: { openConnect: () => void }) {
  return <section className="content-wrap transfers-content"><div className="eyebrow">FILE ACTIVITY <span className="eyebrow-line" /></div><h1>Transfers</h1><p className="intro-copy">A clear view of what is moving, waiting, or complete.</p><div className="transfer-summary"><div className="transfer-stat"><span className="transfer-stat-icon"><ArrowUpFromLine size={16} /></span><div><b>0</b><span>Uploading</span></div></div><div className="transfer-stat"><span className="transfer-stat-icon blue"><ArrowDownToLine size={16} /></span><div><b>0</b><span>Downloading</span></div></div><div className="transfer-stat"><span className="transfer-stat-icon gray"><Check size={16} /></span><div><b>0</b><span>Completed today</span></div></div></div><div className="transfer-empty panel"><span className="transfer-empty-icon"><ArrowUpFromLine size={20} /></span><h2>Your transfer queue is clear</h2><p>When you start moving files, progress and status will appear here.</p><button className="button-primary" onClick={openConnect}><Cloud size={16} /> Connect cloud to get started</button><span className="sample-note">Transfers are unavailable in local preview mode.</span></div></section>;
}

function SettingsPage({ autoClear, setAutoClear, launchAtLogin, setLaunchAtLogin, notifications, setNotifications, onSave, saved, appInfo }: { autoClear: boolean; setAutoClear: (value: boolean) => void; launchAtLogin: boolean; setLaunchAtLogin: (value: boolean) => void; notifications: boolean; setNotifications: (value: boolean) => void; onSave: () => void; saved: boolean; appInfo: { version: string; platform: string } | null }) {
  return <section className="content-wrap settings-content"><div className="eyebrow">MAKE IT YOURS <span className="eyebrow-line" /></div><h1>Preferences</h1><p className="intro-copy">A few thoughtful choices for your desktop.</p>
    <div className="settings-layout"><div className="settings-main">
      <div className="settings-card panel"><div className="settings-card-heading"><span className="settings-icon"><HardDrive size={17} /></span><div><h2>Storage & cache</h2><p>Choose how temporary files are handled.</p></div></div><div className="settings-option"><div><b>Clear cache after uploads</b><p>Remove temporary upload data when a transfer completes.</p></div><Toggle checked={autoClear} onChange={setAutoClear} /></div><div className="cache-location"><div className="cache-location-icon"><Folder size={16} /></div><div><small>CACHE LOCATION</small><b>Default application folder</b></div><button disabled title="Available when desktop storage is connected">Change</button></div><div className="cache-meter"><div><span>Current cache in preview</span><b>32 GB <em>sample</em></b></div><div className="cache-track"><span /></div></div></div>
      <div className="settings-card panel"><div className="settings-card-heading"><span className="settings-icon blue"><Bell size={17} /></span><div><h2>Desktop behavior</h2><p>Decide how TerraDrive fits into your day.</p></div></div><div className="settings-option"><div><b>Launch when I sign in</b><p>Open TerraDrive automatically when your computer starts.</p></div><Toggle checked={launchAtLogin} onChange={setLaunchAtLogin} /></div><div className="settings-option no-border"><div><b>Transfer notifications</b><p>Get a desktop notice when file activity completes.</p></div><Toggle checked={notifications} onChange={setNotifications} /></div></div>
      <div className="settings-save-row"><span>{saved ? <><Check size={14} /> Preferences saved on this device</> : 'Changes are kept on this device.'}</span><button className="button-primary" onClick={onSave}>{saved ? 'Saved' : 'Save preferences'}</button></div>
    </div><aside className="settings-aside"><div className="about-card panel"><div className="about-mark"><span className="brand-mark"><span /><span /><span /></span></div><h3>TerraDrive</h3><p>A considered way to work with your cloud files.</p><div className="about-meta"><span>Version</span><b>{appInfo?.version ?? '0.1.0'}</b></div><div className="about-meta"><span>Environment</span><b>{appInfo?.platform ?? 'Web preview'}</b></div><div className="about-preview"><span className="status-dot" /> Preview build</div></div><div className="privacy-card"><LockKeyhole size={16} /><div><b>Privacy first</b><p>This preview does not send data anywhere. Preferences are stored locally in this browser.</p></div></div></aside></div>
  </section>;
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return <button className={`toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} onClick={() => onChange(!checked)}><span /></button>;
}

function ConnectDialog({ onClose }: { onClose: () => void }) {
  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="connect-dialog" role="dialog" aria-modal="true" aria-labelledby="connect-title"><button className="dialog-close" onClick={onClose} aria-label="Close"><X size={18} /></button><div className="dialog-mark"><Cloud size={23} /></div><div className="eyebrow">ACCOUNT SETUP <span className="eyebrow-line" /></div><h2 id="connect-title">Session-based drive access is not wired yet</h2><p>The intended flow is to add one browser session for each TeraBox email, validate each account separately, then mount each account as its own virtual drive in File Manager. This preview has no verified provider or mount helper yet—do not paste any session cookie here.</p><div className="dialog-checklist"><div><span><Check size={13} /></span> A browser session cookie is a password-equivalent secret</div><div><span><Check size={13} /></span> This preview has no credential field and sends no requests</div><div><span><Check size={13} /></span> File-manager mounting will need OS-specific drivers</div></div><div className="dialog-actions"><button className="button-dark" onClick={onClose}>Understood</button></div></section></div>;
}

export default App;
