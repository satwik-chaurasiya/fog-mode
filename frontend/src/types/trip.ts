export type StationSize = "small" | "medium" | "major";

export type LuggageLevel = "light" | "heavy" | "assisted";

export type RiskState = "SAFE" | "WATCH" | "AT_RISK" | "MISSED";

export type DataFreshness = "LIVE" | "STALE";

export interface Leg1Info {
  trainNo: string;
  scheduledArrival: string;
  estimatedArrival: string;
  delayMins: number;
  platform: string;
  originalPlatform: string;
}

export interface Leg2Info {
  trainNo: string;
  scheduledDeparture: string;
  platform: string;
}

export interface BackupTrain {
  trainNo: string;
  trainName: string;
  departureTime: string;
  estimatedArrivalDest: string;
  platform: string;
  headwayMins: number;
  reliabilityTag: string;
  seatsStatus: string;
  viable: boolean;
}

export interface TransferBreakdown {
  baseStationMins: number;
  platformPenaltyMins: number;
  luggagePenaltyMins: number;
  stalenessPenaltyMins: number;
  totalRequiredMins: number;
}

export interface TripRouteMeta {
  originStation: string;
  transferStation: string;
  destinationStation: string;
  leg1Name: string;
  leg2Name: string;
}

export interface TripData {
  tripId: string;
  userEmail: string;
  userPhone: string;
  stationSize: StationSize;
  luggageLevel: LuggageLevel;
  leg1: Leg1Info;
  leg2: Leg2Info;
  riskScore: number;
  riskState: RiskState;
  dataFreshness: DataFreshness;
  lastUpdateAgeMins: number;
  lastUpdatedAt: string;
  requiredTransferMins: number;
  availableBufferMins: number;
  recommendedNextTrains: BackupTrain[];
  breakdown: TransferBreakdown;
  routeMeta: TripRouteMeta;
  lastAlertState?: RiskState;
  sourceMode: "MOCK" | "LIVE_API";
}

export interface CreateTripPayload {
  userEmail: string;
  userPhone: string;
  leg1: {
    trainNo: string;
    scheduledArrival: string;
    platform: string;
  };
  leg2: {
    trainNo: string;
    scheduledDeparture: string;
    platform: string;
  };
  stationSize: StationSize;
  luggageLevel: LuggageLevel;
}

export interface SimulatePayload {
  delayMins?: number;
  platformChange?: string;
  forceStaleMinutes?: number;
  reset?: boolean;
}

export interface AlertLogEntry {
  id: string;
  timestamp: string;
  actionLabel: string;
  payloadSummary: string;
  prevRiskState: RiskState;
  nextRiskState: RiskState;
  prevRiskScore: number;
  nextRiskScore: number;
  snsStatus: "TRIGGERED" | "SUPPRESSED" | "INFO";
  snsReason: string;
  recipientSummary: string;
  mode: "MOCK" | "LIVE_API";
}

export type DataSourcePreference = "auto" | "mock" | "live";
