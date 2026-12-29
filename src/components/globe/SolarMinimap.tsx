import { useMemo, useState } from 'react';
import { Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { PLANET_BY_ID, type PlanetId } from './PlanetRenderer';
import { currentPlanetPositions, planetOrbitPath } from '../../services/solarEphemeris';

const MAP_PLANETS: PlanetId[] = ['MERCURY', 'VENUS', 'EARTH', 'MARS', 'JUPITER', 'SATURN', 'URANUS', 'NEPTUNE', 'PLUTO'];

export function SolarMinimap({ date, activePlanet, playerPositionAu, isTraveling, isLive = true, audioEnabled, onToggleAudio, onSelectPlanet }: {
  date: Date;
  activePlanet: PlanetId;
  playerPositionAu: { x: number; y: number } | null;
  isTraveling: boolean;
  isLive?: boolean;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onSelectPlanet?: (id: PlanetId) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const mapSize = expanded ? 236 : 144;
  const center = mapSize / 2;
  const scale = (center - 14) / 50;
  const positions = useMemo(() => currentPlanetPositions(date), [date]);
  const activePosition = positions.find((row) => row.id === activePlanet);
  const activeEntry = PLANET_BY_ID[activePlanet];
  const activeDistanceAu = activePosition
    ? Math.hypot(activePosition.x, activePosition.y, activePosition.z).toFixed(2)
    : '—';
  const utcDateStr = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
  const timeLabel = `${utcDateStr} ${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')} UTC`;

  return (
    <section className={`naut-glass rounded-xl p-2 transition-[width] duration-300 ${expanded ? 'w-[256px]' : 'w-[196px]'}`} aria-label="Current solar system positions">
      <header className="px-1 flex items-center justify-between gap-2 font-mono text-[8.5px] tracking-[0.12em] uppercase text-[#b9b4aa]/80" title="Reference frame: ECLIPJ2000 | Ephemeris: Live NASA/JPL Keplerian fit">
        <span className="whitespace-nowrap truncate">ECLIPJ2000 · {isLive ? 'LIVE' : 'TIME-LAPSE'}</span>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={() => setExpanded((value) => !value)} aria-label={expanded ? 'Shrink solar map' : 'Expand solar map'} className="ml-0.5 rounded p-0.5 hover:bg-white/10 text-[#b9b4aa]/75">
            {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          </button>
        </div>
      </header>
      <svg className="mt-1 w-full h-auto" viewBox={`0 0 ${mapSize} ${mapSize}`} role="img" aria-label={`Approximate heliocentric planet positions at ${timeLabel}`}>
        {MAP_PLANETS.map((id) => {
          const path = planetOrbitPath(id, date).map(([x, y], i) => {
            const sx = center + x * scale;
            const sy = center - y * scale;
            return `${i === 0 ? 'M' : 'L'}${sx.toFixed(2)},${sy.toFixed(2)}`;
          }).join(' ');
          const planet = positions.find((row) => row.id === id);
          if (!planet) return null;
          const x = center + planet.x * scale;
          const y = center - planet.y * scale;
          const selected = id === activePlanet;
          return <g
            key={id}
            onClick={onSelectPlanet ? () => onSelectPlanet(id) : undefined}
            className={onSelectPlanet ? 'cursor-pointer' : undefined}
          >
            <title>{`${id} (${Math.hypot(planet.x, planet.y, planet.z).toFixed(2)} AU)`}</title>
            <path d={path} fill="none" stroke={planet.color} strokeOpacity={selected ? 0.65 : 0.27} strokeWidth={selected ? 1.15 : 0.7} strokeDasharray={id === 'PLUTO' ? '2.5 2.5' : undefined} pointerEvents="none" />
            {onSelectPlanet && <circle cx={x} cy={y} r="7.5" fill="transparent" />}
            <circle cx={x} cy={y} r={selected ? 3.7 : 2.5} fill={planet.color} stroke={selected ? '#f4f1ea' : '#081019'} strokeWidth={selected ? 1.2 : 0.75} />
            {selected && <circle cx={x} cy={y} r="6.4" fill="none" stroke={planet.color} strokeOpacity="0.72" strokeWidth="0.8" pointerEvents="none" />}
            {selected && <text x={x + 7} y={y - 7} fill="#f4f1ea" fontFamily="monospace" fontSize="7.5" pointerEvents="none">{id}</text>}
          </g>;
        })}
        {playerPositionAu && isTraveling && activePosition && (
          <line
            x1={center + playerPositionAu.x * scale}
            y1={center - playerPositionAu.y * scale}
            x2={center + activePosition.x * scale}
            y2={center - activePosition.y * scale}
            stroke="#8dc2b5"
            strokeOpacity="0.65"
            strokeWidth="1.1"
            strokeDasharray="3 2.5"
            pointerEvents="none"
          />
        )}
        {playerPositionAu && (
          <g pointerEvents="none">
            <title>{isTraveling ? 'Player in transit' : 'Player position'}</title>
            <circle
              cx={center + playerPositionAu.x * scale}
              cy={center - playerPositionAu.y * scale}
              r={isTraveling ? 6.5 : 5.2}
              fill="none"
              stroke="#8dc2b5"
              strokeWidth="1.3"
            />
            <circle
              cx={center + playerPositionAu.x * scale}
              cy={center - playerPositionAu.y * scale}
              r="2.2"
              fill="#f4f1ea"
              stroke="#8dc2b5"
              strokeWidth="0.7"
            />
          </g>
        )}
        <circle cx={center} cy={center} r="2.7" fill="#ffd58a" />
        <circle cx={center} cy={center} r="6" fill="none" stroke="#ffd58a" strokeOpacity="0.24" />
        <path d={`M12 ${mapSize - 12}h${10 * scale}`} stroke="#b9b4aa" strokeWidth="1" />
        <text x="12" y={mapSize - 17} fill="#b9b4aa" fontFamily="monospace" fontSize="7.5">10 AU</text>
      </svg>
      <footer className="px-1 pt-1 flex items-center justify-between gap-1.5">
        <div className="min-w-0">
          <div className="font-mono text-[7.5px] tracking-[0.06em] text-[#e8e3d9]/85 tabular-nums whitespace-nowrap">
            {activePlanet} · r {activeDistanceAu} · a {activeEntry.semiMajorAxisAu.toFixed(2)} AU
          </div>
          <div className="font-mono text-[6.2px] tracking-[0.04em] text-[#ffd58a]/75 whitespace-nowrap">
            ORBITS TO SCALE · BODIES EXAG.
          </div>
          <div className="font-mono text-[6.5px] tracking-[0.06em] text-[#c2bdb3]/50 tabular-nums">
            {timeLabel}
          </div>
        </div>
        <button type="button" onClick={onToggleAudio} aria-label={audioEnabled ? 'Mute solar scene sound' : 'Enable solar scene sound'} aria-pressed={audioEnabled} title={audioEnabled ? 'Mute sound' : 'Enable sound'} className="shrink-0 rounded-full w-7 h-7 grid place-items-center text-[#f4f1ea] hover:bg-white/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#8dc2b5]">
          {audioEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#8dc2b5]" /> : <VolumeX className="w-3.5 h-3.5 text-[#b9b4aa]/75" />}
        </button>
      </footer>
    </section>
  );
}
