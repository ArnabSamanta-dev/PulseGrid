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
    <div className="flex h-72 w-full items-center justify-center rounded-[6px] border border-[#293548] bg-[#070B16] text-xs text-[#94A3B8]">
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
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#060A14]/85 p-4 backdrop-blur-sm"
        >
          <Card className="w-full max-w-md rounded-[12px] border-[#10B981] bg-[#111827]">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-base">
                    Good Samaritan Legal Verification Pass
                  </CardTitle>
                  <p className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold text-[#10B981]">
                    {passModal.pass_id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close verification pass"
                onClick={() => setPassModal(null)}
                className="rounded-[6px] p-1 text-[#94A3B8] hover:bg-[#1E293B] hover:text-[#F1F5F9] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="space-y-2 rounded-[6px] border border-[#293548] bg-[#162032] p-3.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">Responder</span>
                  <span className="font-semibold text-[#F1F5F9]">
                    {passModal.helper_name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">Incident ID</span>
                  <span className="font-[family-name:var(--font-jetbrains-mono)] text-[#22D3EE]">
                    {passModal.incident_id ?? "UNASSIGNED"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#94A3B8]">Verified At</span>
                  <span className="font-[family-name:var(--font-jetbrains-mono)] tabular-nums text-[#F1F5F9]">
                    {new Date(passModal.timestamp).toLocaleTimeString("en-IN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                      hour12: false,
                    })}{" "}
                    IST
                  </span>
                </div>
              </div>

              <div className="rounded-[6px] border border-[#10B981]/40 bg-[#052E16]/40 p-3 text-xs leading-relaxed text-[#F1F5F9]">
                {passModal.legal_protection_note}
              </div>

              <Button
                className="w-full bg-[#10B981] font-bold text-[#052E16] hover:bg-[#34D399]"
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
        {/* Page Header */}
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-[family-name:var(--font-space-grotesk)] text-2xl font-bold tracking-tight text-[#F1F5F9] sm:text-[28px]">
              2-km Good Samaritan Community Radar
            </h1>
            <p className="text-sm text-[#94A3B8]">
              Geo-fenced first-responder dispatch within 2.0 km and instant
              Motor Vehicles Act Section 134A legal protection passes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-full border border-[#293548] bg-[#162032] px-3.5 py-1.5 font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold tabular-nums text-[#22D3EE]">
              GEO-FENCE: 2.0 KM • {latestIncident?.id ?? "STANDBY"}
            </div>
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
        </section>

        {errorMessage && (
          <Card className="border-[#E11D48] bg-[#4C0519]/40">
            <CardContent className="p-4 text-sm text-[#FFE4E6]">
              <span className="font-[family-name:var(--font-jetbrains-mono)]">
                {errorMessage}
              </span>
            </CardContent>
          </Card>
        )}

        {latestIncident && (
          <Card className="border-[#E11D48]/50 bg-[#162032]">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-[#FB7185]">
                <AlertOctagon className="h-4 w-4" />
                Active Crash Beacon Within 2 km — {latestIncident.id}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#F1F5F9]">
              <span className="flex items-center gap-1.5 font-[family-name:var(--font-jetbrains-mono)] tabular-nums text-[#22D3EE]">
                <MapPin className="h-3.5 w-3.5 text-[#FB7185]" />
                {latestIncident.lat.toFixed(4)}° N,{" "}
                {latestIncident.lng.toFixed(4)}° E
              </span>
              <span className="text-[#94A3B8]">
                {latestIncident.kinematics_inference ??
                  `${latestIncident.peak_g_force}G Impact`}
              </span>
              <Badge variant="critical">
                Severity {latestIncident.severity_score}/10
              </Badge>
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* 2-km Geo-Fence Map (6 cols) */}
          <Card className="lg:col-span-6">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Radar className="h-4 w-4 text-[#22D3EE]" />
                2-km Geo-Fence Map
              </CardTitle>
              <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-[#94A3B8]">
                {helpers.length} HELPERS IN RANGE
              </span>
            </CardHeader>
            <CardContent>
              <IncidentMap
                mode="radar"
                incident={latestIncident}
                helpers={helpers}
              />
            </CardContent>
          </Card>

          {/* Nearby Helper Dispatch List (6 cols) */}
          <Card className="lg:col-span-6">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-lg">
                Nearby Helper Dispatch List
              </CardTitle>
              <span className="text-xs font-semibold text-[#94A3B8]">
                Sorted by Distance
              </span>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="rounded-[6px] border border-[#293548] bg-[#111827] p-8 text-center text-sm text-[#94A3B8]">
                  Scanning 2-km responder radar...
                </div>
              ) : helpers.length === 0 ? (
                <div className="rounded-[6px] border border-dashed border-[#293548] bg-[#111827] p-10 text-center">
                  <Radar className="mx-auto mb-3 h-8 w-8 text-[#475569]" />
                  <p className="text-sm font-medium text-[#F1F5F9]">
                    No active helpers registered
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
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
                      <div
                        key={helper.id}
                        className="flex flex-col gap-3 rounded-[8px] border border-[#293548] bg-[#111827] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#F1F5F9]">
                              {helper.name}
                            </span>
                            <Badge variant={statusVariant}>
                              {helper.status}
                            </Badge>
                          </div>
                          <p className="font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-[#94A3B8]">
                            {distanceLabel
                              ? `${distanceLabel} to SOS`
                              : `${helper.lat.toFixed(4)}, ${helper.lng.toFixed(4)}`}
                            {helper.assigned_incident_id
                              ? ` • ${helper.assigned_incident_id}`
                              : ""}
                          </p>
                        </div>

                        <Button
                          size="sm"
                          variant={
                            helper.status === "ON_SCENE"
                              ? "outline"
                              : "default"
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
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
