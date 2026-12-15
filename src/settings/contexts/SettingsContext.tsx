import * as React from 'react';

export interface SectionSaver {
  hasPendingChanges: boolean;
  save: () => Promise<void>;
  discardChanges?: () => void;
}

interface SettingsContextValue {
  registerSection: (id: string, saver: SectionSaver) => void;
  unregisterSection: (id: string) => void;
  getSectionState: (id: string) => SectionSaver | null;
  /** Reactive pending-changes flag for a mounted section (re-renders consumers) */
  isSectionPending: (id: string) => boolean;
}

const SettingsContext = React.createContext<SettingsContextValue | undefined>(undefined);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const sectionsRef = React.useRef<Map<string, SectionSaver>>(new Map());
  // Savers live in a ref (no re-render on every registration); only the
  // pending flag is state so the sidebar indicator updates.
  const [pendingSections, setPendingSections] = React.useState<Record<string, boolean>>({});

  const setPending = React.useCallback((id: string, pending: boolean) => {
    setPendingSections(prev => (!!prev[id] === pending ? prev : { ...prev, [id]: pending }));
  }, []);

  const registerSection = React.useCallback((id: string, saver: SectionSaver) => {
    sectionsRef.current.set(id, saver);
    setPending(id, saver.hasPendingChanges);
  }, [setPending]);

  const unregisterSection = React.useCallback((id: string) => {
    sectionsRef.current.delete(id);
    // Sections re-register right after unregistering on every render; only
    // clear the flag if the section is really gone, to avoid a render loop.
    queueMicrotask(() => {
      if (!sectionsRef.current.has(id)) {
        setPending(id, false);
      }
    });
  }, [setPending]);

  const getSectionState = React.useCallback((id: string) => {
    return sectionsRef.current.get(id) || null;
  }, []);

  const isSectionPending = React.useCallback(
    (id: string) => !!pendingSections[id] && sectionsRef.current.has(id),
    [pendingSections]
  );

  const value = React.useMemo(
    () => ({ registerSection, unregisterSection, getSectionState, isSectionPending }),
    [registerSection, unregisterSection, getSectionState, isSectionPending]
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettingsContext() {
  const context = React.useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettingsContext must be used within SettingsProvider');
  }
  return context;
}
