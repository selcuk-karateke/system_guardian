import { CloudSun, MapPin, Wifi } from 'lucide-react';
import { PORTABLE_HUD } from '../data/hudIdentity';
import type { DashboardState } from '../data/types';
import { currentPlace, placeLabel, useWeather, weatherShort } from '../data/weather';
import { liftChat } from '../ui/chatDock';
import { txt } from '../ui/format';
import { useState } from 'react';
import { Popover, PopoverLift, SheetSlot } from '../ui/Popover';
import { useSettings, useT } from '../ui/settings';
import { BarChat } from './BarChat';
import { BarTools } from './BarTools';
import { NetworkView, PlacePicker, WeatherView } from './EnvViews';
import { SearchBox } from './SearchBox';
import { SystemMini } from './SystemMonitor';

/**
 * Left: place, weather, network and search, each opens above the input (the panels make room);
 * middle: the input to KIBO; right: music, microphone, warnings, and CPU, RAM and disk.
 */
export function BottomBar({ state, hideChat = false }: { state: DashboardState; hideChat?: boolean }) {
  const weather = useWeather();
  // The slot above the input where every window of this bar opens (see Popover).
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const t = useT();
  // Re-render when the place changes (it lives in the settings).
  useSettings();
  const network = txt(state.env.network);
  const item = (icon: typeof MapPin, label: string, value: string) => {
    const Icon = icon;
    return (
      <>
        <Icon size={16} strokeWidth={1.7} />
        <span>
          <em>{label}</em>
          <strong>{value}</strong>
        </span>
      </>
    );
  };
  return (
    <footer className="bottombar panel">
      <PopoverLift.Provider value={liftChat}>
        <SheetSlot.Provider value={slot}>
          <div className="bar-extras">
            <div className="env">
              <Popover up align="left" buttonClass="env-chip" className="env-item" label={t('Ort ändern', 'Change place')} title={t('Ort für das Wetter ändern', 'Change the place for the weather')} trigger={item(MapPin, t('Ort', 'Location'), placeLabel(currentPlace()))}>
                {(close) => <PlacePicker close={close} />}
              </Popover>
              {(!PORTABLE_HUD || weather) && <Popover up align="left" buttonClass="env-chip" className="env-item" label={t('Wetter', 'Weather')} title={t('Wetter der nächsten Stunden und Tage', 'Weather for the next hours and days')} trigger={item(CloudSun, t('Wetter', 'Weather'), weatherShort(weather) ?? txt(state.env.weather))}>
                {() => <WeatherView />}
              </Popover>}
              <Popover up align="left" buttonClass="env-chip" className="env-item" label={t('Netzwerk', 'Network')} title={t('Verbindung und Geräte', 'Connection and devices')} trigger={item(Wifi, t('Netzwerk', 'Network'), network)}>
                {() => <NetworkView network={network} connection={state.connection} nodes={state.nodes} />}
              </Popover>
              <SearchBox state={state} />
            </div>
            <div className="bar-right">
              <BarTools state={state} />
              <SystemMini system={state.system} alert={!!state.alert} />
            </div>
          </div>
          <BarChat name={state.operator.name} alert={!!state.alert} slotRef={setSlot} hideChat={hideChat} />
        </SheetSlot.Provider>
      </PopoverLift.Provider>
    </footer>
  );
}
