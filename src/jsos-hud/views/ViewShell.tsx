import { ArrowLeft, RefreshCw, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { href } from '../ui/router';
import { locale, useT } from '../ui/settings';

export function ViewShell({
  icon: Icon,
  title,
  subtitle,
  onReload,
  reloading = false,
  updatedAt,
  back = href('home'),
  actions,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: ReactNode;
  onReload?: () => void;
  reloading?: boolean;
  updatedAt?: number;
  back?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section className="panel view">
      <span className="corner tl" />
      <span className="corner tr" />
      <span className="corner bl" />
      <span className="corner br" />
      <header className="view-head">
        <a className="view-back" href={back} aria-label={t('Zurück', 'Back')}>
          <ArrowLeft size={16} />
        </a>
        <span className="view-icon">
          <Icon size={18} strokeWidth={1.7} />
        </span>
        <div className="view-title">
          <h2>{title}</h2>
          {subtitle && <span>{subtitle}</span>}
        </div>
        <div className="view-actions">
          {actions}
          {onReload && updatedAt && <span className="view-stamp">{t('Stand', 'Updated')} {new Date(updatedAt).toLocaleTimeString(locale())}</span>}
          {onReload && (
            <button className={`icon-btn ${reloading ? 'is-spinning' : ''}`} onClick={onReload} aria-label={t('Neu laden', 'Reload')} title={t('Neu laden', 'Reload')}>
              <RefreshCw size={15} />
            </button>
          )}
        </div>
      </header>
      <div className="view-body">{children}</div>
    </section>
  );
}

export function Loading({ error, loading, empty, emptyText }: { error?: string; loading?: boolean; empty?: boolean; emptyText?: string }) {
  const t = useT();
  if (error) return <div className="view-note is-error">{error}</div>;
  if (loading) return <div className="view-note">{t('Lade Daten…', 'Loading data…')}</div>;
  if (empty) return <div className="view-note">{emptyText ?? t('Keine Einträge.', 'No entries.')}</div>;
  return null;
}

export function Chip({ tone = 'cyan', children }: { tone?: string; children: ReactNode }) {
  return <span className={`chip tone-${tone}`}>{children}</span>;
}
