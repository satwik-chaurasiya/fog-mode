import {
  BackupTrain,
  CreateTripPayload,
  DataFreshness,
  LuggageLevel,
  RiskState,
  StationSize,
  TransferBreakdown,
  TripData,
  TripRouteMeta,
} from "@/types/trip";

export const BASE_STATION_MINS: Record<StationSize, number> = {
  small: 5,
  medium: 10,
  major: 15,
};

export const LUGGAGE_PENALTY_MINS: Record<LuggageLevel, number> = {
  light: 0,
  heavy: 5,
  assisted: 10,
};

export const RISK_SEVERITY: Record<RiskState, number> = {
  SAFE: 0,
  WATCH: 1,
  AT_RISK: 2,
  MISSED: 3,
};

export function normalizePlatform(platform: string): string {
  const cleaned = platform
    .trim()
    .toUpperCase()
    .replace(/^PLATFORMS?\s*/i, "")
    .replace(/^PF\s*/i, "")
    .replace(/^0+(?=\d)/, "");
  return cleaned || "1";
}

export function formatPlatformDisplay(platform: string): string {
  const normalized = normalizePlatform(platform);
  return `PF ${normalized}`;
}

export function parseFlexibleTimestamp(value: string): Date {
  const direct = new Date(value);
  if (!Number.isNaN(direct.getTime())) {
    return direct;
  }
  const hhmm = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (hhmm) {
    const now = new Date();
    now.setHours(Number(hhmm[1]), Number(hhmm[2]), 0, 0);
    return now;
  }
  return new Date();
}

export function addMinutesIso(isoOrTime: string, minutes: number): string {
  const base = parseFlexibleTimestamp(isoOrTime);
  return new Date(base.getTime() + minutes * 60_000).toISOString();
}

export function diffMinutes(laterIso: string, earlierIso: string): number {
  const later = parseFlexibleTimestamp(laterIso).getTime();
  const earlier = parseFlexibleTimestamp(earlierIso).getTime();
  return Math.round((later - earlier) / 60_000);
}

export function formatTimeShort(isoOrTime: string): string {
  const date = parseFlexibleTimestamp(isoOrTime);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDateTimeCompact(isoOrTime: string): string {
  const date = parseFlexibleTimestamp(isoOrTime);
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function computeTransferBreakdown(params: {
  stationSize: StationSize;
  luggageLevel: LuggageLevel;
  leg1Platform: string;
  leg2Platform: string;
  lastUpdateAgeMins: number;
}): {
  breakdown: TransferBreakdown;
  dataFreshness: DataFreshness;
} {
  const baseStationMins = BASE_STATION_MINS[params.stationSize] ?? 10;
  const platformPenaltyMins =
    normalizePlatform(params.leg1Platform) !==
    normalizePlatform(params.leg2Platform)
      ? 6
      : 0;
  const luggagePenaltyMins = LUGGAGE_PENALTY_MINS[params.luggageLevel] ?? 0;

  const isStale = params.lastUpdateAgeMins > 15;
  const stalenessPenaltyMins = isStale
    ? Number(((params.lastUpdateAgeMins - 15) * 0.5).toFixed(1))
    : 0;

  const totalRequiredMins = Number(
    (
      baseStationMins +
      platformPenaltyMins +
      luggagePenaltyMins +
      stalenessPenaltyMins
    ).toFixed(1)
  );

  return {
    breakdown: {
      baseStationMins,
      platformPenaltyMins,
      luggagePenaltyMins,
      stalenessPenaltyMins,
      totalRequiredMins,
    },
    dataFreshness: isStale ? "STALE" : "LIVE",
  };
}

export function computeRiskAssessment(
  availableBufferMins: number,
  requiredTransferMins: number
): { riskScore: number; riskState: RiskState } {
  const slack = availableBufferMins - requiredTransferMins;
  const clamp = (val: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Math.round(val)));

  if (availableBufferMins <= 0 || slack < -5) {
    const overshoot = slack < -5 ? Math.abs(slack + 5) : 5;
    return {
      riskState: "MISSED",
      riskScore: clamp(90 + overshoot * 1.1, 90, 100),
    };
  }

  if (slack < 5) {
    // slack in [-5, 5) maps to 89 -> 65
    const ratio = (5 - slack) / 10;
    return {
      riskState: "AT_RISK",
      riskScore: clamp(65 + ratio * 24, 65, 89),
    };
  }

  if (slack < 15) {
    // slack in [5, 15) maps to 64 -> 35
    const ratio = (15 - slack) / 10;
    return {
      riskState: "WATCH",
      riskScore: clamp(35 + ratio * 29, 35, 64),
    };
  }

  // slack >= 15 maps to 34 -> 6
  return {
    riskState: "SAFE",
    riskScore: clamp(34 - Math.min(28, (slack - 15) * 1.2), 6, 34),
  };
}

export function buildBackupTrains(params: {
  riskState: RiskState;
  leg1EstimatedArrival: string;
  leg2ScheduledDeparture: string;
  requiredTransferMins: number;
  routeMeta: TripRouteMeta;
  leg2TrainNo: string;
}): BackupTrain[] {
  if (params.riskState === "SAFE") {
    return [];
  }

  const earliestBoardableMs =
    parseFlexibleTimestamp(params.leg1EstimatedArrival).getTime() +
    params.requiredTransferMins * 60_000;

  const isKanpurVaranasiDemo =
    params.leg2TrainNo.trim() === "12560" ||
    params.routeMeta.transferStation.toLowerCase().includes("kanpur");

  const templates = isKanpurVaranasiDemo
    ? [
        {
          trainNo: "12582",
          trainName: "Banaras SF Express",
          offsetMins: 36,
          rideMins: 225,
          platform: "4",
          reliabilityTag: "High Fog Punctuality",
          seatsStatus: "18 Seats (3A)",
        },
        {
          trainNo: "22436",
          trainName: "Vande Bharat Express",
          offsetMins: 73,
          rideMins: 185,
          platform: "1",
          reliabilityTag: "Priority Fog Corridor",
          seatsStatus: "42 Chair Car",
        },
        {
          trainNo: "15003",
          trainName: "Chauri Chaura Express",
          offsetMins: 123,
          rideMins: 270,
          platform: "6",
          reliabilityTag: "High Capacity Backup",
          seatsStatus: "RAC-4 / Available",
        },
      ]
    : [
        {
          trainNo: "22418",
          trainName: `${params.routeMeta.destinationStation.split(" ")[0]} Intercity SF`,
          offsetMins: 35,
          rideMins: 210,
          platform: "4",
          reliabilityTag: "Next Viable Service",
          seatsStatus: "22 Seats (CC/3A)",
        },
        {
          trainNo: "12428",
          trainName: "Winter Express Special",
          offsetMins: 75,
          rideMins: 200,
          platform: "1",
          reliabilityTag: "Priority Corridor",
          seatsStatus: "36 Seats Available",
        },
        {
          trainNo: "15602",
          trainName: "Evening Corridor Link",
          offsetMins: 125,
          rideMins: 245,
          platform: "5",
          reliabilityTag: "Guaranteed Backup",
          seatsStatus: "Available",
        },
      ];

  return templates
    .map((tpl) => {
      const departureIso = addMinutesIso(
        params.leg2ScheduledDeparture,
        tpl.offsetMins
      );
      const arrivalIso = addMinutesIso(departureIso, tpl.rideMins);
      const depMs = new Date(departureIso).getTime();
      return {
        trainNo: tpl.trainNo,
        trainName: tpl.trainName,
        departureTime: departureIso,
        estimatedArrivalDest: arrivalIso,
        platform: tpl.platform,
        headwayMins: tpl.offsetMins,
        reliabilityTag: tpl.reliabilityTag,
        seatsStatus: tpl.seatsStatus,
        viable: depMs >= earliestBoardableMs,
      };
    })
    .filter((train) => train.viable);
}

export function evaluateTripState(
  trip: Omit<
    TripData,
    | "riskScore"
    | "riskState"
    | "dataFreshness"
    | "requiredTransferMins"
    | "availableBufferMins"
    | "recommendedNextTrains"
    | "breakdown"
  >
): TripData {
  const estimatedArrival = addMinutesIso(
    trip.leg1.scheduledArrival,
    trip.leg1.delayMins
  );
  const availableBufferMins = diffMinutes(
    trip.leg2.scheduledDeparture,
    estimatedArrival
  );

  const { breakdown, dataFreshness } = computeTransferBreakdown({
    stationSize: trip.stationSize,
    luggageLevel: trip.luggageLevel,
    leg1Platform: trip.leg1.platform,
    leg2Platform: trip.leg2.platform,
    lastUpdateAgeMins: trip.lastUpdateAgeMins,
  });

  const { riskScore, riskState } = computeRiskAssessment(
    availableBufferMins,
    breakdown.totalRequiredMins
  );

  const recommendedNextTrains = buildBackupTrains({
    riskState,
    leg1EstimatedArrival: estimatedArrival,
    leg2ScheduledDeparture: trip.leg2.scheduledDeparture,
    requiredTransferMins: breakdown.totalRequiredMins,
    routeMeta: trip.routeMeta,
    leg2TrainNo: trip.leg2.trainNo,
  });

  return {
    ...trip,
    leg1: {
      ...trip.leg1,
      estimatedArrival,
    },
    riskScore,
    riskState,
    dataFreshness,
    requiredTransferMins: breakdown.totalRequiredMins,
    availableBufferMins,
    recommendedNextTrains,
    breakdown,
  };
}

export function getDemoWinterTripDefaults(): {
  payload: CreateTripPayload;
  routeMeta: TripRouteMeta;
} {
  // Schedule tomorrow morning winter fog corridor: 06:15 arrival -> 07:02 departure (47m buffer)
  const baseDate = new Date();
  baseDate.setDate(baseDate.getDate() + 1);
  const arrivalDate = new Date(baseDate);
  arrivalDate.setHours(6, 15, 0, 0);
  const departureDate = new Date(baseDate);
  departureDate.setHours(7, 2, 0, 0);

  return {
    payload: {
      userEmail: "traveler@fogmode.in",
      userPhone: "+919876543210",
      leg1: {
        trainNo: "12302",
        scheduledArrival: arrivalDate.toISOString(),
        platform: "2",
      },
      leg2: {
        trainNo: "12560",
        scheduledDeparture: departureDate.toISOString(),
        platform: "2",
      },
      stationSize: "major",
      luggageLevel: "heavy",
    },
    routeMeta: {
      originStation: "New Delhi (NDLS)",
      transferStation: "Kanpur Central (CNB)",
      destinationStation: "Varanasi Jn (BSB)",
      leg1Name: "Howrah Rajdhani Exp",
      leg2Name: "Shiv Ganga Express",
    },
  };
}

export function didRecommendationsChange(
  prev: BackupTrain[],
  next: BackupTrain[]
): boolean {
  if (prev.length !== next.length) return true;
  const prevIds = prev.map((t) => t.trainNo).join(",");
  const nextIds = next.map((t) => t.trainNo).join(",");
  return prevIds !== nextIds;
}

export function shouldTriggerSnsAlert(params: {
  prevRiskState: RiskState;
  nextRiskState: RiskState;
  prevRecommendations: BackupTrain[];
  nextRecommendations: BackupTrain[];
}): { triggered: boolean; reason: string } {
  const prevSev = RISK_SEVERITY[params.prevRiskState];
  const nextSev = RISK_SEVERITY[params.nextRiskState];

  if (nextSev > prevSev) {
    return {
      triggered: true,
      reason: `Risk escalated (${params.prevRiskState} → ${params.nextRiskState}); AWS SNS dispatched alert with backup options.`,
    };
  }

  if (
    params.nextRiskState !== "SAFE" &&
    didRecommendationsChange(
      params.prevRecommendations,
      params.nextRecommendations
    )
  ) {
    return {
      triggered: true,
      reason: `Recommended backup trains updated (${params.nextRecommendations.length} viable); AWS SNS dispatched updated itinerary.`,
    };
  }

  return {
    triggered: false,
    reason: `Deduplicated: state remained ${params.nextRiskState} with identical backup trains — AWS SNS suppressed duplicate alert.`,
  };
}
