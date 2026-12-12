"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  MapPin,
  Radar,
  Radio,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDistance, haversineKm } from "@/lib/geo";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  type ActiveHelper,
  type Incident,
} from "@/lib/supabase";

const IncidentMap = dynamic(() => import("@/components/IncidentMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-72 w-full items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-xs text-zinc-500">
      Loading 2-km Geo-Fence Radar Map...
    </div>
  ),
});

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface GoodSamaritanPass {
  pass_id: string;
  helper_id: string;
  helper_name: string;
  incident_id: string | null;
  legal_protection_note: string;
  timestamp: string;
}

export default function RadarPage() {
  const [helpers, setHelpers] = useState<ActiveHelper[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [realtimeStatus, setRealtimeStatus] = useState<
    "connecting" | "live" | "unconfigured" | "error"
  >(isSupabaseConfigured() ? "connecting" : "unconfigured");
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [passModal, setPassModal] = useState<GoodSamaritanPass | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      setRealtimeStatus("unconfigured");
      return;
    }

    let cancelled = false;

    async function loadRadarData() {
      if (!supabase) return;
      const [helpersRes, incidentsRes] = await Promise.all([
        supabase.from("active_helpers").select("*").order("name"),
        supabase
          .from("incidents")
          .select("*")
          .order("created_at", { ascending: false }),
      ]);

      if (cancelled) return;

      if (helpersRes.error) {
        setErrorMessage(helpersRes.error.message);
        setRealtimeStatus("error");
      } else if (helpersRes.data) {
        setHelpers(helpersRes.data as ActiveHelper[]);
      }

      if (incidentsRes.data) {
        setIncidents(incidentsRes.data as Incident[]);
      }
      setLoading(false);
    }

    void loadRadarData();

    const channel = supabase
      .channel("radar-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "active_helpers" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const incoming = payload.new as ActiveHelper;
            setHelpers((prev) =>
              prev.some((h) => h.id === incoming.id) ? prev : [...prev, incoming]
            );
          } else if (payload.eventType === "UPDATE") {
            const updated = payload.new as ActiveHelper;
            setHelpers((prev) =>
              prev.map((h) => (h.id === updated.id ? updated : h))
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "incidents" },
        (payload) => {
          const incoming = payload.new as Incident;
          setIncidents((prev) =>
            prev.some((i) => i.id === incoming.id) ? prev : [incoming, ...prev]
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

  const handleRespond = async (helperId: string) => {
    setRespondingId(helperId);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/helpers/${helperId}/respond`,
        { method: "POST" }
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `API returned ${res.status}`);
      }
      const pass: GoodSamaritanPass = await res.json();
      setPassModal(pass);
      setHelpers((prev) =>
        prev.map((h) => (h.id === helperId ? { ...h, status: "ON_SCENE" } : h))
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to verify responder"
      );
    } finally {
      setRespondingId(null);
    }
  };

  const latestIncident = incidents[0] ?? null;

  return (
    <>
      {passModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Good Samaritan Legal Verification Pass"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <Card className="w-full max-w-md border-emerald-500/50 bg-zinc-950 shadow-2xl">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-base text-white">
                    Good Samaritan Verification Pass
                  </CardTitle>
                  <p className="font-mono text-xs text-emerald-400">
                    {passModal.pass_id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close verification pass"
                onClick={() => setPassModal(null)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900 p-3">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Responder</span>
                  <span className="font-semibold text-white">
                    {passModal.helper_name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Incident ID</span>
                  <span className="font-mono text-emerald-300">
                    {passModal.incident_id ?? "UNASSIGNED"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Verified At</span>
                  <span className="font-mono text-xs text-zinc-300">
                    {new Date(passModal.timestamp).toLocaleTimeString("en-IN")}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3 text-xs leading-relaxed text-emerald-100">
                {passModal.legal_protection_note}
              </div>

              <Button
                className="w-full bg-emerald-600 hover:bg-emerald-500"
                onClick={() => setPassModal(null)}
              >
                <CheckCircle2 className="h-4 w-4" />
                Done
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              2-km Good Samaritan Radar
            </h1>
            <p className="text-sm text-zinc-400">
              Nearby verified bystanders alerted within 2.0 km of active crashes
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Badge variant="neutral" className="font-mono">
              {helpers.length} HELPERS ONLINE
            </Badge>
            {realtimeStatus === "live" && (
              <Badge variant="success" className="gap-1.5">
                <Radio className="h-3 w-3 animate-pulse" />
                RADAR LIVE
              </Badge>
            )}
            {realtimeStatus === "connecting" && (
              <Badge variant="warning">CONNECTING...</Badge>
            )}
            {realtimeStatus === "unconfigured" && (
              <Badge variant="warning">SUPABASE NOT CONFIGURED</Badge>
            )}
          </div>
        </div>

        {errorMessage && (
          <Card className="border-red-500/40 bg-red-950/40">
            <CardContent className="p-4 text-sm text-red-200">
              <span className="font-mono">{errorMessage}</span>
            </CardContent>
          </Card>
        )}

        {latestIncident && (
          <Card className="border-red-500/40 bg-red-950/20">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-red-300">
                <AlertOctagon className="h-4 w-4 text-red-500" />
                Active Crash Beacon Within 2 km — {latestIncident.id}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-300">
              <span className="flex items-center gap-1.5 font-mono">
                <MapPin className="h-3.5 w-3.5 text-red-400" />
                {latestIncident.lat.toFixed(4)}, {latestIncident.lng.toFixed(4)}
              </span>
              <span>
                {latestIncident.kinematics_inference ??
                  `${latestIncident.peak_g_force}G Impact`}
              </span>
              <Badge variant="critical">
                Severity {latestIncident.severity_score}/10
              </Badge>
            </CardContent>
          </Card>
        )}

        <Card className="border-zinc-800 bg-zinc-900/90">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-white">
              <Radar className="h-4 w-4 text-red-400" />
              2.0 km Geo-Fence &amp; Responder Positions
            </CardTitle>
          </CardHeader>
          <CardContent>
            <IncidentMap
              mode="radar"
              incident={latestIncident}
              helpers={helpers}
            />
          </CardContent>
        </Card>

        {loading ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-8 text-center text-sm text-zinc-400">
            Scanning 2-km responder radar...
          </div>
        ) : helpers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-12 text-center">
            <Radar className="mx-auto mb-3 h-8 w-8 text-zinc-600" />
            <p className="text-base font-medium text-zinc-300">
              No active helpers registered
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {helpers.map((helper) => {
              const distanceLabel = latestIncident
                ? formatDistance(
                    haversineKm(
                      helper.lat,
                      helper.lng,
                      latestIncident.lat,
                      latestIncident.lng
                    )
                  )
                : null;

              const statusVariant =
                helper.status === "ON_SCENE"
                  ? "success"
                  : helper.status === "ALERTED"
                    ? "critical"
                    : "neutral";

              return (
                <Card key={helper.id} className="border-zinc-800 bg-zinc-900">
                  <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
                    <div>
                      <CardTitle className="text-base text-white">
                        {helper.name}
                      </CardTitle>
                      <p className="mt-1 font-mono text-xs text-zinc-400">
                        {helper.lat.toFixed(4)}, {helper.lng.toFixed(4)}
                      </p>
                    </div>
                    <Badge variant={statusVariant}>{helper.status}</Badge>
                  </CardHeader>

                  <CardContent className="space-y-3 text-xs">
                    {distanceLabel && (
                      <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                        <span className="text-zinc-400">Distance to SOS</span>
                        <span className="font-mono font-semibold text-white">
                          {distanceLabel}
                        </span>
                      </div>
                    )}

                    {helper.assigned_incident_id && (
                      <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                        <span className="text-zinc-400">Assigned SOS</span>
                        <span className="font-mono text-red-300">
                          {helper.assigned_incident_id}
                        </span>
                      </div>
                    )}

                    <Button
                      className="w-full"
                      variant={
                        helper.status === "ON_SCENE" ? "secondary" : "default"
                      }
                      disabled={respondingId === helper.id}
                      onClick={() => void handleRespond(helper.id)}
                    >
                      <UserCheck className="h-4 w-4" />
                      {respondingId === helper.id
                        ? "Issuing Pass..."
                        : helper.status === "ON_SCENE"
                          ? "View Verification Pass"
                          : "I Am At The Scene"}
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
