"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Ambulance,
  CheckSquare,
  Clock,
  Cpu,
  Gauge,
  Hospital as HospitalIcon,
  MapPin,
  MessageSquareQuote,
  Radio,
  Square,
  Stethoscope,
  Volume2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDistance, haversineKm } from "@/lib/geo";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  type ActiveHelper,
  type Hospital,
  type Incident,
} from "@/lib/supabase";

const IncidentMap = dynamic(() => import("@/components/IncidentMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-72 w-full items-center justify-center rounded-[6px] border border-[#293548] bg-[#070B16] text-xs text-[#94A3B8]">
      Loading Interactive Trauma Corridor Map...
    </div>
  ),
});

const GEAR_CHECKLIST_ITEMS: Record<string, string> = {
  "CT Scan": "Clear CT Scan Bay & alert radiology technician",
  "Neuro ICU": "Reserve Neuro ICU bed & notify on-call neurosurgeon",
  "O-Negative Blood": "Stage O-Negative packed RBC units in Trauma Bay",
};

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }) + " IST";
}

function speakBriefing(incident: Incident, matchedDistance: string | null) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }
  window.speechSynthesis.cancel();
  const ambulances = incident.ambulances_dispatched ?? 1;
  const consciousness = incident.consciousness ?? "Evaluating";
  const injuries = (incident.suspected_injuries ?? []).join(", ");
  const hospital = incident.assigned_hospital_name ?? "nearest trauma center";
  const distText = matchedDistance ? `, ${matchedDistance} away` : "";

  const briefing =
    `Emergency dispatch ${incident.id}. ` +
    `${ambulances} ambulance${ambulances > 1 ? "s" : ""} dispatched. ` +
    `Patient consciousness: ${consciousness}. ` +
    `Severity ${incident.severity_score} out of 10. ` +
    (injuries ? `Suspected injuries: ${injuries}. ` : "") +
    `Destination: ${hospital}${distText}.`;

  const utterance = new SpeechSynthesisUtterance(briefing);
  utterance.rate = 1.0;
  window.speechSynthesis.speak(utterance);
}

export default function CommandPage() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [helpers, setHelpers] = useState<ActiveHelper[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [realtimeStatus, setRealtimeStatus] = useState<
    "connecting" | "live" | "unconfigured" | "error"
  >(isSupabaseConfigured() ? "connecting" : "unconfigured");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hospitalByName = useMemo(() => {
    const map = new Map<string, Hospital>();
    for (const h of hospitals) {
      map.set(h.name, h);
    }
    return map;
  }, [hospitals]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      setRealtimeStatus("unconfigured");
      return;
    }

    let cancelled = false;

    async function loadInitialData() {
      if (!supabase) return;
      const [incidentsRes, hospitalsRes, helpersRes] = await Promise.all([
        supabase
          .from("incidents")
          .select("*")
          .order("created_at", { ascending: false }),
        supabase.from("hospitals").select("*"),
        supabase.from("active_helpers").select("*"),
      ]);

      if (cancelled) return;

      if (incidentsRes.error) {
        setErrorMessage(incidentsRes.error.message);
        setRealtimeStatus("error");
      } else if (incidentsRes.data) {
        setIncidents(incidentsRes.data as Incident[]);
      }

      if (hospitalsRes.data) {
        setHospitals(hospitalsRes.data as Hospital[]);
      }
      if (helpersRes.data) {
        setHelpers(helpersRes.data as ActiveHelper[]);
      }
      setLoading(false);
    }

    void loadInitialData();

    const channel = supabase
      .channel("incidents-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "incidents" },
        (payload) => {
          const incoming = payload.new as Incident;
          setIncidents((prev) => {
            if (prev.some((item) => item.id === incoming.id)) {
              return prev;
            }
            return [incoming, ...prev];
          });
          setSelectedId(incoming.id);
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "incidents" },
        (payload) => {
          const updated = payload.new as Incident;
          setIncidents((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item))
          );
        }
      )
      .subscribe((status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("live");
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeStatus("error");
        }
      });

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, []);

  const activeIncident = useMemo(() => {
    if (incidents.length === 0) return null;
    if (selectedId) {
      const found = incidents.find((i) => i.id === selectedId);
      if (found) return found;
    }
    return incidents[0];
  }, [incidents, selectedId]);

  const toggleChecklistItem = (incidentId: string, label: string) => {
    const key = `${incidentId}::${label}`;
    setCheckedItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-[family-name:var(--font-space-grotesk)] text-2xl font-bold tracking-tight text-[#F1F5F9] sm:text-[28px]">
            Hospital &amp; Ambulance Trauma Command
          </h1>
          <p className="text-sm text-[#94A3B8]">
            Live SOS incident feed, kinematics injury inference,
            capability-matched hospital routing, and ER pre-arrival prep.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {realtimeStatus === "live" && (
            <Badge variant="success" className="gap-1.5">
              <Radio className="h-3 w-3 animate-pulse" />
              REALTIME LIVE
            </Badge>
          )}
          {realtimeStatus === "connecting" && (
            <Badge variant="warning">CONNECTING...</Badge>
          )}
          {realtimeStatus === "unconfigured" && (
            <Badge variant="warning">SUPABASE NOT CONFIGURED</Badge>
          )}
          {realtimeStatus === "error" && (
            <Badge variant="critical">SYNC ERROR</Badge>
          )}
          {activeIncident && (
            <Button
              variant="secondary"
              onClick={() => {
                const matched = activeIncident.assigned_hospital_name
                  ? hospitalByName.get(activeIncident.assigned_hospital_name)
                  : undefined;
                const dist = matched
                  ? formatDistance(
                      haversineKm(
                        activeIncident.lat,
                        activeIncident.lng,
                        matched.lat,
                        matched.lng
                      )
                    )
                  : null;
                speakBriefing(activeIncident, dist);
              }}
            >
              <Volume2 className="h-4 w-4" />
              Read Ambulance Briefing Aloud
            </Button>
          )}
        </div>
      </section>

      {realtimeStatus === "unconfigured" && (
        <Card className="border-[#F59E0B]/50 bg-[#1E293B]">
          <CardContent className="p-4 text-sm text-[#F1F5F9]">
            Add{" "}
            <span className="font-[family-name:var(--font-jetbrains-mono)] text-[#22D3EE]">
              NEXT_PUBLIC_SUPABASE_URL
            </span>{" "}
            and{" "}
            <span className="font-[family-name:var(--font-jetbrains-mono)] text-[#22D3EE]">
              NEXT_PUBLIC_SUPABASE_ANON_KEY
            </span>{" "}
            to{" "}
            <span className="font-[family-name:var(--font-jetbrains-mono)]">
              /frontend/.env.local
            </span>{" "}
            to enable live incident sync.
          </CardContent>
        </Card>
      )}

      {errorMessage && (
        <Card className="border-[#E11D48] bg-[#4C0519]/40">
          <CardContent className="p-4 text-sm text-[#FFE4E6]">
            Supabase query error:{" "}
            <span className="font-[family-name:var(--font-jetbrains-mono)]">
              {errorMessage}
            </span>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Live SOS Incident Feed (4 cols) */}
        <section
          aria-labelledby="feed-heading"
          className="flex flex-col gap-4 rounded-[8px] border border-[#293548] bg-[#162032] p-4 lg:col-span-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="feed-heading"
              className="font-[family-name:var(--font-space-grotesk)] text-lg font-semibold text-[#F1F5F9]"
            >
              Live SOS Incident Feed
            </h2>
            <Badge variant="critical" className="font-mono">
              {incidents.length} ACTIVE
            </Badge>
          </div>

          {loading ? (
            <div className="rounded-[6px] border border-[#293548] bg-[#111827] p-6 text-center text-xs text-[#94A3B8]">
              Loading active SOS incidents...
            </div>
          ) : incidents.length === 0 ? (
            <div className="rounded-[6px] border border-dashed border-[#293548] bg-[#111827] p-8 text-center">
              <Activity className="mx-auto mb-2 h-7 w-7 text-[#475569]" />
              <p className="text-sm font-medium text-[#F1F5F9]">
                No active SOS incidents
              </p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Trigger a crash simulation from{" "}
                <span className="text-[#22D3EE]">Sentinel</span> to see live
                alerts appear here.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {incidents.map((incident) => {
                const isSelected = activeIncident?.id === incident.id;
                const ambulances = incident.ambulances_dispatched ?? 1;
                const consciousness = incident.consciousness ?? "Evaluating";
                const sevVariant =
                  incident.severity_score >= 8
                    ? "critical"
                    : incident.severity_score >= 5
                      ? "warning"
                      : "neutral";

                return (
                  <button
                    key={incident.id}
                    type="button"
                    onClick={() => setSelectedId(incident.id)}
                    className={`flex w-full flex-col gap-1.5 rounded-[8px] border p-3.5 text-left transition-colors duration-100 cursor-pointer ${
                      isSelected
                        ? "border-[#FB7185] bg-[#1E293B]"
                        : "border-[#293548] bg-[#111827] hover:bg-[#1E293B]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="font-[family-name:var(--font-jetbrains-mono)] text-sm font-semibold tabular-nums text-[#F1F5F9]">
                        {incident.id}
                      </span>
                      <Badge variant={sevVariant}>
                        SEV {incident.severity_score}/10
                      </Badge>
                    </div>
                    <div className="flex w-full items-center justify-between gap-2 text-xs">
                      <span
                        className={
                          consciousness === "Unresponsive"
                            ? "font-semibold text-[#FB7185]"
                            : "font-semibold text-[#22D3EE]"
                        }
                      >
                        {consciousness}
                      </span>
                      <span className="font-[family-name:var(--font-jetbrains-mono)] tabular-nums text-[#94A3B8]">
                        {formatTimestamp(incident.created_at)}
                      </span>
                    </div>
                    <span className="text-xs text-[#94A3B8]">
                      {ambulances} Ambulance{ambulances > 1 ? "s" : ""} Dispatched
                      · {incident.assigned_hospital_name ?? "Routing..."}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Corridor Map & Incident Intelligence (8 cols) */}
        <div className="flex flex-col gap-5 lg:col-span-8">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
              <CardTitle className="flex items-center gap-2 text-lg">
                <MapPin className="h-4 w-4 text-[#22D3EE]" />
                Interactive Trauma Corridor Map
              </CardTitle>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#94A3B8]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#E11D48]" />
                  Crash Pin
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#10B981]" />
                  Matched Trauma Hub
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#71717A]" />
                  Bypassed Clinic
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                  Good Samaritan
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <IncidentMap
                mode="command"
                incident={activeIncident}
                hospitals={hospitals}
                helpers={helpers.filter((h) => h.status !== "STANDBY")}
              />
            </CardContent>
          </Card>

          {/* Active SOS Cards */}
          {incidents.map((incident) => {
            const matchedHospital = incident.assigned_hospital_name
              ? hospitalByName.get(incident.assigned_hospital_name)
              : undefined;
            const matchedDistance = matchedHospital
              ? formatDistance(
                  haversineKm(
                    incident.lat,
                    incident.lng,
                    matchedHospital.lat,
                    matchedHospital.lng
                  )
                )
              : null;

            const injuries = incident.suspected_injuries ?? [];
            const requiredGear = incident.required_gear ?? [];
            const bypassed = incident.bypassed_hospitals ?? [];
            const ambulances = incident.ambulances_dispatched ?? 1;
            const consciousness = incident.consciousness ?? "Evaluating";
            const checklist =
              incident.er_checklist && incident.er_checklist.length > 0
                ? incident.er_checklist
                : requiredGear.map(
                    (gear) =>
                      GEAR_CHECKLIST_ITEMS[gear] ??
                      `Prepare ${gear} capability`
                  );

            const consciousnessVariant =
              consciousness === "Unresponsive"
                ? "critical"
                : consciousness === "Drowsy"
                  ? "warning"
                  : consciousness === "Alert"
                    ? "success"
                    : "neutral";

            const firstBypassedName =
              bypassed.length > 0
                ? bypassed[0].split("—")[0].trim()
                : null;

            return (
              <Card
                key={incident.id}
                className={
                  activeIncident?.id === incident.id
                    ? "border-[#FB7185]"
                    : "border-[#293548]"
                }
              >
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertOctagon className="h-4 w-4 text-[#FB7185]" />
                      <CardTitle className="font-[family-name:var(--font-jetbrains-mono)] text-base">
                        {incident.id}
                      </CardTitle>
                      <Badge variant={consciousnessVariant}>
                        {consciousness}
                      </Badge>
                      {incident.triage_engine_used && (
                        <Badge variant="cyan" className="font-mono">
                          <Cpu className="mr-1 h-3 w-3" />
                          {incident.triage_engine_used}
                        </Badge>
                      )}
                    </div>
                    <p className="flex items-center gap-1.5 font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-[#94A3B8]">
                      <Clock className="h-3.5 w-3.5" />
                      {formatTimestamp(incident.created_at)}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <Badge variant="critical">{incident.status}</Badge>
                    <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-[#94A3B8]">
                      Severity {incident.severity_score}/10
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 text-sm">
                  {/* Prominent Hospital Dispatch Callout */}
                  <div className="rounded-[6px] border border-[#22D3EE]/40 bg-[#0E7490]/20 p-3.5 text-xs leading-relaxed text-[#F1F5F9]">
                    <div className="flex items-start gap-2.5">
                      <HospitalIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#22D3EE]" />
                      <p>
                        Dispatching ambulance from{" "}
                        <span className="font-bold text-[#22D3EE]">
                          {incident.assigned_hospital_name ??
                            "Nearest Trauma Center"}
                        </span>
                        {matchedDistance ? ` (${matchedDistance})` : ""} (
                        {requiredGear.length > 0
                          ? requiredGear.join(" & ")
                          : "Trauma Capabilities"}{" "}
                        verified)
                        {firstBypassedName
                          ? ` — bypassed ${firstBypassedName} due to missing equipment.`
                          : "."}
                      </p>
                    </div>
                  </div>

                  {incident.bystander_transcript && (
                    <div className="rounded-[6px] border border-[#38BDF8]/30 bg-[#111827] p-3 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-[#38BDF8]">
                        <MessageSquareQuote className="h-3.5 w-3.5" />
                        Bystander Voice Transcript
                      </p>
                      <p className="mt-1 italic leading-relaxed text-[#F1F5F9]">
                        &ldquo;{incident.bystander_transcript}&rdquo;
                      </p>
                    </div>
                  )}

                  {incident.kinematics_inference && (
                    <div className="rounded-[6px] border border-[#E11D48]/30 bg-[#111827] p-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FB7185]">
                        <Stethoscope className="h-3.5 w-3.5" />
                        ATLS Crash Physics Inference
                      </p>
                      <p className="mt-1 text-sm font-medium text-[#F1F5F9]">
                        {incident.kinematics_inference}
                      </p>
                      {injuries.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {injuries.map((injury) => (
                            <Badge key={injury} variant="critical">
                              {injury}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="rounded-[6px] border border-[#293548] bg-[#111827] p-3">
                      <p className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
                        <Gauge className="h-3.5 w-3.5 text-[#FB7185]" />
                        Impact Telemetry
                      </p>
                      <p className="mt-1 font-[family-name:var(--font-space-grotesk)] text-base font-bold tabular-nums text-[#F1F5F9]">
                        {incident.peak_g_force.toFixed(1)}G ·{" "}
                        {incident.pre_crash_kmh.toFixed(0)} km/h
                      </p>
                      <p className="font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-[#94A3B8]">
                        Tilt {incident.tilt_deg.toFixed(1)}°
                      </p>
                    </div>

                    <div className="rounded-[6px] border border-[#293548] bg-[#111827] p-3">
                      <p className="flex items-center gap-1.5 text-xs text-[#94A3B8]">
                        <MapPin className="h-3.5 w-3.5 text-[#22D3EE]" />
                        GPS &amp; Fleet Allocation
                      </p>
                      <p className="mt-1 font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold tabular-nums text-[#F1F5F9]">
                        {incident.lat.toFixed(4)}° N,{" "}
                        {incident.lng.toFixed(4)}° E
                      </p>
                      <p className="mt-1 flex items-center gap-1 text-xs font-bold uppercase text-[#10B981]">
                        <Ambulance className="h-3.5 w-3.5" />
                        {ambulances} AMBULANCE{ambulances > 1 ? "S" : ""}{" "}
                        DISPATCHED
                      </p>
                    </div>
                  </div>

                  {bypassed.length > 0 && (
                    <div className="rounded-[6px] border border-[#F59E0B]/40 bg-[#111827] p-3 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-[#F59E0B]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Why Closer Clinics Were Bypassed
                      </p>
                      <ul className="mt-1.5 space-y-1 text-[#F1F5F9]/90">
                        {bypassed.map((entry) => (
                          <li key={entry} className="leading-relaxed">
                            • {entry}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {checklist.length > 0 && (
                    <div className="rounded-[6px] border border-[#293548] bg-[#111827] p-3 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-[#F1F5F9]">
                        <CheckSquare className="h-3.5 w-3.5 text-[#10B981]" />
                        Interactive ER Pre-Arrival Checklist
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {checklist.map((item) => {
                          const isChecked =
                            checkedItems[`${incident.id}::${item}`] ?? false;
                          return (
                            <li key={item}>
                              <button
                                type="button"
                                onClick={() =>
                                  toggleChecklistItem(incident.id, item)
                                }
                                className="flex w-full items-center gap-2 rounded-[4px] px-1.5 py-1 text-left transition-colors hover:bg-[#1E293B] cursor-pointer"
                              >
                                {isChecked ? (
                                  <CheckSquare className="h-4 w-4 shrink-0 text-[#10B981]" />
                                ) : (
                                  <Square className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                                )}
                                <span
                                  className={
                                    isChecked
                                      ? "line-through text-[#94A3B8]"
                                      : "text-[#F1F5F9]"
                                  }
                                >
                                  {item}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={() => speakBriefing(incident, matchedDistance)}
                  >
                    <Volume2 className="h-4 w-4" />
                    Read Ambulance Briefing Aloud
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
