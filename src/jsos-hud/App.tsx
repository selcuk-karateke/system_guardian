import { useCallback, useEffect, useRef, useState } from 'react';
import { HoloCard, HoloLinks, holoSignals } from './components/HoloLinks';
import { ActiveAgents } from './components/ActiveAgents';
import { AiCoreOverview } from './components/AiCoreOverview';
import { BootSequence } from './components/BootSequence';
import { BottomBar } from './components/BottomBar';
import { CorePanel } from './components/CorePanel';
import { LiveFeed } from './components/LiveFeed';
import { LlmStatus } from './components/LlmStatus';
import { MemoryInsights } from './components/MemoryInsights';
import { MissionTimeline } from './components/MissionTimeline';
import { QuickCommands } from './components/QuickCommands';
import { Sidebar } from './components/Sidebar';
import { TaskDialogHost } from './components/TaskDialog';
import { NodesPanel } from './components/NodesPanel';
import { TopBar } from './components/TopBar';
import { bridgeSource } from './data/bridgeSource';
import { PORTABLE_HUD } from './data/hudIdentity';
import { mockSource } from './data/mockSource';
import type { DashboardState } from './data/types';
import { useDashboard } from './data/useDashboard';
import { useRoute, type Route } from './ui/router';
import { getSettings, useSettings } from './ui/settings';
import { Stage, useCompactViewport } from './ui/Stage';
import { ToastHost } from './ui/toast';
import { AgentFilesView } from './views/AgentFilesView';
import { AgentsView } from './views/AgentsView';
import { BridgeAgentView } from './views/BridgeAgentView';
import { BriefingView } from './views/BriefingView';
import { CoreView } from './views/CoreView';
import { CostView } from './views/CostView';
import { CronView } from './views/CronView';
import { FeedView } from './views/FeedView';
import { VisitsView } from './views/VisitsView';
import { MemoryView } from './views/MemoryView';
import { NodesView } from './views/NodesView';
import { ProvidersView } from './views/ProvidersView';
import { SessionsView } from './views/SessionsView';
import { SettingsView } from './views/SettingsView';
import { SessionView } from './views/SessionView';
import { SkillsView } from './views/SkillsView';
import { WarRoomView } from './views/WarRoomView';
import './voice/talk';
import { initVoice, prepareGreeting, useVoice } from './voice/voice';
import { ChatDock } from './components/ChatDock';
import { useChatDock, useChatLift } from './ui/chatDock';
import { setOnlyJarvis, useHoloChatLayout } from './ui/holoChatLayout';

const params = new URLSearchParams(window.location.search);
const mock = !PORTABLE_HUD && params.has('mock');
const source = mock ? mockSource : bridgeSource;
const skipBoot = params.has('noboot') || !getSettings().boot;
const VIEWS = new Set(['settings', 'core', 'agents', 'agentfiles', 'bridge', 'lanes', 'sessions', 'session', 'cron', 'memory', 'nodes', 'skills', 'cost', 'feed', 'alerts', 'providers', 'briefing', 'warroom', 'visits']);

function Detail({ route, state }: { route: Route; state: DashboardState }) {
  switch (route.view) {
    case 'core':
      return <CoreView />;
    case 'agents':
      return <AgentsView />;
    case 'agentfiles':
      return route.param ? <AgentFilesView agentId={route.param} /> : <AgentsView />;
    case 'bridge':
      return route.param ? <BridgeAgentView slot={route.param} operator={state.operator.name} /> : <AgentsView />;
    case 'lanes':
      return <SessionsView route={route} lanes />;
    case 'sessions':
      return <SessionsView route={route} />;
    case 'session':
      return route.param ? <SessionView sessionKey={route.param} operator={state.operator.name} /> : <SessionsView route={route} />;
    case 'cron':
      return <CronView jobId={route.param} />;
    case 'memory':
      return <MemoryView alert={state.alert} />;
    case 'nodes':
      return <NodesView />;
    case 'skills':
      return <SkillsView />;
    case 'cost':
      return <CostView />;
    case 'feed':
      return <FeedView selectedId={route.param} selectedAt={route.query.get('at')} />;
    case 'visits':
      return <VisitsView />;
    case 'alerts':
      return <FeedView onlyAlerts />;
    case 'providers':
      return <ProvidersView />;
    case 'briefing':
      return <BriefingView state={state} />;
    case 'warroom':
      return <WarRoomView operator={state.operator.name} />;
    case 'settings':
      return <SettingsView onToggleAlert={source.toggleAlert} />;
    default:
      return null;
  }
}

export function App() {
  const state = useDashboard(source);
  const route = useRoute();
  const settings = useSettings();
  const compact = useCompactViewport();
  const holo = settings.holo && !compact;
  // Full-page chats already provide their own input; keep the shared draft for returning.
  const pageComposer = (PORTABLE_HUD && route.view === 'warroom') || (
    !!route.param && (route.view === 'bridge' || (route.view === 'session' && !mock && route.param.startsWith('agent:')))
  );
  const chatOpen = useChatDock() && !pageComposer && route.view !== 'warroom';
  const lifted = useChatLift();
  const voice = useVoice();
  const busy = voice.mode !== 'idle' || state.activity > 0.35;
  const [booted, setBooted] = useState(skipBoot);
  const finishBoot = useCallback(() => setBooted(true), []);
  const [showBoot, setShowBoot] = useState(!skipBoot);
  const homeRef = useRef<HTMLDivElement>(null);
  const home = !VIEWS.has(route.view);
  // Chat open below, or a menu of the input folded up: the panels move to the sides and KIBO stays
  // big above (not while the chat is open on the right, which moves everything aside already).
  const aside = home && holo && ((chatOpen && settings.chatPlace === 'bottom') || (lifted && !(chatOpen && settings.chatPlace === 'side')));
  useHoloChatLayout(homeRef, aside, settings.focus);

  useEffect(() => {
    if (!booted) return;
    const t = window.setTimeout(() => setShowBoot(false), 800);
    return () => window.clearTimeout(t);
  }, [booted]);

  // KIBO starts preparing the greeting while the boot animation runs.
  useEffect(() => {
    if (!params.has('mock')) prepareGreeting();
  }, []);

  // The wake word listens again once the HUD is up (if it is switched on).
  useEffect(() => {
    if (booted && !params.has('mock')) initVoice();
  }, [booted]);

  useEffect(() => {
    if (params.has('alert') && !source.getSnapshot().alert) source.toggleAlert();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input, textarea, select, [role="dialog"]'))) return;
      if (e.key.toLowerCase() === 'a') source.toggleAlert();
      // Esc brings the panels back from "only KIBO" first, then leaves a page.
      if (e.key === 'Escape' && getSettings().focus) setOnlyJarvis(false);
      else if (e.key === 'Escape' && window.location.hash) window.location.hash = '';
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Stage compact={compact}>
      <div
        className={`hud ${booted ? 'booted' : 'booting'} ${settings.focus ? 'is-focus' : ''} ${home ? '' : 'is-detail'} ${holo ? 'is-holo' : ''} ${chatOpen ? 'chat-open' : ''} chat-${settings.chatPlace} ${aside ? 'holo-aside' : ''} ${busy ? 'is-busy' : ''}`}
        data-alert={state.alert}
        data-power-save={settings.powerSave ? '1' : '0'}
      >
        <div className="hud-bg" aria-hidden="true">
          <div className="space-background" />
          <div className="grid-overlay" />
        </div>
        <Sidebar state={state} view={route.view} />
        <main className="main">
          <TopBar state={state} />
          {home && holo ? (
            // Hologram view: panels float in an arc around KIBO, joined to the ring by traces of light.
            <div className="home holo" ref={homeRef}>
              <HoloLinks host={homeRef} signals={holoSignals(state)} />
              {/* No core overview here: agents and memory have their own panels, the gateway warns in the top bar. */}
              <div className="holo-col is-left">
                <HoloCard>
                  <ActiveAgents />
                </HoloCard>
                <HoloCard>
                  <NodesPanel nodes={state.nodes} />
                </HoloCard>
              </div>
              <CorePanel activity={state.activity} alert={state.alert} connection={state.connection} />
              <div className="holo-col is-right">
                <HoloCard>
                  <LiveFeed items={state.feed} max={4} />
                </HoloCard>
                <HoloCard>
                  <MissionTimeline items={state.timeline} automations={state.automations} />
                </HoloCard>
              </div>
              <div className="holo-row">
                <HoloCard>
                  <MemoryInsights memory={state.memory} alert={state.alert} />
                </HoloCard>
                <HoloCard>
                  <LlmStatus llms={state.llms} max={3} />
                </HoloCard>
                <HoloCard>
                  <QuickCommands />
                </HoloCard>
              </div>
            </div>
          ) : home ? (
            // KIBO in the middle, big and free; everything else around him.
            <div className="home">
              <AiCoreOverview items={state.core} />
              <CorePanel activity={state.activity} alert={state.alert} connection={state.connection} />
              <LiveFeed items={state.feed} />
              <ActiveAgents />
              <MissionTimeline items={state.timeline} automations={state.automations} />
              <div className="home-bottom">
                <NodesPanel nodes={state.nodes} />
                <MemoryInsights memory={state.memory} alert={state.alert} />
                <LlmStatus llms={state.llms} />
              </div>
              <QuickCommands />
            </div>
          ) : (
            <div className="detail-area" key={`${route.view}/${route.param ?? ''}`}>
              <Detail route={route} state={state} />
            </div>
          )}
          {!mock && settings.chatPlace === 'side' && !pageComposer && route.view !== 'warroom' && <ChatDock variant="side" operator={state.operator.name} />}
        </main>
        <BottomBar state={state} hideChat={pageComposer} />
        {settings.scanline && <div className="scanline" aria-hidden="true" />}
        <div className="vignette" aria-hidden="true" />
        <TaskDialogHost />
        <ToastHost />
        {showBoot && <BootSequence state={state} onDone={finishBoot} />}
      </div>
    </Stage>
  );
}
