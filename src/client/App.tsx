import { useEffect, useState } from 'react';
import type { AppState } from '../shared/types';
import { Icon, Link, type IconName } from './components/ui';
import { useToday } from './device';
import { renew } from './notifications';
import { navigate, usePath } from './router';
import { ResolutionDetail } from './screens/ResolutionDetail';
import { ResolutionForm } from './screens/ResolutionForm';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { WeeklyReview } from './screens/WeeklyReview';
import { FinishSignup, Welcome } from './screens/Welcome';
import { hideToast, sync, useStore } from './store';

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Today', icon: 'today' },
  { to: '/review', label: 'Review', icon: 'review' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
];

export function App() {
  const { phase, data, toast } = useStore();
  const path = usePath();
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  useEffect(() => {
    if (phase === 'ready') void renew();
  }, [phase]);

  if (recoveryCode) {
    return (
      <FinishSignup
        code={recoveryCode}
        onDone={() => {
          setRecoveryCode(null);
          navigate('/', { replace: true });
        }}
      />
    );
  }
  if (phase === 'loading') return <main className="welcome" aria-busy="true" />;
  if (phase === 'unreachable') {
    return (
      <main className="welcome">
        <h1>Can't connect</h1>
        <p className="lead">Check your internet connection and try again.</p>
        <button type="button" className="primary" onClick={() => void sync()}>Try again</button>
      </main>
    );
  }
  const invite = /^\/join\/([\w-]{4,40})$/.exec(path)?.[1];
  if (phase === 'signed-out' || !data) return <Welcome invite={invite} onCreated={setRecoveryCode} />;

  return (
    <>
      <main className="screen" key={path}>
        <Screen path={path} data={data} />
      </main>
      <nav className="tabs" aria-label="Main">
        {TABS.map((tab) => (
          <Link key={tab.to} to={tab.to} current={path === tab.to}>
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </Link>
        ))}
      </nav>
      <div className="toast-area" role="status">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            {toast.undo && (
              <button type="button" onClick={() => { toast.undo!(); hideToast(); }}>Undo</button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function Screen({ path, data }: { path: string; data: AppState }) {
  const today = useToday();
  if (path === '/settings') return <Settings data={data} />;
  if (path === '/review') return <WeeklyReview data={data} today={today} />;
  if (path === '/new') return <ResolutionForm today={today} />;
  const [, section, id, action] = path.split('/');
  const resolution = section === 'r' ? data.resolutions.find((r) => r.id === id) : undefined;
  if (resolution && action === 'edit') return <ResolutionForm today={today} resolution={resolution} />;
  if (resolution) return <ResolutionDetail today={today} resolution={resolution} data={data} />;
  return <Today today={today} data={data} />;
}
