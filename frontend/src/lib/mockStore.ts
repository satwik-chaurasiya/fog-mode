import {
  AlertLogEntry,
  CreateTripPayload,
  SimulatePayload,
  TripData,
  TripRouteMeta,
} from "@/types/trip";
import {
  addMinutesIso,
  evaluateTripState,
  getDemoWinterTripDefaults,
  normalizePlatform,
  shouldTriggerSnsAlert,
} from "@/lib/riskEngine";

const TRIPS_STORAGE_KEY = "fogmode_mock_trips_v1";
const LOGS_STORAGE_KEY = "fogmode_alert_logs_v1";
const META_STORAGE_KEY = "fogmode_route_meta_v1";

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readTripsMap(): Record<string, TripData> {
  if (typeof window === "undefined") return {};
  return safeParse<Record<string, TripData>>(
    window.localStorage.getItem(TRIPS_STORAGE_KEY),
    {}
  );
}

function writeTripsMap(map: Record<string, TripData>): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(map));
}

export function saveRouteMeta(tripId: string, meta: TripRouteMeta): void {
  if (typeof window === "undefined") return;
  const map = safeParse<Record<string, TripRouteMeta>>(
    window.localStorage.getItem(META_STORAGE_KEY),
    {}
  );
  map[tripId] = meta;
  window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(map));
}

export function getRouteMeta(tripId: string): TripRouteMeta | undefined {
  if (typeof window === "undefined") return undefined;
  const map = safeParse<Record<string, TripRouteMeta>>(
    window.localStorage.getItem(META_STORAGE_KEY),
    {}
  );
  return map[tripId];
}

export function getStoredLogs(tripId: string): AlertLogEntry[] {
  if (typeof window === "undefined") return [];
  const all = safeParse<Record<string, AlertLogEntry[]>>(
    window.localStorage.getItem(LOGS_STORAGE_KEY),
    {}
  );
  return all[tripId] ?? [];
}

export function appendStoredLog(
  tripId: string,
  entry: AlertLogEntry
): AlertLogEntry[] {
  if (typeof window === "undefined") return [entry];
  const all = safeParse<Record<string, AlertLogEntry[]>>(
    window.localStorage.getItem(LOGS_STORAGE_KEY),
    {}
  );
  const next = [entry, ...(all[tripId] ?? [])].slice(0, 30);
  all[tripId] = next;
  window.localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(all));
  return next;
}

export function setStoredLogs(
  tripId: string,
  entries: AlertLogEntry[]
): AlertLogEntry[] {
  if (typeof window === "undefined") return entries;
  const all = safeParse<Record<string, AlertLogEntry[]>>(
    window.localStorage.getItem(LOGS_STORAGE_KEY),
    {}
  );
  all[tripId] = entries.slice(0, 30);
  window.localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(all));
  return all[tripId];
}

export function clearStoredLogs(tripId: string): void {
  if (typeof window === "undefined") return;
  const all = safeParse<Record<string, AlertLogEntry[]>>(
    window.localStorage.getItem(LOGS_STORAGE_KEY),
    {}
  );
  delete all[tripId];
  window.localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(all));
}

function buildInitialTrip(
  tripId: string,
  payload: CreateTripPayload,
  routeMeta?: TripRouteMeta
): TripData {
  const defaultMeta: TripRouteMeta = routeMeta ?? {
    originStation: "Origin Terminal",
    transferStation: "Transfer Junction",
    destinationStation: "Final Destination",
    leg1Name: `Train ${payload.leg1.trainNo}`,
    leg2Name: `Train ${payload.leg2.trainNo}`,
  };

  const nowIso = new Date().toISOString();
  const baseTrip = evaluateTripState({
    tripId,
    userEmail: payload.userEmail,
    userPhone: payload.userPhone,
    stationSize: payload.stationSize,
    luggageLevel: payload.luggageLevel,
    leg1: {
      trainNo: payload.leg1.trainNo,
      scheduledArrival: payload.leg1.scheduledArrival,
      estimatedArrival: payload.leg1.scheduledArrival,
      delayMins: 0,
      platform: normalizePlatform(payload.leg1.platform),
      originalPlatform: normalizePlatform(payload.leg1.platform),
    },
    leg2: {
      trainNo: payload.leg2.trainNo,
      scheduledDeparture: payload.leg2.scheduledDeparture,
      platform: normalizePlatform(payload.leg2.platform),
    },
    lastUpdateAgeMins: 2,
    lastUpdatedAt: nowIso,
    routeMeta: defaultMeta,
    lastAlertState: "SAFE",
    sourceMode: "MOCK",
  });

  return baseTrip;
}

export function createMockTrip(
  payload: CreateTripPayload,
  routeMeta?: TripRouteMeta
): TripData {
  const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
  const tripId = `FOG-${suffix}`;
  const trip = buildInitialTrip(tripId, payload, routeMeta);

  if (routeMeta) {
    saveRouteMeta(tripId, routeMeta);
  }

  const map = readTripsMap();
  map[tripId] = trip;
  writeTripsMap(map);

  appendStoredLog(tripId, {
    id: `init-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actionLabel: "Trip Registered in DynamoDB (Mock)",
    payloadSummary: `${trip.leg1.trainNo} → ${trip.leg2.trainNo} • ${trip.stationSize.toUpperCase()} hub`,
    prevRiskState: trip.riskState,
    nextRiskState: trip.riskState,
    prevRiskScore: trip.riskScore,
    nextRiskScore: trip.riskScore,
    snsStatus: "INFO",
    snsReason: `EventBridge 2-minute risk monitor armed. Baseline state: ${trip.riskState}.`,
    recipientSummary: `${trip.userEmail} / ${trip.userPhone}`,
    mode: "MOCK",
  });

  return trip;
}

export function getMockTrip(tripId: string): TripData {
  const map = readTripsMap();
  if (map[tripId]) {
    return map[tripId];
  }

  // Fallback: auto-seed a demo winter trip if someone navigates directly to /trip/demo-winter-trip or unknown mock ID
  const demo = getDemoWinterTripDefaults();
  const seeded = buildInitialTrip(tripId, demo.payload, demo.routeMeta);
  map[tripId] = seeded;
  writeTripsMap(map);
  saveRouteMeta(tripId, demo.routeMeta);

  if (getStoredLogs(tripId).length === 0) {
    appendStoredLog(tripId, {
      id: `seed-${Date.now()}`,
      timestamp: new Date().toISOString(),
      actionLabel: "Demo Winter Trip Loaded",
      payloadSummary: "Delhi (NDLS) → Kanpur (CNB) → Varanasi (BSB)",
      prevRiskState: seeded.riskState,
      nextRiskState: seeded.riskState,
      prevRiskScore: seeded.riskScore,
      nextRiskScore: seeded.riskScore,
      snsStatus: "INFO",
      snsReason: `Monitoring 12302 → 12560 at Kanpur Central. Baseline: ${seeded.riskState}.`,
      recipientSummary: `${seeded.userEmail} / ${seeded.userPhone}`,
      mode: "MOCK",
    });
  }

  return seeded;
}

export function simulateMockTrip(
  tripId: string,
  payload: SimulatePayload,
  actionLabel: string
): { trip: TripData; logEntry: AlertLogEntry } {
  const current = getMockTrip(tripId);
  const prevRiskState = current.riskState;
  const prevRiskScore = current.riskScore;
  const prevRecs = current.recommendedNextTrains;

  let nextDelay = current.leg1.delayMins;
  let nextPlatform = current.leg1.platform;
  let nextAgeMins = current.lastUpdateAgeMins;
  let nextUpdatedAt = current.lastUpdatedAt;

  if (payload.reset) {
    nextDelay = 0;
    nextPlatform = current.leg1.originalPlatform || "2";
    nextAgeMins = 2;
    nextUpdatedAt = new Date().toISOString();
  } else {
    if (typeof payload.delayMins === "number") {
      nextDelay = payload.delayMins;
      nextAgeMins = 1;
      nextUpdatedAt = new Date().toISOString();
    }
    if (typeof payload.platformChange === "string") {
      nextPlatform = normalizePlatform(payload.platformChange);
    }
    if (typeof payload.forceStaleMinutes === "number") {
      nextAgeMins = payload.forceStaleMinutes;
      nextUpdatedAt = addMinutesIso(
        new Date().toISOString(),
        -payload.forceStaleMinutes
      );
    }
  }

  const evaluated = evaluateTripState({
    ...current,
    leg1: {
      ...current.leg1,
      delayMins: nextDelay,
      platform: nextPlatform,
    },
    lastUpdateAgeMins: nextAgeMins,
    lastUpdatedAt: nextUpdatedAt,
    sourceMode: "MOCK",
  });

  const snsDecision = payload.reset
    ? {
        triggered: false,
        reason:
          "Simulation reset to scheduled baseline; alert deduplication state cleared.",
      }
    : shouldTriggerSnsAlert({
        prevRiskState,
        nextRiskState: evaluated.riskState,
        prevRecommendations: prevRecs,
        nextRecommendations: evaluated.recommendedNextTrains,
      });

  evaluated.lastAlertState = payload.reset
    ? evaluated.riskState
    : snsDecision.triggered
    ? evaluated.riskState
    : current.lastAlertState ?? evaluated.riskState;

  const map = readTripsMap();
  map[tripId] = evaluated;
  writeTripsMap(map);

  const parts: string[] = [];
  if (payload.reset) parts.push("reset=true");
  if (typeof payload.delayMins === "number")
    parts.push(`delayMins=${payload.delayMins}`);
  if (typeof payload.forceStaleMinutes === "number")
    parts.push(`forceStaleMinutes=${payload.forceStaleMinutes}`);
  if (typeof payload.platformChange === "string")
    parts.push(`platformChange="${payload.platformChange}"`);
  if (parts.length === 0) parts.push("heartbeat=evaluate");

  const logEntry: AlertLogEntry = {
    id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actionLabel,
    payloadSummary: parts.join(", "),
    prevRiskState,
    nextRiskState: evaluated.riskState,
    prevRiskScore,
    nextRiskScore: evaluated.riskScore,
    snsStatus: payload.reset
      ? "INFO"
      : snsDecision.triggered
      ? "TRIGGERED"
      : "SUPPRESSED",
    snsReason: snsDecision.reason,
    recipientSummary: `${evaluated.userEmail} / ${evaluated.userPhone}`,
    mode: "MOCK",
  };

  appendStoredLog(tripId, logEntry);
  return { trip: evaluated, logEntry };
}
