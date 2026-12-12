import React, { useEffect, useRef, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { Icon, IconName } from '../common/Icon';
import { InspectorPanel } from './InspectorPanel';
import { ResearchPanel } from './ResearchPanel';
import { ChatPanel } from './ChatPanel';
import { ReactionPanel } from './ReactionPanel';
import { BatchResultPanel } from './BatchResultPanel';
import { StereoisomerPanel } from './StereoisomerPanel';
import { LipinskiPanel } from './LipinskiPanel';
import { PropertyPredictionPanel } from './PropertyPredictionPanel';
import { MechanismPanel } from './MechanismPanel';
import { DatabaseSearchPanel } from './DatabaseSearchPanel';
import { Viewer3DPanel } from './Viewer3DPanel';
import { NmrSpectrumPanel } from './NmrSpectrumPanel';
import type { BatchResultSummary } from '../../store/uiStore';

export function Sidebar({ onRetryBatch, narrowOpen, onCloseNarrow }: { onRetryBatch?: (result: BatchResultSummary) => Promise<void> | void; narrowOpen?: boolean; onCloseNarrow?: () => void }) {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const sidebarWidth = useUIStore((s) => s.sidebarWidth);
  const activeSidebarPanel = useUIStore((s) => s.activeSidebarPanel);
  const setActiveSidebarPanel = useUIStore((s) => s.setActiveSidebarPanel);
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen);
  const setSidebarWidth = useUIStore((s) => s.setSidebarWidth);
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const batchResults = useUIStore((s) => s.batchResults);
  const [panelQuery, setPanelQuery] = useState('');
  const resizing = useRef(false);

  useEffect(() => {
    const move = (event: MouseEvent) => {
      if (!resizing.current) return;
      const sidebar = document.querySelector<HTMLElement>('[data-testid="sidebar"]');
      if (sidebar) setSidebarWidth(sidebar.getBoundingClientRect().right - event.clientX);
    };
    const up = () => { resizing.current = false; };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [setSidebarWidth]);

  if (!(narrowOpen ?? sidebarOpen)) return null;

  interface SidebarTab {
    id: string;
    shortLabel: string;
    accessibleLabel: string;
    icon: IconName;
    badge?: number;
  }

  const tabs: SidebarTab[] = [
    { id: 'inspector', shortLabel: language === 'ja' ? '属性' : language === 'zh' ? '属性' : 'Properties', accessibleLabel: language === 'ja' ? '選択項目の属性' : language === 'zh' ? '所选对象属性' : 'Selection properties', icon: 'search' },
    { id: 'query', shortLabel: language === 'ja' ? 'クエリ' : language === 'zh' ? '查询' : 'Query', accessibleLabel: language === 'ja' ? 'クエリ編集' : language === 'zh' ? '查询编辑' : 'Query editor', icon: 'search' },
    { id: 'stereo', shortLabel: language === 'ja' ? '選択の立体' : language === 'zh' ? '所选立体' : 'Selected stereo', accessibleLabel: language === 'ja' ? '選択項目の立体化学' : language === 'zh' ? '所选对象立体化学' : 'Selection stereochemistry', icon: 'stereoisomers' },
    { id: 'reactions', shortLabel: language === 'ja' ? '反応' : language === 'zh' ? '反应' : 'Reactions', accessibleLabel: language === 'ja' ? '反応' : language === 'zh' ? '反应' : 'Reactions', icon: 'reactions' },
    { id: 'batch-results', shortLabel: language === 'ja' ? '一括' : 'Batch', accessibleLabel: language === 'ja' ? '一括処理結果' : 'Batch results', icon: 'batch', badge: batchResults.length > 0 ? batchResults.length : undefined },
    { id: 'stereoisomers', shortLabel: language === 'ja' ? '立体異性体' : language === 'zh' ? '立体异构体' : 'Stereoisomers', accessibleLabel: language === 'ja' ? '立体化学' : 'Stereochemistry', icon: 'stereoisomers' },
    { id: 'lipinski', shortLabel: 'Lipinski', accessibleLabel: language === 'ja' ? 'Lipinskiルール' : 'Lipinski rules', icon: 'lipinski' },
    { id: 'properties', shortLabel: language === 'ja' ? '物性' : 'Props', accessibleLabel: language === 'ja' ? '物性予測' : 'Property prediction', icon: 'properties' },
    { id: 'mechanism', shortLabel: language === 'ja' ? '機構' : 'Mech', accessibleLabel: language === 'ja' ? '反応機構' : 'Reaction mechanism', icon: 'mechanism' },
    { id: '3d', shortLabel: '3D', accessibleLabel: language === 'ja' ? '3Dビューア' : '3D viewer', icon: 'database' },
    { id: 'nmr', shortLabel: 'NMR', accessibleLabel: language === 'ja' ? 'NMRスペクトル' : 'NMR spectrum', icon: 'research' },
    { id: 'database', shortLabel: language === 'ja' ? 'DB検索' : 'DB', accessibleLabel: language === 'ja' ? 'データベース検索' : 'Database search', icon: 'database' },
    { id: 'research', shortLabel: language === 'ja' ? '識別子' : 'Research', accessibleLabel: language === 'ja' ? '研究用識別子' : 'Research identifiers', icon: 'research' },
    { id: 'chat', shortLabel: language === 'ja' ? '相談' : 'Chat', accessibleLabel: language === 'ja' ? 'アシスタントチャット' : 'Assistant chat', icon: 'chat' },
  ];
  const normalizedQuery = panelQuery.trim().toLocaleLowerCase();
  const matchesTab = (tab: SidebarTab) => !normalizedQuery
    || `${tab.shortLabel} ${tab.accessibleLabel}`.toLocaleLowerCase().includes(normalizedQuery);
  const tabGroups = [
    { label: language === 'ja' ? '編集' : language === 'zh' ? '编辑' : 'Edit', ids: ['inspector', 'query', 'stereo', 'reactions'] },
    { label: language === 'ja' ? '解析' : language === 'zh' ? '分析' : 'Analyze', ids: ['batch-results', 'stereoisomers', 'lipinski', 'properties', 'mechanism', '3d', 'nmr'] },
    { label: language === 'ja' ? '連携' : language === 'zh' ? '连接' : 'Connect', ids: ['database', 'research', 'chat'] },
  ];
  const visibleGroups = tabGroups
    .map((group) => ({ ...group, ids: group.ids.filter((id) => matchesTab(tabs.find((tab) => tab.id === id)!)) }))
    .filter((group) => group.ids.length > 0);

  const bgColor = theme === 'dark' ? '#21252c' : '#f3f5f8';
  const borderColor = theme === 'dark' ? '#3a3a3a' : '#e0e0e0';
  const tabActiveBg = theme === 'dark' ? '#2f3a47' : '#e4e9f1';
  const textColor = theme === 'dark' ? '#d8deea' : '#1d2430';
  const tabIds = visibleGroups.flatMap((group) => group.ids);
  const moveTab = (currentId: string, offset: number) => {
    const currentIndex = tabIds.indexOf(currentId);
    const nextIndex = (currentIndex + offset + tabIds.length) % tabIds.length;
    const nextId = tabIds[nextIndex];
    setActiveSidebarPanel(nextId as Parameters<typeof setActiveSidebarPanel>[0]);
    document.getElementById(`sidebar-tab-${nextId}`)?.focus();
  };
  const focusTabAt = (index: number) => {
    const nextId = tabIds[Math.max(0, Math.min(index, tabIds.length - 1))];
    setActiveSidebarPanel(nextId as Parameters<typeof setActiveSidebarPanel>[0]);
    document.getElementById(`sidebar-tab-${nextId}`)?.focus();
  };

  return (
    <div
      className="sidebar-root"
      data-testid="sidebar"
      style={{
        position: 'relative',
        width: `${sidebarWidth}px`,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: bgColor,
        borderLeft: `1px solid ${borderColor}`,
        overflow: 'hidden',
      }}
    >
      <div className="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label={language === 'ja' ? 'サイドバー幅を変更' : 'Resize sidebar'} onMouseDown={() => { resizing.current = true; }} />
      {/* Tab Bar */}
      <div style={{ background: bgColor, borderBottom: `1px solid ${borderColor}` }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 10px 7px', color: textColor, fontSize: '11px' }}>
          <Icon name="search" size={16} color={textColor} />
          <span className="sr-only">{language === 'ja' ? 'パネルを検索' : language === 'zh' ? '搜索面板' : 'Search panels'}</span>
          <input
            type="search"
            data-testid="sidebar-panel-search"
            value={panelQuery}
            onChange={(event) => {
              const nextQuery = event.target.value;
              setPanelQuery(nextQuery);
              const nextNormalized = nextQuery.trim().toLocaleLowerCase();
              if (nextNormalized) {
                const firstMatch = tabs.find((tab) => `${tab.shortLabel} ${tab.accessibleLabel}`.toLocaleLowerCase().includes(nextNormalized));
                if (firstMatch) setActiveSidebarPanel(firstMatch.id as Parameters<typeof setActiveSidebarPanel>[0]);
              }
            }}
            placeholder={language === 'ja' ? '機能を検索… (Cmd/Ctrl+K)' : language === 'zh' ? '搜索功能… (Cmd/Ctrl+K)' : 'Find a panel… (Cmd/Ctrl+K)'}
            aria-label={language === 'ja' ? 'サイドバーパネルを検索' : language === 'zh' ? '搜索侧栏面板' : 'Search sidebar panels'}
            style={{ flex: 1, minWidth: 0, height: '28px', padding: '4px 8px', border: `1px solid ${borderColor}`, borderRadius: '5px', background: theme === 'dark' ? '#181b20' : '#fff', color: textColor }}
          />
        </label>
      </div>
      <div
        className="sidebar-tablist"
        role="tablist"
        aria-label={language === 'ja' ? 'サイドバーパネル' : language === 'zh' ? '侧栏面板' : 'Sidebar panels'}
        aria-orientation="horizontal"
        style={{
          display: 'flex',
          flexDirection: 'column',
          borderBottom: `1px solid ${borderColor}`,
          padding: '4px',
          gap: '2px',
        }}
      >
        {visibleGroups.map((group) => (
          <div
            key={group.label}
            role="group"
            aria-label={group.label}
            style={{ minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'stretch' }}
          >
            <span aria-hidden="true" style={{ width: '100%', padding: '3px 4px 1px', color: textColor, opacity: 0.55, fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{group.label}</span>
            {group.ids.map((id) => {
              const tab = tabs.find((candidate) => candidate.id === id)!;
              return (
                <button
                  key={tab.id}
                  className="sidebar-tab"
                  data-testid={`sidebar-tab-${tab.id}`}
                  id={`sidebar-tab-${tab.id}`}
                  role="tab"
                  aria-selected={activeSidebarPanel === tab.id}
                  aria-controls={`sidebar-panel-${tab.id}`}
                  aria-label={tab.accessibleLabel}
                  tabIndex={activeSidebarPanel === tab.id ? 0 : -1}
                  onClick={() => setActiveSidebarPanel(tab.id as Parameters<typeof setActiveSidebarPanel>[0])}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                      event.preventDefault();
                      moveTab(tab.id, 1);
                    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                      event.preventDefault();
                      moveTab(tab.id, -1);
                    } else if (event.key === 'Home') {
                      event.preventDefault();
                      focusTabAt(0);
                    } else if (event.key === 'End') {
                      event.preventDefault();
                      focusTabAt(tabIds.length - 1);
                    }
                  }}
                  style={{ flex: '1 1 0', minWidth: '72px', padding: '7px 4px', fontSize: '11px', border: 'none', backgroundColor: activeSidebarPanel === tab.id ? tabActiveBg : 'transparent', color: textColor, cursor: 'pointer', borderRadius: '3px', transition: 'background-color 0.2s', position: 'relative' }}
                  title={tab.accessibleLabel}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                    <Icon name={tab.icon} size={20} color={textColor} />
                    <span aria-hidden="true">{tab.shortLabel}</span>
                  </div>
                  {tab.badge && <span aria-label={language === 'ja' ? `${tab.badge}件の結果` : `${tab.badge} results`} style={{ position: 'absolute', top: 2, right: 2, backgroundColor: '#4d8dff', color: 'white', fontSize: '9px', borderRadius: '50%', minWidth: '16px', height: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{tab.badge}</span>}
                </button>
              );
            })}
          </div>
        ))}
        {visibleGroups.length === 0 && (
          <div role="status" style={{ padding: '8px 6px', color: textColor, opacity: 0.7, fontSize: '11px' }}>
            {language === 'ja' ? '一致する機能がありません' : language === 'zh' ? '没有匹配的功能' : 'No matching panels'}
          </div>
        )}
        <button
          onClick={() => onCloseNarrow ? onCloseNarrow() : setSidebarOpen(false)}
          aria-label={language === 'ja' ? 'サイドバーを閉じる' : 'Close sidebar'}
          style={{
            padding: '4px 6px',
            border: 'none',
            backgroundColor: 'transparent',
            color: textColor,
            cursor: 'pointer',
            opacity: 0.6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title={language === 'ja' ? 'サイドバーを閉じる' : 'Close sidebar'}
        >
          <Icon name="close" size={20} color={textColor} />
        </button>
      </div>

      {/* Content Panel */}
      <div
        className="sidebar-panel"
        data-testid={`sidebar-panel-${activeSidebarPanel}`}
        id={`sidebar-panel-${activeSidebarPanel}`}
        role="tabpanel"
        aria-labelledby={`sidebar-tab-${activeSidebarPanel}`}
        style={{ flex: 1, overflow: 'auto', padding: '12px' }}
      >
        {activeSidebarPanel === 'inspector' && <InspectorPanel />}
        {activeSidebarPanel === 'query' && <InspectorPanel mode="query" />}
        {activeSidebarPanel === 'stereo' && <InspectorPanel mode="stereo" />}
        {activeSidebarPanel === 'reactions' && <ReactionPanel />}
        {activeSidebarPanel === 'batch-results' && <BatchResultPanel results={batchResults} onRetry={onRetryBatch} />}
        {activeSidebarPanel === 'stereoisomers' && <StereoisomerPanel />}
        {activeSidebarPanel === 'lipinski' && <LipinskiPanel />}
        {activeSidebarPanel === 'properties' && <PropertyPredictionPanel />}
        {activeSidebarPanel === 'mechanism' && <MechanismPanel />}
        {activeSidebarPanel === '3d' && <Viewer3DPanel />}
        {activeSidebarPanel === 'nmr' && <NmrSpectrumPanel />}
        {activeSidebarPanel === 'database' && <DatabaseSearchPanel />}
        {activeSidebarPanel === 'research' && <ResearchPanel />}
        {activeSidebarPanel === 'chat' && <ChatPanel />}
      </div>
    </div>
  );
}
