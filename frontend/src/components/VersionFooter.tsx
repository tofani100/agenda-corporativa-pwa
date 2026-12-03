import React from 'react';
import { APP_VERSION, getAppEnvironment } from '../version';

export const VersionFooter: React.FC = () => {
  const env = getAppEnvironment().toUpperCase();

  return (
    <footer className="w-full py-2 px-3 text-center select-none pointer-events-none safe-bottom">
      <span className="inline-flex items-center gap-1.5 text-[10px] font-medium tracking-wider text-slate-400/90">
        <span>Pernambucanas • Agenda Corporativa</span>
        <span aria-hidden="true">•</span>
        <span className="font-mono font-semibold text-slate-500">
          {APP_VERSION} ({env})
        </span>
      </span>
    </footer>
  );
};
