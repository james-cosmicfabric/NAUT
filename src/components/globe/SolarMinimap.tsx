import { useMemo, useState } from 'react';
import { Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { PLANET_BY_ID, type PlanetId } from './PlanetRenderer';
import type { SolarNavMode } from './solarFlightEngine';
import {
  currentPlanetPositions,
  planetOrbitPath,
  planetPosition,
} from '../../services/solarEphemeris';

const MAP_PLANETS: PlanetId[] = [
  'MERCURY',
  'VENUS',
  'EARTH',
  'MARS',
  'JUPITER',
  'SATURN',
  'URANUS',
  'NEPTUNE',
  'PLUTO',
];

const DAY_MS = 86_400_000;

export interface SolarPlayerPosition {
  x: number;
  y: number;
  headingRad: number;
  distSunAu: number;
}

export function SolarMinimap({
  date,
  activePlanet,
  playerPositionAu,
  isTraveling,
  navMode = 'orbit',
  simRate = 1,
  isLive = true,
  audioEnabled,
  onToggleAudio,
  onSelectPlanet,
  inMobileDrawer = false,
}: {
  date: Date;
  activePlanet: PlanetId;
  playerPositionAu: SolarPlayerPosition | null;
  isTraveling: boolean;
  navMode?: SolarNavMode;
  simRate?: number;
  isLive?: boolean;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onSelectPlanet?: (id: PlanetId) => void;
  inMobileDrawer?: boolean;
}) {
  // Starts expanded by default (matching user's preferred "bigger" display, sized to keep Ephemeris unclipped at 735px height)
  const [expanded, setExpanded] = useState(true);
  const mapSize = inMobileDrawer ? 220 : expanded ? 196 : 144;
  const center = mapSize / 2;
  const scale = (center - 14) / 50;
  const maxPlayerRim = center - 10;

  const yearKey = date.getUTCFullYear();
  const timeMs = date.getTime();

  // Memoize static 9-planet Keplerian ellipse SVG paths by year + size so 30 FPS time-lapse stays silky smooth
  const orbitPaths = useMemo(() => {
    const epochDate = new Date(Date.UTC(yearKey, 6, 1));
    const map = {} as Record<PlanetId, string>;
    for (const id of MAP_PLANETS) {
      map[id] = planetOrbitPath(id, epochDate)
        .map(([x, y], i) => {
          const sx = center + x * scale;
          const sy = center - y * scale;
          return `${i === 0 ? 'M' : 'L'}${sx.toFixed(2)},${sy.toFixed(2)}`;
        })
        .join(' ');
    }
    return map;
  }, [yearKey, center, scale]);

  const positions = useMemo(() => currentPlanetPositions(new Date(timeMs)), [timeMs]);
  const activePosition = positions.find((row) => row.id === activePlanet);
  const activeEntry = PLANET_BY_ID[activePlanet];
  const activeDistanceAu = activePosition
    ? Math.hypot(activePosition.x, activePosition.y, activePosition.z).toFixed(2)
    : '—';

  const showPlanetHighlight = navMode !== 'overview' && navMode !== 'free';
  const showMinimapTrails = !isLive && Math.abs(simRate) > 10;
  const trailSign = simRate < 0 ? -1 : 1;

  // Build subtle trailing wake paths behind planets during time-lapse
  const wakePaths = useMemo(() => {
    if (!showMinimapTrails) return null;
    const absRate = Math.abs(simRate);
    const map = {} as Record<PlanetId, string>;
    for (const id of MAP_PLANETS) {
      const periodDays = PLANET_BY_ID[id].orbitalPeriodDays;
      const arcDays = Math.min(periodDays * 0.48, Math.max(periodDays * 0.04, (absRate / 86400) * 1.4));
      let d = '';
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const frac = i / steps;
        const sampleMs = timeMs - (1 - frac) * arcDays * DAY_MS * trailSign;
        const p = planetPosition(id, new Date(sampleMs));
        if (!p) continue;
        const sx = center + p.x * scale;
        const sy = center - p.y * scale;
        d += `${i === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
      }
      map[id] = d;
    }
    return map;
  }, [showMinimapTrails, simRate, timeMs, trailSign, center, scale]);

  // Compute clamped player marker coords + 54° translucent teal FOV heading cone
  let playerSvg: {
    px: number;
    py: number;
    clamped: boolean;
    dirAngle: number;
    conePath: string;
    labelText: string;
  } | null = null;
  if (playerPositionAu) {
    const rawDx = playerPositionAu.x * scale;
    const rawDy = -playerPositionAu.y * scale;
    const rawDist = Math.hypot(rawDx, rawDy);
    const clamped = rawDist > maxPlayerRim;
    const k = clamped ? maxPlayerRim / rawDist : 1;
    const px = center + rawDx * k;
    const py = center + rawDy * k;

    const coneLen = expanded ? 28 : 20;
    const halfCone = (27 * Math.PI) / 180;
    const a1 = playerPositionAu.headingRad - halfCone;
    const a2 = playerPositionAu.headingRad + halfCone;
    const x1 = px + Math.cos(a1) * coneLen;
    const y1 = py + Math.sin(a1) * coneLen;
    const x2 = px + Math.cos(a2) * coneLen;
    const y2 = py + Math.sin(a2) * coneLen;
    const conePath = `M${px.toFixed(1)},${py.toFixed(1)} L${x1.toFixed(1)},${y1.toFixed(1)} A${coneLen},${coneLen} 0 0 1 ${x2.toFixed(1)},${y2.toFixed(1)} Z`;

    const labelText = clamped
      ? `YOU · ${Math.round(playerPositionAu.distSunAu)} AU`
      : 'YOU';

    playerSvg = {
      px,
      py,
      clamped,
      dirAngle: (Math.atan2(rawDy, rawDx) * 180) / Math.PI,
      conePath,
      labelText,
    };
  }

  const showYouLabel =
    Boolean(playerSvg) &&
    (navMode === 'overview' || navMode === 'free' || isTraveling || Boolean(playerSvg?.clamped));

  const utcDateStr = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
  const timeLabel = `${utcDateStr} ${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')} UTC`;

  return (
    <section
      className={`${
        inMobileDrawer
          ? 'w-full max-w-[290px] mx-auto bg-white/[0.02] border border-[#f2ede2]/10'
          : `naut-glass ${expanded ? 'w-[256px]' : 'w-[196px]'}`
      } rounded-xl p-2 transition-[width] duration-300`}
      aria-label="Current solar system positions"
    >
      <header
        className="px-1 flex items-center justify-between gap-2 font-mono text-[8.5px] tracking-[0.12em] uppercase text-[#b9b4aa]/80"
        title="Reference frame: ECLIPJ2000 | Ephemeris: Live NASA/JPL Keplerian fit"
      >
        <span className="whitespace-nowrap truncate">
          ECLIPJ2000 · {isLive ? 'LIVE' : 'TIME-LAPSE'}
        </span>
        {!inMobileDrawer && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setExpanded((value) => !value);
              }}
              aria-label={expanded ? 'Shrink solar map' : 'Expand solar map'}
              className="naut-touch-btn inline-flex items-center justify-center ml-0.5 rounded p-0.5 hover:bg-white/10 text-[#b9b4aa]/75"
            >
              {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
          </div>
        )}
      </header>

      <svg
        className="mt-0.5 w-full h-auto"
        viewBox={`0 0 ${mapSize} ${mapSize}`}
        role="img"
        aria-label={`Approximate heliocentric planet positions at ${timeLabel}`}
      >
        <defs>
          {playerSvg && (
            <radialGradient
              id="nautSolarFovGrad"
              gradientUnits="userSpaceOnUse"
              cx={playerSvg.px}
              cy={playerSvg.py}
              r={expanded ? 28 : 20}
            >
              <stop offset="0%" stopColor="#8dc2b5" stopOpacity="0.52" />
              <stop offset="100%" stopColor="#8dc2b5" stopOpacity="0.0" />
            </radialGradient>
          )}
        </defs>

        {MAP_PLANETS.map((id) => {
          const path = orbitPaths[id];
          const planet = positions.find((row) => row.id === id);
          if (!planet) return null;
          const x = center + planet.x * scale;
          const y = center - planet.y * scale;
          const selected = showPlanetHighlight && id === activePlanet;
          const wake = wakePaths?.[id];

          return (
            <g
              key={id}
              onClick={onSelectPlanet ? () => onSelectPlanet(id) : undefined}
              className={onSelectPlanet ? 'cursor-pointer' : undefined}
            >
              <title>{`${id} (${Math.hypot(planet.x, planet.y, planet.z).toFixed(2)} AU)`}</title>
              <path
                d={path}
                fill="none"
                stroke={planet.color}
                strokeOpacity={selected ? 0.65 : 0.27}
                strokeWidth={selected ? 1.15 : 0.7}
                strokeDasharray={id === 'PLUTO' ? '2.5 2.5' : undefined}
                pointerEvents="none"
              />
              {wake && (
                <path
                  d={wake}
                  fill="none"
                  stroke={planet.color}
                  strokeOpacity={0.78}
                  strokeWidth={selected ? 2.1 : 1.5}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
              )}
              {onSelectPlanet && <circle cx={x} cy={y} r={inMobileDrawer ? 12 : 7.5} fill="transparent" />}
              <circle
                cx={x}
                cy={y}
                r={selected ? 3.8 : expanded ? 3.0 : 2.5}
                fill={planet.color}
                stroke={selected ? '#f4f1ea' : '#081019'}
                strokeWidth={selected ? 1.2 : 0.75}
              />
              {selected && (
                <circle
                  cx={x}
                  cy={y}
                  r="6.6"
                  fill="none"
                  stroke={planet.color}
                  strokeOpacity="0.72"
                  strokeWidth="0.85"
                  pointerEvents="none"
                />
              )}
              {selected && (
                <text
                  x={x + 7.5}
                  y={y - 7}
                  fill="#f4f1ea"
                  fontFamily="monospace"
                  fontSize="7.5"
                  pointerEvents="none"
                >
                  {id}
                </text>
              )}
            </g>
          );
        })}

        {/* Transit path dashed vector during cruise */}
        {playerSvg && isTraveling && activePosition && (
          <line
            x1={playerSvg.px}
            y1={playerSvg.py}
            x2={center + activePosition.x * scale}
            y2={center - activePosition.y * scale}
            stroke="#8dc2b5"
            strokeOpacity="0.7"
            strokeWidth="1.2"
            strokeDasharray="3 2.5"
            pointerEvents="none"
          />
        )}

        {/* Sun core */}
        <circle cx={center} cy={center} r={expanded ? 3.2 : 2.7} fill="#ffd58a" />
        <circle
          cx={center}
          cy={center}
          r={expanded ? 6.8 : 6}
          fill="none"
          stroke="#ffd58a"
          strokeOpacity="0.28"
        />

        {/* Always-on Player Position Indicator + 54° FOV Heading Cone */}
        {playerSvg && (
          <g pointerEvents="none">
            <title>
              {isTraveling
                ? 'Player in transit'
                : `Player position (${playerPositionAu!.distSunAu.toFixed(2)} AU from Sun)`}
            </title>
            {/* Rotating translucent teal FOV heading cone */}
            <path d={playerSvg.conePath} fill="url(#nautSolarFovGrad)" />

            {/* Outward pointer triangle if clamped past 50 AU in free flight */}
            {playerSvg.clamped && (
              <g transform={`translate(${playerSvg.px},${playerSvg.py}) rotate(${playerSvg.dirAngle})`}>
                <polygon points="9,0 4,-3 4,3" fill="#8dc2b5" />
              </g>
            )}

            {/* Outer ring + crisp player core dot */}
            <circle
              cx={playerSvg.px}
              cy={playerSvg.py}
              r={isTraveling || navMode === 'free' ? 6.2 : 5.2}
              fill="none"
              stroke="#8dc2b5"
              strokeWidth="1.35"
            />
            <circle
              cx={playerSvg.px}
              cy={playerSvg.py}
              r="2.4"
              fill="#f4f1ea"
              stroke="#081019"
              strokeWidth="0.6"
            />
            {showYouLabel && (
              <text
                x={playerSvg.px + (playerSvg.px > center + 40 ? -8 : 8)}
                y={playerSvg.py + (playerSvg.py < 24 ? 12 : -7)}
                textAnchor={playerSvg.px > center + 40 ? 'end' : 'start'}
                fill="#8dc2b5"
                fontFamily="monospace"
                fontSize="7"
                fontWeight="600"
              >
                {playerSvg.labelText}
              </text>
            )}
          </g>
        )}

        <path d={`M12 ${mapSize - 12}h${10 * scale}`} stroke="#b9b4aa" strokeWidth="1" />
        <text x="12" y={mapSize - 17} fill="#b9b4aa" fontFamily="monospace" fontSize="7.5">
          10 AU
        </text>
      </svg>

      <footer className="px-1 pt-1 flex items-center justify-between gap-1.5">
        <div className="min-w-0">
          <div className="font-mono text-[7.5px] tracking-[0.06em] text-[#e8e3d9]/85 tabular-nums whitespace-nowrap">
            {(navMode === 'free' || navMode === 'overview') && playerPositionAu
              ? `YOU · r ${playerPositionAu.distSunAu.toFixed(2)} AU`
              : `${activePlanet} · r ${activeDistanceAu} · a ${activeEntry.semiMajorAxisAu.toFixed(2)} AU`}
          </div>
          <div className="font-mono text-[6.2px] tracking-[0.04em] text-[#ffd58a]/75 whitespace-nowrap">
            ORBITS TO SCALE · BODIES EXAG.
          </div>
          <div className="font-mono text-[6.5px] tracking-[0.06em] text-[#c2bdb3]/50 tabular-nums">
            {timeLabel}
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleAudio}
          aria-label={audioEnabled ? 'Mute solar scene sound' : 'Enable solar scene sound'}
          aria-pressed={audioEnabled}
          title={audioEnabled ? 'Mute sound' : 'Enable sound'}
          className="naut-touch-btn shrink-0 rounded-full w-7 h-7 max-md:w-11 max-md:h-11 grid place-items-center text-[#f4f1ea] hover:bg-white/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#8dc2b5]"
        >
          {audioEnabled ? (
            <Volume2 className="w-3.5 h-3.5 text-[#8dc2b5]" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 text-[#b9b4aa]/75" />
          )}
        </button>
      </footer>
    </section>
  );
}
