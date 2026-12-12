"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Gauge,
  MapPin,
  Mic,
  MicOff,
  PhoneCall,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Smartphone,
  Volume2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Incident } from "@/lib/supabase";

const DEFAULT_COORDS = { lat: 22.5645, lng: 88.3962 };
const IMPACT_THRESHOLD_G = 4.0;
const COUNTDOWN_SECONDS = 15;
const SILENCE_TIMEOUT_SECONDS = 30;
const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const HINGLISH_PRESET_TRANSCRIPT =
  "Bhaiya truck ne thok diya, do log gire hain, ek ke sar se bahut khoon beh raha hai aur hosh nahi hai!";

interface PendingCrash {
  label: string;
  peakG: number;
  preCrashKmh: number;
  tiltDeg: number;
}

interface ImpactApiResponse extends Partial<Incident> {
  status: string;
  reason?: string;
  matched_hospital?: {
    name: string;
    distance_km: number | null;
  };
  bypassed_clinics?: string[];
  alerted_helpers_count?: number;
}

export default function SentinelPage() {
  const [coords, setCoords] = useState(DEFAULT_COORDS);
  const [gpsSource, setGpsSource] = useState<"default" | "live">("default");
  const [motionEnabled, setMotionEnabled] = useState(false);
  const [motionError, setMotionError] = useState<string | null>(null);
  const [liveGForce, setLiveGForce] = useState<number>(0.98);
  const [submitting, setSubmitting] = useState(false);
  const [confirmedIncident, setConfirmedIncident] =
    useState<ImpactApiResponse | null>(null);
  const [falseAlarmMessage, setFalseAlarmMessage] = useState<string | null>(
    null
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [pendingCrash, setPendingCrash] = useState<PendingCrash | null>(null);
  const [countdown, setCountdown] = useState<number>(COUNTDOWN_SECONDS);
  const [strobePhase, setStrobePhase] = useState<boolean>(false);

  // Speakerphone Bystander Mode (Phase 3)
  const [speakerphoneActive, setSpeakerphoneActive] = useState(false);
  const [silenceCountdown, setSilenceCountdown] = useState<number>(
    SILENCE_TIMEOUT_SECONDS
  );
  const [voiceSubmitting, setVoiceSubmitting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [triageCompleted, setTriageCompleted] = useState<Incident | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const lastTriggerRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sirenTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const speakPrompt = useCallback((text: string) => {
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.05;
        window.speechSynthesis.speak(utterance);
      }
    } catch {
      // Ignore speechSynthesis errors in headless/restricted environments
    }
  }, []);

  const stopSiren = useCallback(() => {
    if (sirenTimerRef.current !== null) {
      window.clearInterval(sirenTimerRef.current);
      sirenTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const playSirenPulse = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        void ctx.resume();
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.18);

      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch {
      // Ignore Web Audio autoplay restrictions
    }
  }, []);

  const refreshGps = useCallback(() => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lng: Number(pos.coords.longitude.toFixed(4)),
        });
        setGpsSource("live");
      },
      () => {
        setCoords(DEFAULT_COORDS);
        setGpsSource("default");
      },
      { enableHighAccuracy: true, timeout: 4000 }
    );
  }, []);

  useEffect(() => {
    refreshGps();
    return () => {
      stopSiren();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [refreshGps, stopSiren]);

  const dispatchImpact = useCallback(
    async (peakG: number, preCrashKmh: number, tiltDeg: number) => {
      setSubmitting(true);
      setSubmitError(null);
      setFalseAlarmMessage(null);
      setConfirmedIncident(null);
      setTriageCompleted(null);
      setVoiceError(null);

      try {
        const res = await fetch(`${API_BASE_URL}/api/impact`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lat: coords.lat,
            lng: coords.lng,
            peak_g_force: peakG,
            pre_crash_kmh: preCrashKmh,
            tilt_deg: tiltDeg,
            victim_count: 1,
          }),
        });

        if (!res.ok) {
          const errBody = await res.text();
          throw new Error(errBody || `API returned ${res.status}`);
        }

        const data: ImpactApiResponse = await res.json();
        if (data.status === "FALSE_ALARM_IGNORED") {
          setFalseAlarmMessage(
            "False Alarm Filtered — Walking Speed Detected"
          );
          setSpeakerphoneActive(false);
        } else {
          setConfirmedIncident(data);
          setSpeakerphoneActive(true);
          setSilenceCountdown(SILENCE_TIMEOUT_SECONDS);
          speakPrompt(
            "Emergency detected. Are you awake? How many people are hurt and where are they bleeding?"
          );
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to reach backend API";
        setSubmitError(message);
      } finally {
        setSubmitting(false);
      }
    },
    [coords.lat, coords.lng, speakPrompt]
  );

  const submitVoiceTranscript = useCallback(
    async (incidentId: string, transcriptText: string) => {
      setVoiceSubmitting(true);
      setVoiceError(null);
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/incidents/${incidentId}/triage-voice`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              transcript_text: transcriptText,
              language: "hi-IN",
            }),
          }
        );
        if (!res.ok) {
          const errBody = await res.text();
          throw new Error(errBody || `API returned ${res.status}`);
        }
        const updated: Incident = await res.json();
        setTriageCompleted(updated);
        setSpeakerphoneActive(false);
      } catch (err) {
        setVoiceError(
          err instanceof Error ? err.message : "Voice triage failed"
        );
      } finally {
        setVoiceSubmitting(false);
      }
    },
    []
  );

  const submitVoiceAudio = useCallback(
    async (incidentId: string, audioBlob: Blob) => {
      setVoiceSubmitting(true);
      setVoiceError(null);
      try {
        const formData = new FormData();
        formData.append("audio", audioBlob, "bystander.webm");
        formData.append("language", "hi-IN");

        const res = await fetch(
          `${API_BASE_URL}/api/incidents/${incidentId}/triage-voice`,
          {
            method: "POST",
            body: formData,
          }
        );
        if (!res.ok) {
          const errBody = await res.text();
          throw new Error(errBody || `API returned ${res.status}`);
        }
        const updated: Incident = await res.json();
        setTriageCompleted(updated);
        setSpeakerphoneActive(false);
      } catch (err) {
        setVoiceError(
          err instanceof Error ? err.message : "Audio upload triage failed"
        );
      } finally {
        setVoiceSubmitting(false);
      }
    },
    []
  );

  const triggerSilenceEscalation = useCallback(async (incidentId: string) => {
    setVoiceSubmitting(true);
    setVoiceError(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/incidents/${incidentId}/escalate-silence`,
        { method: "POST" }
      );
      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(errBody || `API returned ${res.status}`);
      }
      const updated: Incident = await res.json();
      setTriageCompleted(updated);
      setSpeakerphoneActive(false);
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : "Silence escalation failed"
      );
    } finally {
      setVoiceSubmitting(false);
    }
  }, []);

  useEffect(() => {
    if (!speakerphoneActive || !confirmedIncident?.id || voiceSubmitting) return;

    const timer = window.setInterval(() => {
      setSilenceCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [speakerphoneActive, confirmedIncident?.id, voiceSubmitting]);

  useEffect(() => {
    if (
      speakerphoneActive &&
      silenceCountdown === 0 &&
      confirmedIncident?.id &&
      !voiceSubmitting
    ) {
      void triggerSilenceEscalation(confirmedIncident.id);
    }
  }, [
    speakerphoneActive,
    silenceCountdown,
    confirmedIncident?.id,
    voiceSubmitting,
    triggerSilenceEscalation,
  ]);

  const toggleMicRecording = async () => {
    if (!confirmedIncident?.id) return;

    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setVoiceError(
        "Microphone not available in this browser — use a preset reply below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        if (confirmedIncident?.id && blob.size > 0) {
          void submitVoiceAudio(confirmedIncident.id, blob);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setVoiceError(
        "Microphone permission denied — use the Hinglish or Silence preset buttons below."
      );
    }
  };

  const startCountdown = useCallback(
    (scenario: PendingCrash) => {
      setSubmitError(null);
      setFalseAlarmMessage(null);
      setConfirmedIncident(null);
      setTriageCompleted(null);
      setSpeakerphoneActive(false);
      setPendingCrash(scenario);
      setCountdown(COUNTDOWN_SECONDS);
      playSirenPulse();

      if (sirenTimerRef.current !== null) {
        window.clearInterval(sirenTimerRef.current);
      }
      sirenTimerRef.current = window.setInterval(() => {
        playSirenPulse();
      }, 1000);
    },
    [playSirenPulse]
  );

  const cancelCountdown = useCallback(() => {
    stopSiren();
    setPendingCrash(null);
    setCountdown(COUNTDOWN_SECONDS);
    setStrobePhase(false);
  }, [stopSiren]);

  const confirmEmergencyNow = useCallback(() => {
    if (!pendingCrash) return;
    const crash = pendingCrash;
    stopSiren();
    setPendingCrash(null);
    setStrobePhase(false);
    void dispatchImpact(crash.peakG, crash.preCrashKmh, crash.tiltDeg);
  }, [pendingCrash, stopSiren, dispatchImpact]);

  useEffect(() => {
    if (!pendingCrash) return;

    const strobeInterval = window.setInterval(() => {
      setStrobePhase((prev) => !prev);
    }, 350);

    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(strobeInterval);
      window.clearInterval(timer);
    };
  }, [pendingCrash]);

  useEffect(() => {
    if (pendingCrash && countdown === 0) {
      confirmEmergencyNow();
    }
  }, [pendingCrash, countdown, confirmEmergencyNow]);

  const toggleMotionSensor = async () => {
    setMotionError(null);

    if (motionEnabled) {
      setMotionEnabled(false);
      setLiveGForce(0.98);
      return;
    }

    if (typeof window === "undefined" || !("DeviceMotionEvent" in window)) {
      setMotionError("DeviceMotionEvent is not supported in this browser.");
      return;
    }

    const motionConstructor = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<"granted" | "denied">;
    };

    if (typeof motionConstructor.requestPermission === "function") {
      try {
        const permission = await motionConstructor.requestPermission();
        if (permission !== "granted") {
          setMotionError("Motion sensor permission was denied.");
          return;
        }
      } catch {
        setMotionError("Unable to request motion sensor permission.");
        return;
      }
    }

    setMotionEnabled(true);
  };

  useEffect(() => {
    if (!motionEnabled) return;

    const handleMotion = (event: DeviceMotionEvent) => {
      const accel = event.accelerationIncludingGravity ?? event.acceleration;
      if (!accel) return;

      const x = accel.x ?? 0;
      const y = accel.y ?? 0;
      const z = accel.z ?? 0;
      const magnitudeG = Number(
        (Math.sqrt(x * x + y * y + z * z) / 9.81).toFixed(2)
      );
      setLiveGForce(magnitudeG);

      const now = Date.now();
      if (
        magnitudeG >= IMPACT_THRESHOLD_G &&
        !pendingCrash &&
        now - lastTriggerRef.current > 5000
      ) {
        lastTriggerRef.current = now;
        startCountdown({
          label: `Live Sensor Impact (${magnitudeG}G)`,
          peakG: magnitudeG,
          preCrashKmh: 58,
          tiltDeg: 75,
        });
      }
    };

    window.addEventListener("devicemotion", handleMotion);
    return () => {
      window.removeEventListener("devicemotion", handleMotion);
    };
  }, [motionEnabled, pendingCrash, startCountdown]);

  const activeIncidentId = confirmedIncident?.id;
  const silencePercent = Math.round(
    (silenceCountdown / SILENCE_TIMEOUT_SECONDS) * 100
  );

  // Radial gauge arc math (0.0G .. 8.0G across 188.5 arc length)
  const displayedG = confirmedIncident?.peak_g_force ?? liveGForce;
  const displayedSpeed = confirmedIncident?.pre_crash_kmh ?? 42;
  const displayedTilt = confirmedIncident?.tilt_deg ?? 2;
  const arcRatio = Math.min(1, Math.max(0, displayedG / 8.0));
  const arcOffset = Number((188.5 * (1 - arcRatio)).toFixed(1));

  return (
    <>
      {pendingCrash && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Emergency Crash Confirmation"
          className={`fixed inset-0 z-[100] flex flex-col items-center justify-center p-6 transition-colors duration-150 ${
            strobePhase
              ? "bg-[#E11D48] text-white"
              : "bg-[#060A14] text-[#FB7185] ring-8 ring-inset ring-[#E11D48]"
          }`}
        >
          <div className="strobe-active w-full max-w-lg space-y-6 rounded-[12px] border-2 border-[#FB7185] bg-[#0B1120]/95 p-6 text-center text-[#F1F5F9] backdrop-blur sm:p-8">
            <div className="flex items-center justify-center gap-2 text-[#FB7185]">
              <Siren className="h-7 w-7 animate-bounce" />
              <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-bold uppercase tracking-widest">
                Night Strobe Beacon Active
              </span>
              <Volume2 className="h-5 w-5 animate-pulse" />
            </div>

            <div className="space-y-1">
              <p className="font-[family-name:var(--font-space-grotesk)] text-lg font-bold text-[#F1F5F9]">
                {pendingCrash.label}
              </p>
              <p className="font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-[#94A3B8]">
                {pendingCrash.peakG}G @ {pendingCrash.preCrashKmh} km/h · Tilt{" "}
                {pendingCrash.tiltDeg}°
              </p>
            </div>

            <div className="mx-auto flex h-36 w-36 flex-col items-center justify-center rounded-full border-4 border-[#E11D48] bg-[#4C0519]/40">
              <span className="font-[family-name:var(--font-space-grotesk)] text-6xl font-bold tabular-nums text-white">
                {countdown}
              </span>
              <span className="font-[family-name:var(--font-jetbrains-mono)] text-[11px] font-semibold uppercase tracking-widest text-[#FDA4AF]">
                Seconds
              </span>
            </div>

            <p className="text-sm text-[#94A3B8]">
              Automatic SOS dispatch to nearest trauma hospital &amp; 2-km Good
              Samaritan Radar in{" "}
              <span className="font-[family-name:var(--font-jetbrains-mono)] font-bold tabular-nums text-white">
                {countdown}s
              </span>
              .
            </p>

            <div className="space-y-3">
              <Button
                size="lg"
                onClick={cancelCountdown}
                className="h-14 w-full border-2 border-[#10B981] bg-[#10B981] text-base font-extrabold text-[#052E16] hover:bg-[#34D399]"
              >
                I AM OKAY — CANCEL DISPATCH
              </Button>
              <Button
                size="default"
                variant="default"
                onClick={confirmEmergencyNow}
                className="w-full py-5 text-sm font-bold"
              >
                Confirm Emergency Now
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {/* Visual Hero Corridor Banner */}
        <section className="relative overflow-hidden rounded-[12px] border border-[#293548] bg-gradient-to-r from-[#070B16] via-[#111827] to-[#162032] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#22D3EE]" />
                <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                  IMU 100Hz LOCKED • EM BYPASS / BELEGHATA CORRIDOR
                </span>
              </div>
              <h1 className="font-[family-name:var(--font-space-grotesk)] text-2xl font-bold tracking-tight text-[#F1F5F9] sm:text-[28px]">
                Sentinel Crash Telemetry &amp; Voice Triage
              </h1>
              <p className="text-sm text-[#94A3B8]">
                Autonomous kinematics impact filtering, 15-second night strobe
                false-alarm cancellation, and multilingual speakerphone triage.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <div className="flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-[#22D3EE]" />
                  <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold tabular-nums text-[#F1F5F9]">
                    {coords.lat.toFixed(4)}° N, {coords.lng.toFixed(4)}° E
                  </span>
                  <Badge variant={gpsSource === "live" ? "success" : "cyan"}>
                    {gpsSource === "live" ? "LIVE GPS" : "DEFAULT CORRIDOR"}
                  </Badge>
                </div>
                <div className="flex items-center gap-1.5">
                  <Shield className="h-4 w-4 text-[#FB7185]" />
                  <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold text-[#F1F5F9]">
                    False-Drop Filter: Active (&lt;15 km/h)
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={refreshGps}>
                <Compass className="h-3.5 w-3.5 text-[#22D3EE]" />
                Refresh GPS
              </Button>
              <Button
                variant={motionEnabled ? "secondary" : "outline"}
                size="sm"
                onClick={toggleMotionSensor}
              >
                <Smartphone className="h-3.5 w-3.5" />
                {motionEnabled ? "Motion Sensors: Armed" : "Enable Motion Sensors"}
              </Button>
            </div>
          </div>
          {motionError && (
            <p className="mt-3 text-xs text-[#F59E0B]">{motionError}</p>
          )}
        </section>

        {/* Status Banners */}
        {falseAlarmMessage && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-[8px] border border-[#10B981] bg-[#1E293B] p-4"
          >
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#10B981]" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-[#10B981]">{falseAlarmMessage}</p>
              <p className="text-xs text-[#94A3B8]">
                Kinematics filter ignored the impact (speed &lt; 15 km/h). No
                incident was created and no ambulance was dispatched.
              </p>
            </div>
          </div>
        )}

        {confirmedIncident && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-[8px] border border-[#10B981] bg-[#1E293B] p-4"
          >
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#10B981]" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-[#10B981]">
                SOS Dispatched — {confirmedIncident.id}
              </p>
              <p className="text-[#F1F5F9]">
                Matched Hospital:{" "}
                <span className="font-semibold text-[#22D3EE]">
                  {confirmedIncident.matched_hospital?.name ??
                    confirmedIncident.assigned_hospital_name ??
                    "Pending"}
                </span>
                {confirmedIncident.matched_hospital?.distance_km != null && (
                  <span className="font-[family-name:var(--font-jetbrains-mono)] text-xs text-[#94A3B8]">
                    {" "}
                    ({confirmedIncident.matched_hospital.distance_km} km)
                  </span>
                )}
              </p>
              <p className="font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-[#94A3B8]">
                Severity {confirmedIncident.severity_score}/10 ·{" "}
                {confirmedIncident.alerted_helpers_count ?? 0} Good Samaritan(s)
                alerted within 2 km
              </p>
            </div>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-[8px] border border-[#E11D48] bg-[#4C0519]/40 p-4 text-sm text-[#FFE4E6]"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FB7185]" />
            <div>
              <p className="font-semibold">Failed to transmit SOS impact</p>
              <p className="mt-1 font-[family-name:var(--font-jetbrains-mono)] text-xs">
                {submitError}
              </p>
            </div>
          </div>
        )}

        {/* Visual Telemetry Gauges */}
        <section
          aria-label="Live Crash Telemetry Monitor"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <Card className="flex flex-col justify-between p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#94A3B8]">
                Peak Impact G-Force
              </span>
              <Gauge className="h-4 w-4 text-[#FB7185]" />
            </div>
            <div className="flex items-center justify-center py-2">
              <svg
                viewBox="0 0 160 95"
                className="h-24 w-40 overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 20 82 A 60 60 0 0 1 140 82"
                  fill="none"
                  stroke="#293548"
                  strokeWidth="10"
                  strokeLinecap="round"
                />
                <path
                  d="M 20 82 A 60 60 0 0 1 140 82"
                  fill="none"
                  stroke={displayedG >= 4.0 ? "#E11D48" : "#22D3EE"}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray="188.5"
                  strokeDashoffset={arcOffset}
                />
                <text
                  x="80"
                  y="72"
                  textAnchor="middle"
                  fill="#F1F5F9"
                  fontSize="22"
                  fontWeight="700"
                  fontFamily="Space Grotesk, sans-serif"
                >
                  {displayedG.toFixed(2)} G
                </text>
              </svg>
            </div>
            <div className="flex items-center justify-between border-t border-[#293548] pt-2 font-[family-name:var(--font-jetbrains-mono)] text-[11px] tabular-nums text-[#94A3B8]">
              <span>0.0 G</span>
              <span>Trigger &gt; 4.0 G</span>
              <span>8.0 G</span>
            </div>
          </Card>

          <Card className="flex flex-col justify-between p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#94A3B8]">
                GPS Ground Speed
              </span>
              <Badge variant="cyan">CRUISE</Badge>
            </div>
            <div className="py-3">
              <span className="font-[family-name:var(--font-space-grotesk)] text-3xl font-bold tabular-nums text-[#F1F5F9]">
                {displayedSpeed} km/h
              </span>
            </div>
            <p className="border-t border-[#293548] pt-2 text-[11px] text-[#94A3B8]">
              Impacts below 15 km/h are filtered as phone drops.
            </p>
          </Card>

          <Card className="flex flex-col justify-between p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#94A3B8]">
                Vehicle Tilt Angle
              </span>
              <Badge variant={displayedTilt > 70 ? "critical" : "neutral"}>
                {displayedTilt > 70 ? "EJECTION RISK" : "NOMINAL"}
              </Badge>
            </div>
            <div className="py-3">
              <span className="font-[family-name:var(--font-space-grotesk)] text-3xl font-bold tabular-nums text-[#F1F5F9]">
                {displayedTilt}°
              </span>
            </div>
            <p className="border-t border-[#293548] pt-2 text-[11px] text-[#94A3B8]">
              Tilt &gt; 70° escalates ATLS cervical spine protocol.
            </p>
          </Card>

          <Card className="flex flex-col justify-between p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#94A3B8]">
                Sentinel Status
              </span>
              <Badge variant={motionEnabled ? "success" : "neutral"}>
                {motionEnabled ? "ARMED" : "STANDBY"}
              </Badge>
            </div>
            <div className="py-3">
              <span className="font-[family-name:var(--font-space-grotesk)] text-xl font-bold text-[#22D3EE]">
                {confirmedIncident
                  ? confirmedIncident.id
                  : "Ready for Telemetry"}
              </span>
            </div>
            <p className="border-t border-[#293548] pt-2 text-[11px] text-[#94A3B8]">
              15s strobe countdown protects against false alarms.
            </p>
          </Card>
        </section>

        {/* Autonomous Speakerphone Voice Triage Panel */}
        {speakerphoneActive && activeIncidentId && (
          <Card className="border-[#E11D48] bg-[#162032]">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base text-[#FB7185]">
                  <PhoneCall className="h-5 w-5 animate-pulse" />
                  Speakerphone Bystander Mode ({activeIncidentId})
                </CardTitle>
                <Badge variant="critical" className="font-mono">
                  {silenceCountdown}s SILENCE TIMER
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-[6px] border border-[#293548] bg-[#111827] p-3.5 text-sm">
                <p className="flex items-center gap-2 font-[family-name:var(--font-jetbrains-mono)] text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                  <Volume2 className="h-3.5 w-3.5" />
                  Audible Voice Prompt
                </p>
                <p className="mt-1 italic text-[#F1F5F9]">
                  &ldquo;Emergency detected. Are you awake? How many people are
                  hurt and where are they bleeding?&rdquo;
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-[#94A3B8]">
                  <span>Auto-escalates to Unresponsive on 30s silence</span>
                  <span className="font-[family-name:var(--font-jetbrains-mono)] tabular-nums text-[#F1F5F9]">
                    {silenceCountdown}s
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#293548]">
                  <div
                    className="h-full bg-[#E11D48] transition-all duration-1000"
                    style={{ width: `${silencePercent}%` }}
                  />
                </div>
              </div>

              <Button
                variant={recording ? "default" : "secondary"}
                className="w-full py-5"
                disabled={voiceSubmitting}
                onClick={() => void toggleMicRecording()}
              >
                {recording ? (
                  <>
                    <MicOff className="h-4 w-4 animate-pulse" />
                    Tap to Stop &amp; Send Voice Reply
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" />
                    Hold / Tap to Speak (Gnani.ai Multilingual STT)
                  </>
                )}
              </Button>

              <div className="space-y-2 border-t border-[#293548] pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Simulate Bystander Voice Reply
                </p>
                <Button
                  variant="outline"
                  className="w-full justify-between text-left text-xs"
                  disabled={voiceSubmitting}
                  onClick={() =>
                    void submitVoiceTranscript(
                      activeIncidentId,
                      HINGLISH_PRESET_TRANSCRIPT
                    )
                  }
                >
                  <span className="truncate pr-2">
                    Simulate Hinglish Multi-Victim Reply: &ldquo;Bhaiya truck
                    ne thok diya, do log gire hain...&rdquo;
                  </span>
                  <Badge variant="warning">AI Triage</Badge>
                </Button>

                <Button
                  variant="outline"
                  className="w-full justify-between text-left text-xs"
                  disabled={voiceSubmitting}
                  onClick={() => void triggerSilenceEscalation(activeIncidentId)}
                >
                  <span>Simulate 30s Silence Escalation</span>
                  <Badge variant="critical">Auto-Escalate</Badge>
                </Button>
              </div>

              {voiceError && (
                <p className="font-[family-name:var(--font-jetbrains-mono)] text-xs text-[#F59E0B]">
                  {voiceError}
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {triageCompleted && (
          <Card className="border-[#10B981] bg-[#162032]">
            <CardContent className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#10B981]">
                  Voice Triage Synced — {triageCompleted.id}
                </span>
                <Badge variant="cyan">
                  {triageCompleted.triage_engine_used ?? "Processed"}
                </Badge>
              </div>
              <p className="text-xs text-[#F1F5F9]">
                Consciousness:{" "}
                <span className="font-semibold">
                  {triageCompleted.consciousness}
                </span>{" "}
                · Ambulances Dispatched:{" "}
                <span className="font-[family-name:var(--font-jetbrains-mono)] font-bold tabular-nums">
                  {triageCompleted.ambulances_dispatched ?? 1}
                </span>
              </p>
              {triageCompleted.bystander_transcript && (
                <p className="rounded-[6px] border border-[#293548] bg-[#111827] p-2.5 text-xs italic text-[#94A3B8]">
                  &ldquo;{triageCompleted.bystander_transcript}&rdquo;
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {/* Scenario Simulator Panel */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-5 w-5 text-[#FB7185]" />
              Kinematics Scenario Simulator
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              variant="outline"
              className="h-auto w-full justify-between py-3.5 text-left"
              disabled={submitting}
              onClick={() => void dispatchImpact(4.2, 5, 18)}
            >
              <span>[A] Phone Drop (4.2G @ 5 km/h — False Alarm Filter)</span>
              <Badge variant="success">Instant Filter Test</Badge>
            </Button>

            <Button
              variant="outline"
              className="h-auto w-full justify-between border-[#F59E0B]/40 bg-[#1E293B] py-3.5 text-left hover:border-[#F59E0B]"
              disabled={submitting}
              onClick={() =>
                startCountdown({
                  label: "Scenario B — Low-Side Skid",
                  peakG: 4.8,
                  preCrashKmh: 38,
                  tiltDeg: 65,
                })
              }
            >
              <span>[B] Low-Side Skid (4.8G @ 38 km/h, 65° tilt)</span>
              <Badge variant="warning">15s Strobe</Badge>
            </Button>

            <Button
              size="lg"
              className="h-auto w-full justify-between py-4 text-left font-bold"
              disabled={submitting}
              onClick={() =>
                startCountdown({
                  label: "Scenario C — High-Velocity Highway Crash",
                  peakG: 6.8,
                  preCrashKmh: 65,
                  tiltDeg: 82,
                })
              }
            >
              <span>
                [C] High-Velocity Highway Crash (6.8G @ 65 km/h, 82° tilt)
              </span>
              <Badge variant="neutral">15s Strobe</Badge>
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
