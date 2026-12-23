import { useCanvasStore } from '../store/canvasStore';
import { useUIStore, type AppLanguage } from '../store/uiStore';
import { displayShortcut } from '../lib/shortcuts';
import { mainTools } from './WorkspaceChrome';

export function AppStatusBar({ language, theme }: { language: AppLanguage; theme: 'light' | 'dark' }) {
  const activeTool = useCanvasStore((s) => s.activeTool);
  const zoom = useCanvasStore((s) => s.zoom);
  const shortcutBindings = useUIStore((s) => s.shortcutBindings);
  return (
    <div
      className="app-status-bar"
      role="group"
      aria-label={language === 'ja' ? '描画ステータスとショートカット' : 'Drawing status and shortcuts'}
      aria-live="polite"
      style={{
        height: '22px',
        padding: '4px 12px',
        borderTop: `1px solid ${theme === 'dark' ? '#3a3a3a' : '#e0e0e0'}`,
        backgroundColor: theme === 'dark' ? '#252525' : '#f5f5f5',
        fontSize: '11px',
        display: 'flex',
        alignItems: 'center',
        opacity: 0.7,
        gap: '16px',
      }}
    >
      <span>{language === 'ja' ? 'ツール' : 'Tool'}: {mainTools(language).find((item) => item.tool === activeTool)?.ariaLabel ?? (activeTool === 'eraser' ? (language === 'ja' ? '消しゴム' : 'Eraser') : activeTool.replace('_', ' '))}</span>
      <span>{language === 'ja' ? 'ズーム' : 'Zoom'}: {(zoom * 100).toFixed(0)}%</span>
      <span style={{ marginLeft: 'auto' }}>
        {displayShortcut(shortcutBindings.undo)}: {language === 'ja' ? '元に戻す' : 'Undo'} • {displayShortcut(shortcutBindings.redo)}: {language === 'ja' ? 'やり直す' : 'Redo'} • {displayShortcut(shortcutBindings.delete)}: {language === 'ja' ? '削除' : 'Delete'}
      </span>
    </div>
  );
}
