import { MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from 'react';
import { CloudRain, FileText, Globe2, Keyboard, X, Zap } from 'lucide-react';
import { PlaceCapsule, ResolvedWeatherState } from '../types/naut';

interface AmbipresenceDesktopProps {
  place: PlaceCapsule;
  weather: ResolvedWeatherState;
  inputRoute: 'desktop' | 'world';
  onToggleInputRoute: () => void;
  onExitDesktop: () => void;
  onSummonLightning: () => void;
}

interface HomeCity {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

const HOME_CITIES: HomeCity[] = [
  { id: 'vienna', name: 'Vienna, Austria', lat: 48.2082, lon: 16.3738 },
  { id: 'sarajevo', name: 'Sarajevo, Bosnia', lat: 43.8563, lon: 18.4131 },
  { id: 'tokyo', name: 'Tokyo, Japan', lat: 35.6762, lon: 139.6503 },
  { id: 'nyc', name: 'New York, USA', lat: 40.7128, lon: -74.006 },
  { id: 'sydney', name: 'Sydney, Australia', lat: -33.8688, lon: 151.2093 },
];

interface CityWeather {
  tempC: number;
  windKmh: number;
  humidityPct: number;
  cloudPct: number;
  isLive: boolean;
}

function useDraggableWindow(initialX: number, initialY: number) {
  const [pos, setPos] = useState({ x: initialX, y: initialY });
  const dragRef = useRef<{ ox: number; oy: number } | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: Math.max(12, Math.min(window.innerWidth - 260, e.clientX - dragRef.current.ox)),
        y: Math.max(54, Math.min(window.innerHeight - 140, e.clientY - dragRef.current.oy)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const onHeaderMouseDown = (e: ReactMouseEvent) => {
    dragRef.current = {
      ox: e.clientX - pos.x,
      oy: e.clientY - pos.y,
    };
  };

  return { pos, onHeaderMouseDown };
}

/**
 * Fourth-wall-breaking Ambipresence Desktop overlay inspired by VISIONS/living wallpaper.txt
 * and NAUT_Technology_Exploration.pdf:
 * - Translucent OS desktop icons + draggable Field_Notes.txt & Weather_Echo.app windows
 * - Live Input Broker routing pill (Alt+Space) toggles keyboard/mouse between Desktop UI & 3D World
 *   while keeping all windows casually layered ON TOP of the living 3D weather world!
 */
export function AmbipresenceDesktop({
  place,
  weather,
  inputRoute,
  onToggleInputRoute,
  onExitDesktop,
  onSummonLightning,
}: AmbipresenceDesktopProps) {
  const [showNotes, setShowNotes] = useState(true);
  const [showEcho, setShowEcho] = useState(true);
  const [notes, setNotes] = useState(
    `NAUT Ambipresence Log\n----------------------\nWatching ${place.identity.shortName} behind my desktop.\n\nPress Alt+Space to route WASD & mouse\nstraight into the 3D world *underneath*\nthese open windows.\n\nTwo places · One moment in time.`
  );

  const [homeCityId, setHomeCityId] = useState('vienna');
  const [cityWeather, setCityWeather] = useState<CityWeather>({
    tempC: 7.4,
    windKmh: 11,
    humidityPct: 78,
    cloudPct: 68,
    isLive: false,
  });

  const notesWin = useDraggableWindow(132, 130);
  const echoWin = useDraggableWindow(
    typeof window !== 'undefined' ? Math.max(440, window.innerWidth - 380) : 560,
    180
  );

  const selectedCity = HOME_CITIES.find((c) => c.id === homeCityId) ?? HOME_CITIES[0];

  useEffect(() => {
    let cancelled = false;
    const url =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${selectedCity.lat}&longitude=${selectedCity.lon}` +
      `&current=temperature_2m,relative_humidity_2m,cloud_cover,wind_speed_10m`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP'))))
      .then((d) => {
        if (cancelled || !d?.current) return;
        setCityWeather({
          tempC: Number(d.current.temperature_2m ?? 8),
          windKmh: Number(d.current.wind_speed_10m ?? 10),
          humidityPct: Number(d.current.relative_humidity_2m ?? 70),
          cloudPct: Number(d.current.cloud_cover ?? 55),
          isLive: true,
        });
      })
      .catch(() => {
        if (!cancelled) setCityWeather((prev) => ({ ...prev, isLive: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCity.lat, selectedCity.lon]);

  const worldInteractive = inputRoute === 'world';
  const tempDiff = weather.temperatureC - cityWeather.tempC;
  const echoLabel =
    Math.abs(tempDiff) < 3 && Math.abs(weather.cloudCoverPct - cityWeather.cloudPct) < 25
      ? 'Weather Echo · Similar Sky'
      : 'Two Climates · Two Worlds';

  return (
    <div className="fixed inset-0 z-30 pointer-events-none select-none">
      {/* Subtle perimeter border glow when routing input underneath open desktop windows */}
      {worldInteractive && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-300"
          style={{
            boxShadow: 'inset 0 0 0 2px rgba(141, 194, 181, 0.55), inset 0 0 42px rgba(141, 194, 181, 0.16)',
          }}
        />
      )}

      {/* Top-Center Input Broker Routing Switch */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 pointer-events-auto flex items-center gap-2 z-40">
        <button
          type="button"
          onClick={onToggleInputRoute}
          className={`naut-glass rounded-full px-4 py-1.5 flex items-center gap-2 font-mono text-[10.5px] tracking-[0.12em] uppercase transition-all ${
            worldInteractive
              ? 'border-[#8dc2b5]/80 text-[#a9d5cb] shadow-[0_0_24px_rgba(141,194,181,0.28)]'
              : 'border-[#ffb14d]/60 text-[#f5d293]'
          }`}
          title="Toggle Input Broker (Alt+Space)"
        >
          <Keyboard className="w-3.5 h-3.5" />
          <span>{worldInteractive ? 'INPUT → 3D WORLD (UNDER DESKTOP)' : 'INPUT → DESKTOP WINDOWS'}</span>
          <span className="opacity-50 text-[9px] border border-current/30 rounded px-1">ALT+SPACE</span>
        </button>

        <button
          type="button"
          onClick={onExitDesktop}
          className="naut-glass-subtle hover:border-[#f2ede2]/35 rounded-full px-3 py-1.5 font-mono text-[10px] tracking-[0.1em] uppercase text-[#e8e3d9]"
        >
          Exit Desktop [Tab]
        </button>
      </div>

      {/* Left-Edge OS Desktop Icons */}
      <div
        className={`fixed left-4 top-20 flex flex-col gap-4 transition-opacity ${
          worldInteractive ? 'pointer-events-none opacity-80' : 'pointer-events-auto opacity-100'
        }`}
      >
        {[
          {
            label: 'Field_Log.txt',
            icon: FileText,
            color: '#e8d8b6',
            onClick: () => setShowNotes((v) => !v),
          },
          {
            label: 'Weather_Echo',
            icon: Globe2,
            color: '#8dc2b5',
            onClick: () => setShowEcho((v) => !v),
          },
          {
            label: 'Summon_Bolt',
            icon: Zap,
            color: '#ffd58a',
            onClick: onSummonLightning,
          },
          {
            label: 'Play_World',
            icon: CloudRain,
            color: '#a9d5cb',
            onClick: onToggleInputRoute,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="w-[74px] flex flex-col items-center gap-1 rounded-lg px-1 py-1.5 hover:bg-white/10 transition-colors"
            >
              <span className="w-10 h-10 rounded-xl bg-[#0e151d]/80 border border-white/15 backdrop-blur-md flex items-center justify-center shadow-lg">
                <Icon className="w-5 h-5" style={{ color: item.color }} />
              </span>
              <span className="font-mono text-[9px] text-[#f4f1ea] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Draggable Field_Notes.txt Window */}
      {showNotes && (
        <div
          style={{ left: notesWin.pos.x, top: notesWin.pos.y }}
          className={`fixed w-[280px] rounded-xl overflow-hidden shadow-2xl border border-[#f2ede2]/18 bg-[#111820]/72 backdrop-blur-xl transition-opacity ${
            worldInteractive ? 'pointer-events-none opacity-85' : 'pointer-events-auto opacity-100'
          }`}
        >
          <div
            onMouseDown={notesWin.onHeaderMouseDown}
            className="cursor-move px-3 py-2 bg-[#1a2430]/85 border-b border-white/10 flex items-center justify-between"
          >
            <div className="flex items-center gap-2 font-mono text-[10px] text-[#f4f1ea]">
              <FileText className="w-3 h-3 text-[#e8d8b6]" />
              <span>Field_Notes.txt</span>
            </div>
            <button
              type="button"
              onClick={() => setShowNotes(false)}
              className="text-[#b9b4aa] hover:text-white"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={8}
            className="w-full bg-transparent px-3 py-2.5 font-mono text-[11px] leading-relaxed text-[#ebe6dc] focus:outline-none resize-none"
          />
        </div>
      )}

      {/* Draggable Weather_Echo.app Window */}
      {showEcho && (
        <div
          style={{ left: echoWin.pos.x, top: echoWin.pos.y }}
          className={`fixed w-[310px] rounded-xl overflow-hidden shadow-2xl border border-[#8dc2b5]/25 bg-[#101820]/74 backdrop-blur-xl transition-opacity ${
            worldInteractive ? 'pointer-events-none opacity-85' : 'pointer-events-auto opacity-100'
          }`}
        >
          <div
            onMouseDown={echoWin.onHeaderMouseDown}
            className="cursor-move px-3 py-2 bg-[#15252b]/88 border-b border-white/10 flex items-center justify-between"
          >
            <div className="flex items-center gap-2 font-mono text-[10px] text-[#a9d5cb]">
              <Globe2 className="w-3 h-3" />
              <span>Weather_Echo.app</span>
            </div>
            <button
              type="button"
              onClick={() => setShowEcho(false)}
              className="text-[#b9b4aa] hover:text-white"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          <div className="p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#b9b4aa]">
                Your Window
              </span>
              <select
                value={homeCityId}
                onChange={(e) => setHomeCityId(e.target.value)}
                className="rounded bg-[#0b1016]/90 border border-white/15 px-2 py-0.5 font-mono text-[10px] text-[#f4f1ea] focus:outline-none focus:border-[#8dc2b5]"
              >
                {HOME_CITIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
              <div className="rounded-lg bg-white/[0.05] border border-white/10 p-2">
                <div className="text-[8.5px] text-[#b9b4aa] uppercase">{selectedCity.name.split(',')[0]}</div>
                <div className="text-[17px] text-[#f4f1ea] tabular-nums mt-0.5">
                  {cityWeather.tempC.toFixed(1)}°C
                </div>
                <div className="text-[9px] text-[#b9b4aa] tabular-nums">
                  {Math.round(cityWeather.windKmh)} km/h · {cityWeather.cloudPct}% cld
                </div>
              </div>
              <div className="rounded-lg bg-[#2f625c]/22 border border-[#8dc2b5]/25 p-2">
                <div className="text-[8.5px] text-[#a9d5cb] uppercase truncate">{place.identity.shortName}</div>
                <div className="text-[17px] text-[#f4f1ea] tabular-nums mt-0.5">
                  {weather.temperatureC.toFixed(1)}°C
                </div>
                <div className="text-[9px] text-[#c8e4dd] tabular-nums">
                  {Math.round(weather.windSpeedKmh)} km/h · {weather.cloudCoverPct}% cld
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-[#0a1116]/75 border border-white/10 px-2.5 py-1.5 font-mono text-[9.5px] text-[#ffd58a] flex items-center justify-between">
              <span>{echoLabel}</span>
              <span className="text-[#8dc2b5]">{cityWeather.isLive ? 'LIVE' : 'SYNC'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
