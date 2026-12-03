import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveView,
  GrabOptions,
  HistoryItem,
  Job,
  MediaFileItem,
  MediaGrabberSettings,
  MediaPreviewItem,
  StorageMap,
  ThemeColors,
  ToastMessage,
  UserAccount,
} from './types';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { QueueView } from './components/QueueView';
import { HistoryView } from './components/HistoryView';
import { UtilitiesView } from './components/UtilitiesView';
import { SettingsView } from './components/SettingsView';
import { AuthScreen } from './components/AuthScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useNotifications } from './hooks/useNotifications';
import {
  AccountModal,
  ConfirmDialog,
  JobLogModal,
  MediaPlayerModal,
  MetadataEditorModal,
  QrModal,
  QuickStartModal,
  ScheduleModal,
  ShortcutsModal,
  THEME_PRESETS,
  ThemeModal,
  ToastContainer,
} from './components/Modals';
import { ChangelogModal } from './components/ChangelogModal';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('queue');
  const [user, setUser] = useState<UserAccount | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [storage, setStorage] = useState<StorageMap>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [appVersion, setAppVersion] = useState('v2.2');

  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark');
  const [themeColors, setThemeColors] = useState<ThemeColors>(THEME_PRESETS.default.colors);

  // Modals
  const [logJob, setLogJob] = useState<Job | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<MediaPreviewItem | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<'profile' | 'security' | 'tokens' | 'register'>('profile');
  const [quickStartOpen, setQuickStartOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickStartSettings, setQuickStartSettings] = useState<MediaGrabberSettings | null>(null);
  const [settingsRefreshKey, setSettingsRefreshKey] = useState(0);
  const [themeOpen, setThemeOpen] = useState(false);
  const [scheduleModal, setScheduleModal] = useState<{ open: boolean; prefillUrl?: string }>({
    open: false,
  });
  const [editingMedia, setEditingMedia] = useState<{
    item: MediaFileItem;
    onSaved: () => void;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ open: false, title: '', message: '', onConfirm: () => {} });

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const notifications = useNotifications({ onNotify: notify });
  const prevJobStatusesRef = useRef<Map<string, Job['status']> | null>(null);
  const lastNotifiedVersionRef = useRef<string | null>(null);

  const askConfirm = useCallback(
    (title: string, message: string, onAccept: () => void) => {
      setConfirmState({
        open: true,
        title,
        message,
        onConfirm: () => {
          setConfirmState((s) => ({ ...s, open: false }));
          onAccept();
        },
      });
    },
    []
  );

  const applyThemeColors = useCallback((colors: ThemeColors, isLight?: boolean) => {
    const root = document.documentElement;
    root.style.setProperty('--mg-bg', colors.bg);
    root.style.setProperty('--mg-sidebar', colors.sidebar);
    root.style.setProperty('--mg-card', colors.card);
    root.style.setProperty('--mg-border', colors.border);
    root.style.setProperty('--mg-text', colors.text);
    root.style.setProperty('--mg-accent', colors.accent);

    if (typeof isLight === 'boolean') {
      setThemeMode(isLight ? 'light' : 'dark');
      if (isLight) root.classList.remove('dark');
      else root.classList.add('dark');
    }
    setThemeColors(colors);
  }, []);

  const applyUserTheme = useCallback(
    (u: UserAccount) => {
      if (u.theme_colors) {
        applyThemeColors(u.theme_colors, u.theme === 'light');
      } else {
        const preset = u.theme === 'light' ? THEME_PRESETS.light : THEME_PRESETS.default;
        applyThemeColors(preset.colors, u.theme === 'light');
      }
    },
    [applyThemeColors]
  );

  const fetchMe = useCallback(async () => {
    try {
      const res = await fetch('/api/me');
      if (res.ok) {
        const u = (await res.json()) as UserAccount;
        setUser(u);
        applyUserTheme(u);
      } else if (res.status === 401) {
        setUser(null);
      }
    } catch {
      // ignore
    } finally {
      setAuthChecked(true);
    }
  }, [applyUserTheme]);

  const fetchQueue = useCallback(async () => {
    try {
      const res = await fetch('/api/queue', { cache: 'no-store' });
      if (res.status === 401) {
        setUser(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as Job[];
        const nextStatuses = new Map<string, Job['status']>();
        const prevStatuses = prevJobStatusesRef.current;

        for (const job of data) {
          nextStatuses.set(job.job_id, job.status);
          if (prevStatuses) {
            const oldStatus = prevStatuses.get(job.job_id);
            if (
              (oldStatus === 'queued' || oldStatus === 'running') &&
              (job.status === 'done' || job.status === 'failed')
            ) {
              const label = job.title || job.url;
              if (job.status === 'done') {
                notify('success', `Download complete: ${label}`);
              } else {
                notify('error', `Download failed: ${label}`);
              }
              notifications.notifyJobTransition(job);
            }
          }
        }
        prevJobStatusesRef.current = nextStatuses;

        setJobs(data);
        setLogJob((curr) => (curr ? data.find((j) => j.job_id === curr.job_id) || curr : null));
      }
    } catch {
      // ignore
    }
  }, [notifications, notify]);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/history');
      if (res.status === 401) {
        setUser(null);
        return;
      }
      if (res.ok) {
        setHistory(await res.json());
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchStorage = useCallback(async () => {
    try {
      const res = await fetch('/api/storage');
      if (res.ok) {
        setStorage(await res.json());
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void fetchMe();
    fetch('/api/version/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.current) {
          const shortVer = String(data.current).split(/\s+/)[0] || 'v2.2';
          setAppVersion(shortVer);
        }
        if (
          data?.update_available &&
          data?.latest &&
          lastNotifiedVersionRef.current !== data.latest
        ) {
          lastNotifiedVersionRef.current = data.latest;
          notify(
            'info',
            `MediaGrabber ${data.latest} is available (currently on ${data.current}).`
          );
          notifications.notifyVersionUpdate(String(data.latest));
        }
      })
      .catch(() => {});
  }, [fetchMe, notifications, notify]);

  const quickStartCheckedRef = useRef(false);
  useEffect(() => {
    if (!authChecked || quickStartCheckedRef.current) return;
    if (!user) {
      fetch('/api/quickstart/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((st) => {
          if (st && st.has_admin === false && st.quick_start_completed !== true) {
            quickStartCheckedRef.current = true;
            setQuickStartOpen(true);
          }
        })
        .catch(() => {});
      return;
    }
    quickStartCheckedRef.current = true;
    fetch('/api/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((s: MediaGrabberSettings | null) => {
        if (s) setQuickStartSettings(s);
        let dismissedLocally = false;
        try {
          dismissedLocally = localStorage.getItem('mg_quickstart_dismissed') === '1';
        } catch {
          // ignore
        }
        if (s && s.quick_start_completed !== true && !dismissedLocally) {
          setQuickStartOpen(true);
        }
      })
      .catch(() => {});
  }, [authChecked, user]);

  useEffect(() => {
    if (!user) return;
    void fetchQueue();
    void fetchHistory();
    void fetchStorage();

    const interval = setInterval(() => {
      void fetchQueue();
    }, 1500);
    return () => clearInterval(interval);
  }, [user, fetchQueue, fetchHistory, fetchStorage]);

  useEffect(() => {
    if (!user) return;
    if (activeView === 'history') void fetchHistory();
    if (activeView === 'queue') void fetchStorage();
  }, [user, activeView, fetchHistory, fetchStorage]);

  useEffect(() => {
    if (!user) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const hasOpenModal = Boolean(
        confirmState.open ||
          shortcutsOpen ||
          changelogOpen ||
          quickStartOpen ||
          editingMedia ||
          themeOpen ||
          accountOpen ||
          scheduleModal.open ||
          previewMedia ||
          qrUrl ||
          logJob
      );

      if (e.key === 'Escape') {
        if (confirmState.open) {
          setConfirmState((s) => ({ ...s, open: false }));
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (changelogOpen) {
          setChangelogOpen(false);
          return;
        }
        if (quickStartOpen) {
          setQuickStartOpen(false);
          return;
        }
        if (editingMedia) {
          setEditingMedia(null);
          return;
        }
        if (themeOpen) {
          setThemeOpen(false);
          return;
        }
        if (accountOpen) {
          setAccountOpen(false);
          return;
        }
        if (scheduleModal.open) {
          setScheduleModal({ open: false });
          return;
        }
        if (previewMedia) {
          setPreviewMedia(null);
          return;
        }
        if (qrUrl) {
          setQrUrl(null);
          return;
        }
        if (logJob) {
          setLogJob(null);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      if (e.key === '?' && !isTyping && (!hasOpenModal || shortcutsOpen) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (isTyping || hasOpenModal || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('mg-focus-search'));
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'n') {
        e.preventDefault();
        setActiveView('queue');
        setTimeout(() => window.dispatchEvent(new CustomEvent('mg-focus-url')), 40);
        return;
      }
      if (lower === 'r') {
        e.preventDefault();
        void fetchQueue();
        void fetchHistory();
        void fetchStorage();
        notify('info', 'Refreshed queue, history, and storage.');
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        setActiveView('queue');
      } else if (e.key === '2') {
        e.preventDefault();
        setActiveView('history');
      } else if (e.key === '3') {
        e.preventDefault();
        setActiveView('utilities');
      } else if (e.key === '4' && user.role === 'admin') {
        e.preventDefault();
        setActiveView('settings');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    user,
    confirmState.open,
    shortcutsOpen,
    changelogOpen,
    quickStartOpen,
    editingMedia,
    themeOpen,
    accountOpen,
    scheduleModal.open,
    previewMedia,
    qrUrl,
    logJob,
    fetchQueue,
    fetchHistory,
    fetchStorage,
    notify,
  ]);

  const persistTheme = async (colors: ThemeColors, isLight?: boolean) => {
    if (!user) return;
    await fetch('/api/theme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        colors,
        theme: isLight ? 'light' : 'dark',
      }),
    });
  };

  const handleToggleTheme = async () => {
    const nextMode = themeMode === 'dark' ? 'light' : 'dark';
    const preset = nextMode === 'light' ? THEME_PRESETS.light : THEME_PRESETS.default;
    applyThemeColors(preset.colors, nextMode === 'light');
    await persistTheme(preset.colors, nextMode === 'light');
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAccountOpen(false);
    setScheduleModal({ open: false });
    setLogJob(null);
    setQrUrl(null);
    setEditingMedia(null);
    setUser(null);
    setActiveView('queue');
    notify('info', 'Logged out of MediaGrabber.');
  };

  const handleAuthSuccess = (authenticatedUser: UserAccount) => {
    setUser(authenticatedUser);
    applyUserTheme(authenticatedUser);
    setActiveView('queue');
  };

  const handleGrab = async (
    urls: string[],
    mode: 'video' | 'audio',
    options?: GrabOptions
  ): Promise<string[]> => {
    const res = await fetch('/api/grab', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls, mode, ...(options ? { options } : {}) }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      notify('error', err.error || 'Failed to queue URLs.');
      return [];
    }
    const data = await res.json().catch(() => ({}));
    const jobIds: string[] = Array.isArray(data.job_ids)
      ? data.job_ids
      : data.job_id
      ? [data.job_id]
      : [];
    notify('success', `Queued ${urls.length} media ${urls.length === 1 ? 'job' : 'jobs'}.`);
    await fetchQueue();
    setTimeout(() => {
      void fetchHistory();
      void fetchStorage();
    }, 1200);
    return jobIds;
  };

  const handleCancel = (id: string) => {
    askConfirm('Cancel Job', 'Stop this active download job?', async () => {
      await fetch(`/api/cancel/${id}`, { method: 'POST' });
      notify('info', 'Job cancelled.');
      void fetchQueue();
    });
  };

  const handleRemove = async (id: string) => {
    await fetch(`/api/remove/${id}`, { method: 'DELETE' });
    void fetchQueue();
  };

  const handleRetry = (id: string) => {
    askConfirm(
      'Retry Download',
      'Remove the existing archive entry and re-queue this URL?',
      async () => {
        const res = await fetch(`/api/retry/${id}`, { method: 'POST' });
        if (res.ok) {
          notify('success', 'Job re-queued.');
          void fetchQueue();
        }
      }
    );
  };

  const handleClearArchive = (id: string) => {
    askConfirm(
      'Clear Archive Entry',
      'Remove this URL from archive.txt and delete the completed job card?',
      async () => {
        await fetch(`/api/clear-archive/${id}`, { method: 'POST' });
        notify('info', 'Archive entry cleared.');
        void fetchQueue();
      }
    );
  };

  const handleClearCompleted = () => {
    askConfirm(
      'Clear Completed Jobs',
      'Remove all finished, failed, and cancelled jobs from the queue list?',
      async () => {
        await fetch('/api/clear-completed', { method: 'POST' });
        notify('info', 'Completed jobs cleared.');
        void fetchQueue();
      }
    );
  };

  const handleClearHistory = () => {
    askConfirm(
      'Clear Download History',
      'Delete all recorded download history items?',
      async () => {
        await fetch('/api/history/clear', { method: 'POST' });
        setHistory([]);
        notify('info', 'History cleared.');
      }
    );
  };

  if (!authChecked) {
    return (
      <div
        className="min-h-screen flex items-center justify-center text-sm"
        style={{ backgroundColor: 'var(--mg-bg)', color: 'var(--mg-muted)' }}
      >
        Loading MediaGrabber…
      </div>
    );
  }

  return (
    <>
      {!user ? (
        <AuthScreen
          themeMode={themeMode}
          onToggleTheme={handleToggleTheme}
          onOpenTheme={() => setThemeOpen(true)}
          onOpenSetupGuide={() => setQuickStartOpen(true)}
          onAuthenticated={handleAuthSuccess}
          onNotify={notify}
        />
      ) : (
        <div
          className="min-h-screen flex flex-col lg:flex-row"
          style={{ backgroundColor: 'var(--mg-bg)', color: 'var(--mg-text)' }}
        >
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        user={user}
        storage={storage}
        version={appVersion}
        onOpenAccount={() => {
          setAccountInitialTab('profile');
          setAccountOpen(true);
        }}
        onOpenTheme={() => setThemeOpen(true)}
        onLogout={handleLogout}
        onGrab={handleGrab}
        onNotify={notify}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeView={activeView}
          themeMode={themeMode}
          version={appVersion}
          searchQuery={searchQuery}
          notificationsEnabled={notifications.isEnabled}
          notificationsBusy={notifications.busy}
          onSearchChange={setSearchQuery}
          onToggleNotifications={() => void notifications.toggleNotifications()}
          onToggleTheme={handleToggleTheme}
          onOpenTheme={() => setThemeOpen(true)}
          onOpenQuickStart={() => setQuickStartOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenChangelog={() => setChangelogOpen(true)}
          onShareQr={() => setQrUrl(window.location.href)}
          onLogout={handleLogout}
          onPwaInstalled={() => notify('success', 'MediaGrabber installed as an app.')}
        />

        <main className="flex-1 p-5 sm:p-6 overflow-y-auto">
          {activeView === 'queue' && (
            <QueueView
              jobs={jobs}
              searchQuery={searchQuery}
              onClearSearch={() => setSearchQuery('')}
              onGrab={handleGrab}
              onCancel={handleCancel}
              onRemove={handleRemove}
              onRetry={handleRetry}
              onClearArchive={handleClearArchive}
              onClearCompleted={handleClearCompleted}
              onViewLog={(job) => setLogJob(job)}
              onShareQr={(url) => setQrUrl(url)}
              onPreviewMedia={(media) => setPreviewMedia(media)}
              onOpenSchedule={(prefillUrl) => setScheduleModal({ open: true, prefillUrl })}
              onNotify={notify}
            />
          )}

          {activeView === 'history' && (
            <HistoryView
              items={history}
              searchQuery={searchQuery}
              onClearHistory={handleClearHistory}
              onRegrab={async (url, mode) => {
                await handleGrab([url], mode || 'video');
                setActiveView('queue');
              }}
              onShareQr={(url) => setQrUrl(url)}
              onPreviewMedia={(media) => setPreviewMedia(media)}
              onNotify={notify}
            />
          )}

          {activeView === 'utilities' && (
            <UtilitiesView
              currentUser={user}
              onEditMetadata={(item, onSaved) => setEditingMedia({ item, onSaved })}
              onPreviewMedia={(media) => setPreviewMedia(media)}
              onUserSwitched={() => {
                void fetchMe();
                setActiveView('queue');
              }}
              onQueueBatch={async (urls, mode) => {
                const ids = await handleGrab(urls, mode);
                if (ids.length > 0) {
                  setActiveView('queue');
                }
                return ids;
              }}
              onStorageRefresh={() => void fetchStorage()}
              onNotify={notify}
              onConfirm={askConfirm}
            />
          )}

          {activeView === 'settings' && user?.role === 'admin' && (
            <SettingsView
              onNotify={notify}
              onStorageRefresh={() => void fetchStorage()}
              refreshKey={settingsRefreshKey}
              notifications={{
                isEnabled: notifications.isEnabled,
                pushSubscribed: notifications.pushSubscribed,
                permission: notifications.permission,
                busy: notifications.busy,
                onToggle: async () => {
                  await notifications.toggleNotifications();
                },
                onTest: notifications.sendTestNotification,
              }}
            />
          )}
        </main>
      </div>

      <JobLogModal job={logJob} onClose={() => setLogJob(null)} />
      <QrModal url={qrUrl} onClose={() => setQrUrl(null)} />
      <MediaPlayerModal media={previewMedia} onClose={() => setPreviewMedia(null)} />
          <ChangelogModal
            open={changelogOpen}
            currentVersion={appVersion}
            onClose={() => setChangelogOpen(false)}
            onOpenQuickStart={() => setQuickStartOpen(true)}
          />
          <ShortcutsModal
            open={shortcutsOpen}
            isAdmin={user.role === 'admin'}
            onClose={() => setShortcutsOpen(false)}
          />
          <ScheduleModal
            open={scheduleModal.open}
            prefillUrl={scheduleModal.prefillUrl}
            onClose={() => setScheduleModal({ open: false })}
            onNotify={notify}
          />
          <AccountModal
            open={accountOpen}
            user={user}
            initialTab={accountInitialTab}
            onClose={() => setAccountOpen(false)}
            onUpdated={(updated) => setUser(updated)}
            onLogout={handleLogout}
            onNotify={notify}
          />
          <MetadataEditorModal
            item={editingMedia?.item || null}
            onClose={() => setEditingMedia(null)}
            onSaved={() => editingMedia?.onSaved()}
            onNotify={notify}
          />
          <ConfirmDialog
            open={confirmState.open}
            title={confirmState.title}
            message={confirmState.message}
            onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
            onConfirm={confirmState.onConfirm}
          />
          <OfflineIndicator />
        </div>
      )}

      <QuickStartModal
        open={quickStartOpen}
        user={user}
        settings={quickStartSettings}
        notificationsEnabled={notifications.isEnabled}
        onEnableNotifications={notifications.enableNotifications}
        onNavigate={(v) => setActiveView(v)}
        onOpenAccountSecurity={() => {
          setAccountInitialTab('security');
          setAccountOpen(true);
        }}
        onUserUpdated={(updated) => {
          setUser(updated);
          applyUserTheme(updated);
        }}
        onSettingsSaved={(s) => {
          setQuickStartSettings(s);
          setSettingsRefreshKey((k) => k + 1);
          void fetchStorage();
        }}
        onNotify={notify}
        onFinish={(dontShowAgain) => {
          setQuickStartOpen(false);
          if (dontShowAgain) {
            try {
              localStorage.setItem('mg_quickstart_dismissed', '1');
            } catch {
              // ignore
            }
            setQuickStartSettings((prev) =>
              prev ? { ...prev, quick_start_completed: true } : prev
            );
            fetch('/api/quickstart/complete', { method: 'POST' }).catch(() => {});
          }
        }}
      />
      <ThemeModal
        open={themeOpen}
        colors={themeColors}
        themeMode={themeMode}
        onPreview={(colors, isLight) => applyThemeColors(colors, isLight)}
        onApply={async (colors, isLight) => {
          applyThemeColors(colors, isLight);
          if (user) {
            await persistTheme(colors, isLight);
            notify('success', 'Theme saved.');
          } else {
            notify('success', 'Theme updated.');
          }
        }}
        onClose={() => setThemeOpen(false)}
      />
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
}
