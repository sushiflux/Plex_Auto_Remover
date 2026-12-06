import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Menu } from 'lucide-react';
import type { OverlayScrollbarsComponentRef } from 'overlayscrollbars-react';
import { AboutDialog } from './components/AboutDialog';
import { Drawer } from './components/Drawer';
import { Logo } from './components/Logo';
import { ManualDialog } from './components/ManualDialog';
import { Scroll } from './components/Scroll';
import { Sidebar } from './components/Sidebar';
import { Tip } from './components/Tip';
import { LiveHelper } from './helper/LiveHelper';
import { screenIdFor } from './helper/hints';
import { AppProvider, useApp } from './hooks/AppContext';
import { AuthProvider, useAuth } from './hooks/AuthContext';
import { SettingsProvider } from './hooks/SettingsContext';
import { NoticesProvider } from './hooks/useNotices';
import { useMediaQuery } from './hooks/useMediaQuery';
import { PrefsProvider, useLang } from './hooks/usePrefs';
import { navigate, useRoute } from './lib/router';
import { Account } from './pages/Account';
import { Administration } from './pages/Administration';
import { ForcedPasswordScreen, ForcedTwoFactorScreen, LoginScreen, SetupScreen, TwoFactorScreen } from './pages/auth/AuthScreens';
import { Candidates } from './pages/Candidates';
import { Dashboard } from './pages/Dashboard';
import { Logs } from './pages/Logs';
import { StatusPage, statusFromHttp } from './pages/StatusPage';
import { Whitelist } from './pages/Whitelist';

/** Back to the overview and out of any status/dialog parameters. */
function goHome() {
  navigate({ tab: null, section: null, lib: null, status: null, about: null, manual: null });
}

function Shell() {
  const route = useRoute();
  const { t, collapsed, setCollapsed } = useLang();
  const { fatal, loading, retry } = useApp();
  const { isAdmin } = useAuth();
  const desktop = useMediaQuery('(min-width: 768px)');
  const [drawer, setDrawer] = useState(false);
  const scrollRef = useRef<OverlayScrollbarsComponentRef<'div'>>(null);

  const pageKey = route.page === 'admin' ? `admin:${route.section}` : route.page === 'account' ? `account:${route.accountSection}` : (route.page ?? 'none');

  // A deliberate change of page or tab starts at the top; saving never changes the key, so it keeps the scroll position.
  useEffect(() => {
    scrollRef.current?.osInstance()?.elements().viewport.scrollTo({ top: 0 });
    setDrawer(false);
  }, [pageKey]);

  useEffect(() => {
    if (desktop) setDrawer(false);
  }, [desktop]);

  if (fatal) {
    const code = statusFromHttp(fatal.status);
    return (
      <StatusPage
        code={code}
        errorId={fatal.errorId}
        detail={`${fatal.code}: ${fatal.message}`}
        onBack={() => {
          goHome();
          retry();
        }}
      />
    );
  }
  if (route.status) return <StatusPage code={route.status as 401 | 403 | 404 | 429 | 500 | 503} onBack={goHome} />;
  if (route.page === null) return <StatusPage code={404} onBack={goHome} />;
  // Viewers never see the administration; the server refuses it as well.
  if (route.page === 'admin' && !isAdmin) return <StatusPage code={403} onBack={goHome} />;

  const sidebar = (
    <Sidebar
      rail={desktop && collapsed}
      onToggleRail={desktop ? () => setCollapsed(!collapsed) : undefined}
      onClose={desktop ? undefined : () => setDrawer(false)}
    />
  );

  return (
    <div className="h-full flex flex-col md:flex-row">
      {desktop ? (
        sidebar
      ) : (
        <header className="topbar">
          <Tip label={t.nav.openMenu} side="bottom">
            <button type="button" className="icon-btn" onClick={() => setDrawer(true)}>
              <Menu className="w-5 h-5" />
            </button>
          </Tip>
          <span className="flex-1 font-semibold flex items-center gap-2">
            <Logo size={24} />
            Plex Auto Remover
          </span>
        </header>
      )}
      {!desktop && (
        <Drawer open={drawer} onClose={() => setDrawer(false)}>
          {sidebar}
        </Drawer>
      )}

      <main className="flex-1 min-w-0 min-h-0">
        <Scroll ref={scrollRef} className="h-full">
          {/* Full width with a small even margin on all four sides; no max-width on the page as a whole. */}
          <div className="p-4 sm:p-6">
            {loading ? (
              <p className="muted" role="status">
                {t.common.loading}
              </p>
            ) : (
              <motion.div key={route.page} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
                {route.page === 'dashboard' && <Dashboard />}
                {route.page === 'candidates' && <Candidates />}
                {route.page === 'whitelist' && <Whitelist />}
                {route.page === 'logs' && <Logs />}
                {route.page === 'admin' && route.section && <Administration section={route.section} />}
                {route.page === 'account' && <Account />}
              </motion.div>
            )}
          </div>
        </Scroll>
      </main>

      <AboutDialog open={route.about} />
      <ManualDialog open={route.manual} />
      <LiveHelper screenId={screenIdFor(route)} ready={!loading} />
    </div>
  );
}

/** Decides which screen owns the page: sign-in flow first, the app only for a fully signed-in user. */
function AuthGate() {
  const { t } = useLang();
  const { phase, status, fatal, retry } = useAuth();
  if (phase === 'fatal' && fatal) {
    return <StatusPage code={statusFromHttp(fatal.status)} errorId={fatal.errorId} detail={`${fatal.code}: ${fatal.message}`} onBack={retry} />;
  }
  if (phase === 'loading' || !status) {
    return (
      <div className="status">
        <p className="muted" role="status">
          {t.auth.loading}
        </p>
      </div>
    );
  }
  if (phase === 'setup') return <SetupScreen status={status} />;
  if (phase === 'login') return <LoginScreen />;
  if (phase === 'twofactor') return <TwoFactorScreen />;
  if (phase === 'change-password') return <ForcedPasswordScreen status={status} />;
  if (phase === 'setup-2fa') return <ForcedTwoFactorScreen />;
  return (
    <AppProvider>
      <SettingsProvider>
        <Shell />
      </SettingsProvider>
    </AppProvider>
  );
}

export function App() {
  return (
    <PrefsProvider>
      <NoticesProvider>
        <AuthProvider>
          <AuthGate />
        </AuthProvider>
      </NoticesProvider>
    </PrefsProvider>
  );
}

export default App;
