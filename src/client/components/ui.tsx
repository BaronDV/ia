import { useEffect, useRef, type ReactNode } from 'react';
import type { Category } from '../../shared/types';
import { goBack, navigate } from '../router';

const PATHS = {
  fitness: 'M3 12h4l3-7 4 14 3-7h4',
  money: 'M12 3v18M16.5 7.5C15.8 6 14.2 5.500 12 5.500c-2.500 0-4.500 1.100-4.500 3.200 0 4.600 9.500 2 9.500 6.600 0 2.100-2 3.200-5 3.200-2.500 0-4.200-.8-5-2.500',
  learning: 'M12 6.500C10 5 7 4.500 3.500 4.800v13.400c3.500-.3 6.500.2 8.500 1.800 2-1.600 5-2.100 8.500-1.800V4.800C17 4.500 14 5 12 6.500zm0 0V20',
  other: 'M12 3l2.600 5.700 6.200.7-4.600 4.200 1.300 6.100L12 16.600l-5.500 3.100 1.300-6.100L3.200 9.400l6.200-.7z',
  check: 'M4.500 12.500l5 5 10-11',
  plus: 'M12 5v14M5 12h14',
  back: 'M15 5l-7 7 7 7',
  today: 'M5 6h14M5 12h9M5 18h5',
  review: 'M5 5h14v14H5zM5 10h14M9 3v4M15 3v4',
  friend: 'M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2.500 20c.4-3.600 3-5.500 6.500-5.500s6.100 1.900 6.500 5.500M16 4.600a3.500 3.500 0 010 6.300M18 14.900c2 .8 3.200 2.500 3.500 5.100',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM9 19.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  share: 'M12 15V3.500M8 7l4-4 4 4M6 11H5v10h14V11h-1',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 24 }: { name: IconName; size?: number }) => (
  <svg
    className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
  >
    <path d={PATHS[name]} />
  </svg>
);

export const CategoryMark = ({ category }: { category: Category }) => (
  <span className={`mark ${category}`}>
    <Icon name={category} size={20} />
  </span>
);

export function Link({ to, className, children, current }: { to: string; className?: string; children: ReactNode; current?: boolean }) {
  return (
    <a
      href={to}
      className={className}
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

/** A page title. Takes focus on arrival, so screen readers announce the move. */
export function Header({ title, back, action }: { title: string; back?: boolean; action?: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <header className="header">
      {back && (
        <button type="button" className="icon-button" aria-label="Back" onClick={goBack}>
          <Icon name="back" />
        </button>
      )}
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      {action}
    </header>
  );
}

/** A sheet that slides up from the bottom. Built on the browser's own dialog. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="sheet-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="sheet-body">
        <h2 id="sheet-title">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export const FormError = ({ message }: { message: string | null }) => (
  <p className="form-error" role="alert">{message}</p>
);
