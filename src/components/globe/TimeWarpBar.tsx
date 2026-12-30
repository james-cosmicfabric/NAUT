import { useCallback, useRef } from 'react';
import { FastForward, Pause, Play, Rewind } from 'lucide-react';
import {
  arcValueToRate,
  setSimRate,
  snapSimToLive,
  stepSimRate,
  toggleSimPaused,
  type SimClockSnapshot,
} from '../../services/simulationClock';

const ARC_WIDTH = 360;
const ARC_HEIGHT = 28;
const ARC_X0 = 18;
const ARC_X1 = 342;
const ARC_Y_EDGE = 5;
const ARC_Y_CTRL = 27;

/** Evaluates quadratic Bézier arc point for t ∈ [0, 1] (0 = left, 0.5 = center, 1 = right). */
function evalArcPoint(t: number): { x: number; y: number } {
  const u = 1 - t;
  const cx = ARC_WIDTH * 0.5;
  return {
    x: u * u * ARC_X0 + 2 * u * t * cx + t * t * ARC_X1,
    y: u * u * ARC_Y_EDGE + 2 * u * t * ARC_Y_CTRL + t * t * ARC_Y_EDGE,
  };
}

/** Builds a smooth polyline path along the curved arc between tStart and tEnd. */
function buildArcSegmentPath(tStart: number, tEnd: number): string {
  const a = Math.min(tStart, tEnd);
  const b = Math.max(tStart, tEnd);
  if (b - a < 0.002) return '';
  const steps = 24;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = a + (b - a) * (i / steps);
    const p = evalArcPoint(t);
    d += `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }
  return d;
}

const FULL_ARC_PATH = buildArcSegmentPath(0, 1);

function formatHudDate(ms: number): string {
  const d = new Date(ms);
  return d
    .toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
      timeZone: 'UTC',
    })
    .toUpperCase();
}

function formatHudTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  });
}

/**
 * NASA Eyes-inspired curved-arc Time-Warp dial.
 * Features ● LIVE sync button, live date/time, « ‖/▶ » transport controls,
 * prominent rate readout (REAL RATE / 2 MTHS/S), and draggable curved orbital arc.
 */
export function TimeWarpBar({ snapshot }: { snapshot: SimClockSnapshot }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const xSvg = ((clientX - rect.left) / Math.max(1, rect.width)) * ARC_WIDTH;
    const t = Math.max(0, Math.min(1, (xSvg - ARC_X0) / (ARC_X1 - ARC_X0)));
    const arcVal = t * 2 - 1;
    setSimRate(arcValueToRate(arcVal), true);
  }, []);

  const thumbT = (snapshot.arcValue + 1) * 0.5;
  const thumbPos = evalArcPoint(thumbT);
  const activeSeg = buildArcSegmentPath(0.5, thumbT);

  const rateColor = snapshot.paused
    ? '#ffd58a'
    : snapshot.isLive
      ? '#6ee7b7'
      : snapshot.rateSecPerSec < 0
        ? '#7dd3fc'
        : '#f4f1ea';

  return (
    <div className="pointer-events-auto flex flex-col items-center select-none w-full max-w-[404px]">
      {/* Prominent rate readout */}
      <div
        className="font-mono text-[13.5px] sm:text-[15px] font-medium tracking-[0.2em] uppercase tabular-nums leading-none drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)] mb-1"
        style={{ color: rateColor }}
      >
        {snapshot.rateLabel}
      </div>

      {/* Main compact control row */}
      <div className="flex items-center justify-center gap-2.5 sm:gap-3.5">
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            snapSimToLive();
          }}
          title="Snap to real-time live simulation (L)"
          className={`naut-touch-btn inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1 md:px-2 md:py-0.5 font-mono text-[9.5px] md:text-[8.5px] tracking-[0.14em] uppercase transition-colors ${
            snapshot.isLive
              ? 'text-[#6ee7b7] bg-[#6ee7b7]/10 border border-[#6ee7b7]/30'
              : 'text-[#b9b4aa]/85 hover:text-[#6ee7b7] bg-white/[0.04] border border-white/15 hover:border-[#6ee7b7]/45'
          }`}
        >
          <span
            className={`inline-block w-1.5 h-1.5 rounded-full ${
              snapshot.isLive ? 'bg-[#6ee7b7] animate-pulse' : 'bg-[#8f8a80]'
            }`}
          />
          <span>LIVE</span>
        </button>

        <span className="font-mono text-[10px] tracking-[0.08em] text-[#e8e3d9]/90 tabular-nums whitespace-nowrap">
          {formatHudDate(snapshot.simTimeMs)}
        </span>

        <div className="flex items-center gap-0.5 rounded-lg border border-white/15 bg-[#0c1219]/80 px-1 py-0.5 backdrop-blur-md">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              stepSimRate(-1);
            }}
            aria-label="Slow down or rewind time"
            title="Slower / Rewind ([)"
            className="naut-touch-btn inline-flex items-center justify-center rounded p-1 text-[#d8d3c8] hover:text-white hover:bg-white/10 transition-colors"
          >
            <Rewind className="w-4 h-4 md:w-3 md:h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              toggleSimPaused();
            }}
            aria-label={snapshot.paused ? 'Resume time' : 'Pause time'}
            title={snapshot.paused ? 'Resume (P)' : 'Pause (P)'}
            className="naut-touch-btn inline-flex items-center justify-center rounded p-1 text-[#f4f1ea] hover:bg-white/10 transition-colors"
          >
            {snapshot.paused ? (
              <Play className="w-4 h-4 md:w-3 md:h-3" />
            ) : (
              <Pause className="w-4 h-4 md:w-3 md:h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              stepSimRate(1);
            }}
            aria-label="Speed up time"
            title="Faster (])"
            className="naut-touch-btn inline-flex items-center justify-center rounded p-1 text-[#d8d3c8] hover:text-white hover:bg-white/10 transition-colors"
          >
            <FastForward className="w-4 h-4 md:w-3 md:h-3" />
          </button>
        </div>

        <span className="hidden sm:inline font-mono text-[10px] tracking-[0.06em] text-[#c8c2b7]/85 tabular-nums whitespace-nowrap">
          {formatHudTime(snapshot.simTimeMs)}
        </span>
      </div>

      {/* Iconic NASA Eyes curved orbital arc speed dial */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${ARC_WIDTH} ${ARC_HEIGHT}`}
        className="w-full h-[44px] md:h-[26px] cursor-pointer touch-none overflow-visible mt-0.5"
        aria-label="Simulation speed dial"
        onDoubleClick={() => snapSimToLive()}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={(e) => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
      >
        {/* Wide invisible touch hit lane along the curved arc */}
        <path
          d={FULL_ARC_PATH}
          fill="none"
          stroke="transparent"
          strokeWidth="26"
          strokeLinecap="round"
        />

        {/* Subtle full curved track */}
        <path
          d={FULL_ARC_PATH}
          fill="none"
          stroke="rgba(242,237,226,0.22)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Active highlight arc from center detent to thumb */}
        {activeSeg && (
          <path
            d={activeSeg}
            fill="none"
            stroke={rateColor}
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.88"
          />
        )}

        {/* Center REAL RATE detent dot */}
        <circle
          cx={ARC_WIDTH * 0.5}
          cy={evalArcPoint(0.5).y}
          r="2.4"
          fill={snapshot.isLive ? '#6ee7b7' : 'rgba(242,237,226,0.45)'}
        />

        {/* Glowing draggable orbital knob */}
        <circle
          cx={thumbPos.x}
          cy={thumbPos.y}
          r="9"
          fill="none"
          stroke={rateColor}
          strokeOpacity="0.35"
          strokeWidth="1.5"
        />
        <circle
          cx={thumbPos.x}
          cy={thumbPos.y}
          r="5"
          fill="#0d141c"
          stroke={rateColor}
          strokeWidth="2"
        />
        <circle cx={thumbPos.x} cy={thumbPos.y} r="2.1" fill={rateColor} />
      </svg>
    </div>
  );
}
