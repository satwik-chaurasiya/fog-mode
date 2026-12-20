import {
  AlertLogEntry,
  BackupTrain,
  CreateTripPayload,
  DataSourcePreference,
  LuggageLevel,
  RiskState,
  SimulatePayload,
  StationSize,
  TripData,
  TripRouteMeta,
} from "@/types/trip";
import {
  addMinutesIso,
  computeRiskAssessment,
  computeTransferBreakdown,
  diffMinutes,
  normalizePlatform,
  shouldTriggerSnsAlert,
} from "@/lib/riskEngine";
import {
  appendStoredLog,
  getMockTrip,
  getRouteMeta,
  getStoredLogs,
  saveRouteMeta,
  setStoredLogs,
  createMockTrip,
  simulateMockTrip,
} from "@/lib/mockStore";

const DATA_SOURCE_KEY = "fogmode_data_source_pref_v1";
const DATA_SOURCE_EVENT = "fogmode-data-source-change";

export function getConfiguredApiUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");
}

export function getDataSourcePreference(): DataSourcePreference {
  if (typeof window === "undefined") {
    return getConfiguredApiUrl() ? "live" : "mock";
  }
  const stored = window.localStorage.getItem(DATA_SOURCE_KEY);
  if (stored === "mock" || stored === "live") {
    return stored;
  }
  return getConfiguredApiUrl() ? "live" : "mock";
}

export function setDataSourcePreference(pref: "mock" | "live"): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(DATA_SOURCE_KEY, pref);
  window.dispatchEvent(new Event(DATA_SOURCE_EVENT));
}

export function subscribeDataSourcePreference(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(DATA_SOURCE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(DATA_SOURCE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function shouldUseMockEngine(): boolean {
  const apiUrl = getConfiguredApiUrl();
  if (!apiUrl) return true;
  return getDataSourcePreference() === "mock";
}

function normalizeBackupTrain(item: unknown, idx: number): BackupTrain {
  if (typeof item === "string") {
    return {
      trainNo: item,
      trainName: `Backup Service ${item}`,
      departureTime: new Date().toISOString(),
      estimatedArrivalDest: "",
      platform: "TBD",
      headwayMins: (idx + 1) * 35,
      reliabilityTag: "Recommended Alternative",
      seatsStatus: "Check Availability",
      viable: true,
    };
  }

  const obj = (item ?? {}) as Record<string, unknown>;
  return {
    trainNo: String(obj.trainNo ?? obj.trainNumber ?? `ALT-${idx + 1}`),
    trainName: String(
      obj.trainName ?? obj.name ?? `Backup Service ${obj.trainNo ?? idx + 1}`
    ),
    departureTime: String(
      obj.departureTime ?? obj.scheduledDeparture ?? obj.departure ?? ""
    ),
    estimatedArrivalDest: String(obj.estimatedArrivalDest ?? obj.arrival ?? ""),
    platform: String(obj.platform ?? "TBD"),
    headwayMins: Number(obj.headwayMins ?? (idx + 1) * 35),
    reliabilityTag: String(obj.reliabilityTag ?? "Viable Alternative"),
    seatsStatus: String(obj.seatsStatus ?? obj.availability ?? "Available"),
    viable: obj.viable !== false,
  };
}

function normalizeApiTrip(
  raw: Record<string, unknown>,
  tripIdFallback?: string
): TripData {
  const tripId = String(raw.tripId ?? raw.id ?? tripIdFallback ?? "UNKNOWN");
  const leg1Raw = (raw.leg1 ?? {}) as Record<string, unknown>;
  const leg2Raw = (raw.leg2 ?? {}) as Record<string, unknown>;

  const stationSize = (raw.stationSize as StationSize) ?? "major";
  const luggageLevel = (raw.luggageLevel as LuggageLevel) ?? "light";

  const scheduledArrival = String(
    leg1Raw.scheduledArrival ?? new Date().toISOString()
  );
  const delayMins = Number(leg1Raw.delayMins ?? raw.delayMins ?? 0);
  const estimatedArrival = String(
    leg1Raw.estimatedArrival ?? addMinutesIso(scheduledArrival, delayMins)
  );
  const scheduledDeparture = String(
    leg2Raw.scheduledDeparture ?? addMinutesIso(scheduledArrival, 45)
  );

  const leg1Platform = normalizePlatform(String(leg1Raw.platform ?? "1"));
  const leg2Platform = normalizePlatform(String(leg2Raw.platform ?? "1"));

  const lastUpdatedAt = String(
    raw.lastUpdatedAt ?? raw.updatedAt ?? new Date().toISOString()
  );
  const explicitAge =
    typeof raw.lastUpdateAgeMins === "number"
      ? raw.lastUpdateAgeMins
      : typeof raw.stalenessMinutes === "number"
      ? raw.stalenessMinutes
      : undefined;

  const computedAge =
    explicitAge ??
    Math.max(
      0,
      Math.round((Date.now() - new Date(lastUpdatedAt).getTime()) / 60_000)
    );

  const { breakdown, dataFreshness: computedFreshness } =
    computeTransferBreakdown({
      stationSize,
      luggageLevel,
      leg1Platform,
      leg2Platform,
      lastUpdateAgeMins: computedAge,
    });

  const dataFreshness =
    raw.dataFreshness === "STALE" || raw.dataFreshness === "LIVE"
      ? raw.dataFreshness
      : computedFreshness;

  const requiredTransferMins = Number(
    raw.requiredTransferMins ?? breakdown.totalRequiredMins
  );
  const inferredStaleness = Math.max(
    breakdown.stalenessPenaltyMins,
    Number(
      (
        requiredTransferMins -
        (breakdown.baseStationMins +
          breakdown.platformPenaltyMins +
          breakdown.luggagePenaltyMins)
      ).toFixed(1)
    )
  );

  const availableBufferMins = Number(
    raw.availableBufferMins ??
      diffMinutes(scheduledDeparture, estimatedArrival)
  );

  const computedRisk = computeRiskAssessment(
    availableBufferMins,
    requiredTransferMins
  );
  const riskScore =
    typeof raw.riskScore === "number" ? raw.riskScore : computedRisk.riskScore;
  const riskState =
    (raw.riskState as RiskState) ?? computedRisk.riskState;

  const rawRecs = Array.isArray(raw.recommendedNextTrains)
    ? raw.recommendedNextTrains
    : [];
  const recommendedNextTrains = rawRecs.map(normalizeBackupTrain);

  const storedMeta = getRouteMeta(tripId);
  const routeMeta: TripRouteMeta = storedMeta ?? {
    originStation: String(raw.originStation ?? "Origin Station"),
    transferStation: String(raw.transferStation ?? "Transfer Hub"),
    destinationStation: String(raw.destinationStation ?? "Destination"),
    leg1Name: `Train ${String(leg1Raw.trainNo ?? "")}`,
    leg2Name: `Train ${String(leg2Raw.trainNo ?? "")}`,
  };

  return {
    tripId,
    userEmail: String(raw.userEmail ?? ""),
    userPhone: String(raw.userPhone ?? ""),
    stationSize,
    luggageLevel,
    leg1: {
      trainNo: String(leg1Raw.trainNo ?? ""),
      scheduledArrival,
      estimatedArrival,
      delayMins,
      platform: leg1Platform,
      originalPlatform: normalizePlatform(
        String(leg1Raw.originalPlatform ?? leg1Platform)
      ),
    },
    leg2: {
      trainNo: String(leg2Raw.trainNo ?? ""),
      scheduledDeparture,
      platform: leg2Platform,
    },
    riskScore,
    riskState,
    dataFreshness,
    lastUpdateAgeMins:
      dataFreshness === "STALE" ? Math.max(computedAge, 16) : computedAge,
    lastUpdatedAt,
    requiredTransferMins,
    availableBufferMins,
    recommendedNextTrains,
    breakdown: {
      ...breakdown,
      stalenessPenaltyMins: inferredStaleness,
      totalRequiredMins: requiredTransferMins,
    },
    routeMeta,
    lastAlertState: raw.lastAlertState as RiskState | undefined,
    sourceMode: "LIVE_API",
  };
}

function buildApiHeaders(
  token?: string | null,
  withJsonBody = false
): HeadersInit {
  return {
    ...(withJsonBody ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function createTrip(
  payload: CreateTripPayload,
  routeMeta?: TripRouteMeta,
  token?: string | null
): Promise<TripData> {
  if (shouldUseMockEngine()) {
    return createMockTrip(payload, routeMeta);
  }

  const apiUrl = getConfiguredApiUrl();
  const res = await fetch(`${apiUrl}/trips`, {
    method: "POST",
    credentials: "same-origin",
    headers: buildApiHeaders(token, true),
    body: JSON.stringify({
      ...payload,
      ...(routeMeta
        ? {
            station: routeMeta.transferStation,
            originStation: routeMeta.originStation,
            transferStation: routeMeta.transferStation,
            destinationStation: routeMeta.destinationStation,
            leg1Name: routeMeta.leg1Name,
            leg2Name: routeMeta.leg2Name,
          }
        : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`POST /trips failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as Record<string, unknown>;
  const tripId = String(
    data.tripId ?? (data.trip as Record<string, unknown> | undefined)?.tripId ?? ""
  );
  if (routeMeta && tripId) {
    saveRouteMeta(tripId, routeMeta);
  }

  const rawTrip =
    (data.trip as Record<string, unknown> | undefined) ?? data;
  const normalized = normalizeApiTrip(rawTrip, tripId);

  if (Array.isArray(data.alertLogs)) {
    setStoredLogs(normalized.tripId, data.alertLogs as AlertLogEntry[]);
  } else {
    appendStoredLog(normalized.tripId, {
      id: `api-init-${Date.now()}`,
      timestamp: new Date().toISOString(),
      actionLabel: "Trip Registered on Vercel Backend",
      payloadSummary: `${normalized.leg1.trainNo} → ${normalized.leg2.trainNo}`,
      prevRiskState: normalized.riskState,
      nextRiskState: normalized.riskState,
      prevRiskScore: normalized.riskScore,
      nextRiskScore: normalized.riskScore,
      snsStatus: "INFO",
      snsReason: `Stored in Upstash Redis (${normalized.tripId}). Vercel Schedule monitor active.`,
      recipientSummary: `${normalized.userEmail} / ${normalized.userPhone}`,
      mode: "LIVE_API",
    });
  }

  return normalized;
}

export async function fetchTrip(
  tripId: string,
  token?: string | null
): Promise<TripData> {
  if (shouldUseMockEngine()) {
    return getMockTrip(tripId);
  }

  const apiUrl = getConfiguredApiUrl();
  const res = await fetch(`${apiUrl}/trips/${encodeURIComponent(tripId)}`, {
    cache: "no-store",
    credentials: "same-origin",
    headers: buildApiHeaders(token),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`GET /trips/${tripId} failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as Record<string, unknown>;
  if (Array.isArray(data.alertLogs)) {
    setStoredLogs(tripId, data.alertLogs as AlertLogEntry[]);
  }
  const rawTrip = (data.trip as Record<string, unknown> | undefined) ?? data;
  return normalizeApiTrip(rawTrip, tripId);
}

export async function simulateTripEvent(
  tripId: string,
  payload: SimulatePayload,
  actionLabel: string,
  previousTrip?: TripData,
  token?: string | null
): Promise<{ trip: TripData; logEntry: AlertLogEntry }> {
  if (shouldUseMockEngine()) {
    return simulateMockTrip(tripId, payload, actionLabel);
  }

  const apiUrl = getConfiguredApiUrl();
  const bodyToSend = payload.reset
    ? { reset: true, actionLabel }
    : { ...payload, actionLabel };

  const res = await fetch(
    `${apiUrl}/trips/${encodeURIComponent(tripId)}/simulate`,
    {
      method: "POST",
      credentials: "same-origin",
      headers: buildApiHeaders(token, true),
      body: JSON.stringify(bodyToSend),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(
      `POST /trips/${tripId}/simulate failed (${res.status}): ${errText}`
    );
  }

  const data = (await res.json()) as Record<string, unknown>;
  const rawTrip = (data.trip as Record<string, unknown> | undefined) ?? data;

  // Some backends return only simulation metadata on POST /simulate and expect GET /trips/{id}
  const hasCoreTripFields =
    typeof rawTrip.riskScore === "number" ||
    typeof rawTrip.riskState === "string";
  const nextTrip = hasCoreTripFields
    ? normalizeApiTrip(rawTrip, tripId)
    : await fetchTrip(tripId, token);

  if (Array.isArray(data.alertLogs) && data.alertLogs.length > 0) {
    const synced = setStoredLogs(tripId, data.alertLogs as AlertLogEntry[]);
    return { trip: nextTrip, logEntry: synced[0] };
  }

  const prevState = previousTrip?.riskState ?? nextTrip.riskState;
  const prevScore = previousTrip?.riskScore ?? nextTrip.riskScore;
  const prevRecs = previousTrip?.recommendedNextTrains ?? [];

  const explicitTriggered =
    typeof data.alertSent === "boolean"
      ? data.alertSent
      : typeof data.snsTriggered === "boolean"
      ? data.snsTriggered
      : typeof data.alertDispatched === "boolean"
      ? data.alertDispatched
      : typeof data.deduplicated === "boolean"
      ? !data.deduplicated
      : undefined;

  const fallbackDecision = shouldTriggerSnsAlert({
    prevRiskState: prevState,
    nextRiskState: nextTrip.riskState,
    prevRecommendations: prevRecs,
    nextRecommendations: nextTrip.recommendedNextTrains,
  });

  const triggered = explicitTriggered ?? fallbackDecision.triggered;
  const reason =
    typeof data.alertReason === "string"
      ? data.alertReason
      : typeof data.message === "string" && data.message.length > 0
      ? data.message
      : fallbackDecision.reason;

  const parts: string[] = [];
  if (typeof payload.delayMins === "number")
    parts.push(`delayMins=${payload.delayMins}`);
  if (typeof payload.forceStaleMinutes === "number")
    parts.push(`forceStaleMinutes=${payload.forceStaleMinutes}`);
  if (typeof payload.platformChange === "string")
    parts.push(`platformChange="${payload.platformChange}"`);
  if (payload.reset) parts.push("reset=baseline");

  const logEntry: AlertLogEntry = {
    id: `api-sim-${Date.now()}`,
    timestamp: new Date().toISOString(),
    actionLabel,
    payloadSummary: parts.join(", "),
    prevRiskState: prevState,
    nextRiskState: nextTrip.riskState,
    prevRiskScore: prevScore,
    nextRiskScore: nextTrip.riskScore,
    snsStatus: payload.reset ? "INFO" : triggered ? "TRIGGERED" : "SUPPRESSED",
    snsReason: reason,
    recipientSummary: `${nextTrip.userEmail} / ${nextTrip.userPhone}`,
    mode: "LIVE_API",
  };

  appendStoredLog(tripId, logEntry);
  return { trip: nextTrip, logEntry };
}

export function getTripLogs(tripId: string): AlertLogEntry[] {
  return getStoredLogs(tripId);
}
