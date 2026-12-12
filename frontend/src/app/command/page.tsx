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
    <div className="flex h-72 w-full items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-500">
      Loading Live Incident &amp; Trauma Corridor Map...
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
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  });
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Hospital &amp; Ambulance Command
          </h1>
          <p className="text-sm text-zinc-400">
            Dual-engine AI voice triage, capability matching &amp; ER
            pre-arrival readiness
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Badge variant="neutral" className="font-mono">
            {incidents.length} ACTIVE SOS
          </Badge>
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
        </div>
      </div>

      {realtimeStatus === "unconfigured" && (
        <Card className="border-amber-500/40 bg-amber-950/30">
          <CardContent className="p-4 text-sm text-amber-200">
            Add <span className="font-mono">NEXT_PUBLIC_SUPABASE_URL</span> and{" "}
            <span className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</span> to{" "}
            <span className="font-mono">/frontend/.env.local</span> to enable
            live incident sync.
          </CardContent>
        </Card>
      )}

      {errorMessage && (
        <Card className="border-red-500/40 bg-red-950/40">
          <CardContent className="p-4 text-sm text-red-200">
            Supabase query error:{" "}
            <span className="font-mono">{errorMessage}</span>
          </CardContent>
        </Card>
      )}

      <Card className="border-zinc-800 bg-zinc-900/90">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
          <CardTitle className="flex items-center gap-2 text-base text-white">
            <MapPin className="h-4 w-4 text-red-400" />
            Live Incident &amp; Trauma Corridor Map
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
              Active SOS
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
              Matched Hospital
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-500" />
              Bypassed Clinic
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              Good Samaritan
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <IncidentMap
            mode="command"
            incident={incidents[0] ?? null}
            hospitals={hospitals}
            helpers={helpers.filter((h) => h.status !== "STANDBY")}
          />
        </CardContent>
      </Card>

      {loading ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-8 text-center text-sm text-zinc-400">
          Loading active SOS incidents...
        </div>
      ) : incidents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-12 text-center">
          <Activity className="mx-auto mb-3 h-8 w-8 text-zinc-600" />
          <p className="text-base font-medium text-zinc-300">
            No active SOS incidents
          </p>
          <p className="mt-1 text-sm text-zinc-500">
            Trigger a crash simulation from the{" "}
            <span className="text-zinc-300">Sentinel</span> tab to see live
            alerts appear here.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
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

            return (
              <Card
                key={incident.id}
                className="border-red-500/40 bg-zinc-900 shadow-red-950/20"
              >
                <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertOctagon className="h-4 w-4 text-red-500" />
                      <CardTitle className="font-mono text-base text-white">
                        {incident.id}
                      </CardTitle>
                      <Badge variant={consciousnessVariant}>
                        {consciousness}
                      </Badge>
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-zinc-400">
                      <Clock className="h-3.5 w-3.5" />
                      {formatTimestamp(incident.created_at)}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <Badge variant="critical">{incident.status}</Badge>
                    <span className="font-mono text-xs text-zinc-400">
                      Severity {incident.severity_score}/10
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 text-sm">
                  {incident.triage_engine_used && (
                    <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                      <span className="flex items-center gap-1.5 text-zinc-400">
                        <Cpu className="h-3.5 w-3.5 text-sky-400" />
                        Triage Engine
                      </span>
                      <Badge variant="neutral" className="font-mono">
                        {incident.triage_engine_used}
                      </Badge>
                    </div>
                  )}

                  {incident.bystander_transcript && (
                    <div className="rounded-lg border border-sky-500/30 bg-sky-950/25 p-3 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-sky-300">
                        <MessageSquareQuote className="h-3.5 w-3.5" />
                        Bystander Voice Transcript
                      </p>
                      <p className="mt-1 italic leading-relaxed text-zinc-100">
                        &ldquo;{incident.bystander_transcript}&rdquo;
                      </p>
                    </div>
                  )}

                  {incident.kinematics_inference && (
                    <div className="rounded-lg border border-red-500/30 bg-red-950/35 p-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-300">
                        <Stethoscope className="h-3.5 w-3.5" />
                        ATLS Kinematics Inference
                      </p>
                      <p className="mt-1 text-sm font-medium text-white">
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

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                      <p className="flex items-center gap-1.5 text-xs text-zinc-400">
                        <Gauge className="h-3.5 w-3.5 text-red-400" />
                        Impact Telemetry
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-white">
                        {incident.peak_g_force.toFixed(1)}G ·{" "}
                        {incident.pre_crash_kmh.toFixed(0)} km/h
                      </p>
                      <p className="font-mono text-xs text-zinc-500">
                        Tilt {incident.tilt_deg.toFixed(1)}°
                      </p>
                    </div>

                    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                      <p className="flex items-center gap-1.5 text-xs text-zinc-400">
                        <MapPin className="h-3.5 w-3.5 text-red-400" />
                        GPS &amp; Fleet
                      </p>
                      <p className="mt-1 font-mono text-xs font-semibold text-white">
                        {incident.lat.toFixed(4)}, {incident.lng.toFixed(4)}
                      </p>
                      <p className="mt-1 flex items-center gap-1 text-xs font-bold uppercase text-emerald-300">
                        <Ambulance className="h-3.5 w-3.5" />
                        {ambulances} AMBULANCE{ambulances > 1 ? "S" : ""}{" "}
                        DISPATCHED
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-950/25 px-3 py-2.5 text-xs">
                    <span className="flex items-center gap-1.5 text-zinc-300">
                      <HospitalIcon className="h-4 w-4 text-emerald-400" />
                      Matched Trauma Hospital
                    </span>
                    <span className="font-semibold text-emerald-300">
                      {incident.assigned_hospital_name ?? "Unassigned"}
                      {matchedDistance ? ` (${matchedDistance})` : ""}
                    </span>
                  </div>

                  {bypassed.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Why Closer Clinics Were Bypassed
                      </p>
                      <ul className="mt-1.5 space-y-1 text-amber-100/90">
                        {bypassed.map((entry) => (
                          <li key={entry} className="leading-relaxed">
                            • {entry}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {checklist.length > 0 && (
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs">
                      <p className="flex items-center gap-1.5 font-semibold text-zinc-200">
                        <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
                        ER Pre-Arrival Checklist
                      </p>
                      <ul className="mt-2 space-y-1.5 text-zinc-300">
                        {checklist.map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => speakBriefing(incident, matchedDistance)}
                  >
                    <Volume2 className="h-4 w-4 text-red-400" />
                    🔊 Read Ambulance Briefing Aloud
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
