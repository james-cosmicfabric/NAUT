import { useCallback, useEffect, useState } from 'react';
import { PLACE_REGISTRY } from './data/placeRegistry';
import { PlaceCapsule, PlaceId, ResolvedWeatherState } from './types/ort';
import { fetchPlaceWeather, prefetchAllPlacesWeather } from './services/weatherResolver';
import { ambientAudio, ambientAudioParamsFromWeather } from './services/ambientAudioEngine';
import { GlobeView } from './components/globe/GlobeView';
import { PlaceCapsuleView } from './components/capsule/PlaceCapsuleView';
import { DebugPanel } from './components/DebugPanel';

export function App() {
  const [viewMode, setViewMode] = useState<'globe' | 'capsule'>('globe');
  const [selectedPlace, setSelectedPlace] = useState<PlaceCapsule | null>(null);
  const [weatherMap, setWeatherMap] = useState<Partial<Record<PlaceId, ResolvedWeatherState>>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);

  // Prefetch live meteorological data for all 4 curated launch nodes
  useEffect(() => {
    let cancelled = false;
    prefetchAllPlacesWeather(PLACE_REGISTRY).then((all) => {
      if (!cancelled) setWeatherMap(all);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleEnterPlace = useCallback(
    async (place: PlaceCapsule) => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      setSelectedPlace(place);
      setViewMode('capsule');
      if (!weatherMap[place.id]) {
        const fresh = await fetchPlaceWeather(place);
        setWeatherMap((prev) => ({ ...prev, [place.id]: fresh }));
      }
    },
    [weatherMap]
  );

  const handleStartPlace = useCallback(
    (place: PlaceCapsule) => {
      if (!audioEnabled) return;
      const weather = weatherMap[place.id];
      ambientAudio.update(ambientAudioParamsFromWeather(place, weather));
      void ambientAudio
        .setEnabled(true)
        .then(setAudioEnabled)
        .catch((error: unknown) => {
          console.error('Unable to start the ambient soundscape.', error);
          setAudioEnabled(false);
        });
    },
    [audioEnabled, weatherMap]
  );

  const handleRefreshActive = useCallback(async () => {
    if (!selectedPlace) return;
    setIsRefreshing(true);
    const fresh = await fetchPlaceWeather(selectedPlace, true);
    setWeatherMap((prev) => ({ ...prev, [selectedPlace.id]: fresh }));
    setIsRefreshing(false);
  }, [selectedPlace]);

  const handleNextPlace = useCallback(() => {
    if (!selectedPlace) return;
    const idx = PLACE_REGISTRY.findIndex((p) => p.id === selectedPlace.id);
    const next = PLACE_REGISTRY[(idx + 1) % PLACE_REGISTRY.length];
    handleEnterPlace(next);
  }, [selectedPlace, handleEnterPlace]);

  const handleSurpriseMe = useCallback(() => {
    const candidates = selectedPlace
      ? PLACE_REGISTRY.filter((p) => p.id !== selectedPlace.id)
      : PLACE_REGISTRY;
    const choice = candidates[Math.floor(Math.random() * candidates.length)];
    handleEnterPlace(choice);
  }, [selectedPlace, handleEnterPlace]);

  const handleToggleAudio = useCallback(async () => {
    const next = await ambientAudio.setEnabled(!audioEnabled);
    setAudioEnabled(next);
  }, [audioEnabled]);

  const handleBackToAtlas = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setViewMode('globe');
  }, []);

  const activeWeather: ResolvedWeatherState | undefined = selectedPlace
    ? weatherMap[selectedPlace.id]
    : undefined;
  const inCapsule = viewMode === 'capsule' && Boolean(selectedPlace);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#05080d]">
      {/* Persistent Globe WebGL Layer — never unmounted so zero WebGL Context Lost logs */}
      <div
        className={`absolute inset-0 transition-opacity duration-500 ${
          inCapsule ? 'opacity-0 invisible pointer-events-none' : 'opacity-100 visible'
        }`}
        aria-hidden={inCapsule}
      >
        <GlobeView
          places={PLACE_REGISTRY}
          weatherMap={weatherMap}
          isActive={!inCapsule}
          audioEnabled={audioEnabled}
          onToggleAudio={handleToggleAudio}
          onStartPlace={handleStartPlace}
          onEnterPlace={handleEnterPlace}
        />
      </div>

      {/* Persistent Place Capsule WebGL Layer — mounted lazily on first entry, kept alive afterwards */}
      {selectedPlace && activeWeather && (
        <div
          className={`absolute inset-0 transition-opacity duration-500 ${
            inCapsule ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'
          }`}
          aria-hidden={!inCapsule}
        >
          <PlaceCapsuleView
            place={selectedPlace}
            liveWeather={activeWeather}
            isActive={inCapsule}
            isRefreshing={isRefreshing}
            onRefreshWeather={handleRefreshActive}
            onBackToAtlas={handleBackToAtlas}
            onNextPlace={handleNextPlace}
            onSurpriseMe={handleSurpriseMe}
            audioEnabled={audioEnabled}
            onToggleAudio={handleToggleAudio}
          />
        </div>
      )}

      {/* Lightweight loading veil only if direct jump beat initial prefetch */}
      {inCapsule && !activeWeather && selectedPlace && (
        <div className="absolute inset-0 z-30 bg-[#070b10] flex items-center justify-center font-mono text-[12px] tracking-[0.14em] text-[#b9b4aa]">
          Resolving regional weather for {selectedPlace.identity.name}…
        </div>
      )}

      {/* Shared debug tuning menu — overlays both globe & capsule views */}
      <DebugPanel />
    </div>
  );
}

export default App;
