import { useCallback } from 'react';
import { useUIStore } from '../store/uiStore';

/** Opens the sidebar on the inspector. */
export function useShowInspector(openSidebar?: () => void) {
  const setActiveSidebarPanel = useUIStore((s) => s.setActiveSidebarPanel);
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen);
  return useCallback(() => {
    if (openSidebar) openSidebar(); else setSidebarOpen(true);
    setActiveSidebarPanel('inspector');
  }, [setActiveSidebarPanel, setSidebarOpen, openSidebar]);
}
