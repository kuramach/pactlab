'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Messages } from '../../../lib/i18n';

export type AppErrorCopy = Messages['appShell']['error'];

const ErrorCopyContext = createContext<AppErrorCopy | null>(null);

/** The error boundary below the app layout cannot take props, so the layout hands it its words here. */
export function AppErrorCopyProvider({ copy, children }: { copy: AppErrorCopy; children: ReactNode }) {
  return <ErrorCopyContext.Provider value={copy}>{children}</ErrorCopyContext.Provider>;
}

export function useAppErrorCopy(): AppErrorCopy {
  const copy = useContext(ErrorCopyContext);
  if (!copy) throw new Error('AppErrorCopyProvider is missing above the error boundary');
  return copy;
}
