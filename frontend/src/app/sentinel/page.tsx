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
  const [liveGForce, setLiveGForce] = useState<number>(1.0);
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
      setLiveGForce(1.0);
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

  return (
    <>
      {pendingCrash && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Emergency Crash Confirmation"
          className={`fixed inset-0 z-[100] flex flex-col items-center justify-center p-6 transition-colors duration-150 ${
            strobePhase
              ? "bg-red-600 text-white"
              : "bg-zinc-950 text-red-500 ring-8 ring-inset ring-red-500"
          }`}
        >
          <div className="w-full max-w-lg space-y-6 rounded-2xl border-2 border-white/30 bg-zinc-950/90 p-8 text-center text-white shadow-2xl backdrop-blur">
            <div className="flex items-center justify-center gap-2 text-red-400">
              <Siren className="h-8 w-8 animate-bounce" />
              <span className="text-sm font-bold uppercase tracking-widest">
                Night Strobe Beacon Active
              </span>
              <Volume2 className="h-5 w-5 animate-pulse" />
            </div>

            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-300">
                {pendingCrash.label}
              </p>
              <p className="font-mono text-xs text-zinc-400">
                {pendingCrash.peakG}G @ {pendingCrash.preCrashKmh} km/h · Tilt{" "}
                {pendingCrash.tiltDeg}°
              </p>
            </div>

            <div className="mx-auto flex h-36 w-36 flex-col items-center justify-center rounded-full border-4 border-red-500 bg-red-950/70">
              <span className="font-mono text-6xl font-black text-white">
                {countdown}
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-widest text-red-300">
                Seconds
              </span>
            </div>

            <p className="text-sm text-zinc-300">
              Automatic SOS dispatch to nearest trauma hospital &amp; 2-km Good
              Samaritan Radar in{" "}
              <span className="font-mono font-bold text-white">
                {countdown}s
              </span>
              .
            </p>

            <div className="space-y-3">
              <Button
                size="lg"
                variant="secondary"
                onClick={cancelCountdown}
                className="w-full border-2 border-emerald-400 bg-emerald-600 py-7 text-lg font-extrabold text-white hover:bg-emerald-500"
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

      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Sentinel Mobile Beacon
            </h1>
            <p className="text-sm text-zinc-400">
              Victim telemetry, strobe countdown &amp; autonomous voice triage
            </p>
          </div>
          <Badge variant={motionEnabled ? "success" : "neutral"}>
            {motionEnabled ? "SENSOR ARMED" : "STANDBY MODE"}
          </Badge>
        </div>

        {falseAlarmMessage && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-4 text-emerald-100"
          >
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-emerald-300">
                  {falseAlarmMessage}
                </p>
                <p className="text-xs text-emerald-200/80">
                  Kinematics filter ignored the impact (speed &lt; 15 km/h). No
                  incident was created and no ambulance was dispatched.
                </p>
              </div>
            </div>
          </div>
        )}

        {confirmedIncident && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-4 text-emerald-100"
          >
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-emerald-300">
                  SOS Dispatched — {confirmedIncident.id}
                </p>
                <p className="text-zinc-200">
                  Matched Hospital:{" "}
                  <span className="font-semibold text-white">
                    {confirmedIncident.matched_hospital?.name ??
                      confirmedIncident.assigned_hospital_name ??
                      "Pending"}
                  </span>
                  {confirmedIncident.matched_hospital?.distance_km != null && (
                    <span className="font-mono text-xs text-emerald-300">
                      {" "}
                      ({confirmedIncident.matched_hospital.distance_km} km)
                    </span>
                  )}
                </p>
                <p className="font-mono text-xs text-emerald-300/80">
                  Severity {confirmedIncident.severity_score}/10 ·{" "}
                  {confirmedIncident.alerted_helpers_count ?? 0} Good
                  Samaritan(s) alerted within 2 km
                </p>
              </div>
            </div>
          </div>
        )}

        {speakerphoneActive && activeIncidentId && (
          <Card className="border-red-500/60 bg-gradient-to-b from-red-950/40 to-zinc-900 shadow-xl shadow-red-950/30">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base text-red-200">
                  <PhoneCall className="h-5 w-5 animate-pulse text-red-400" />
                  Speakerphone Bystander Mode ({activeIncidentId})
                </CardTitle>
                <Badge variant="critical" className="font-mono">
                  {silenceCountdown}s SILENCE TIMER
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border border-red-500/30 bg-zinc-950 p-3 text-sm text-zinc-200">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-red-400">
                  <Volume2 className="h-3.5 w-3.5" />
                  Audible Voice Prompt
                </p>
                <p className="mt-1 italic text-white">
                  &ldquo;Emergency detected. Are you awake? How many people are
                  hurt and where are they bleeding?&rdquo;
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-zinc-400">
                  <span>Auto-escalates to Unresponsive on 30s silence</span>
                  <span className="font-mono">{silenceCountdown}s</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full bg-red-500 transition-all duration-1000"
                    style={{ width: `${silencePercent}%` }}
                  />
                </div>
              </div>

              <Button
                variant={recording ? "default" : "outline"}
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
                    <Mic className="h-4 w-4 text-red-400" />
                    Hold / Tap to Speak (Gnani.ai Multilingual STT)
                  </>
                )}
              </Button>

              <div className="space-y-2 border-t border-zinc-800 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Simulate Bystander Voice Reply
                </p>
                <Button
                  variant="secondary"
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
                    Preset 1 (Hinglish Multi-Victim): &ldquo;Bhaiya truck ne
                    thok diya, do log gire hain...&rdquo;
                  </span>
                  <Badge variant="warning">AI Triage</Badge>
                </Button>

                <Button
                  variant="outline"
                  className="w-full justify-between text-left text-xs"
                  disabled={voiceSubmitting}
                  onClick={() => void triggerSilenceEscalation(activeIncidentId)}
                >
                  <span>Preset 2 (Simulate 30s Silence)</span>
                  <Badge variant="critical">Auto-Escalate</Badge>
                </Button>
              </div>

              {voiceError && (
                <p className="font-mono text-xs text-amber-400">{voiceError}</p>
              )}
            </CardContent>
          </Card>
        )}

        {triageCompleted && (
          <Card className="border-emerald-500/40 bg-emerald-950/30">
            <CardContent className="space-y-2 p-4 text-sm text-emerald-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-emerald-300">
                  Voice Triage Synced — {triageCompleted.id}
                </span>
                <Badge variant="success">
                  {triageCompleted.triage_engine_used ?? "Processed"}
                </Badge>
              </div>
              <p className="text-xs text-zinc-200">
                Consciousness:{" "}
                <span className="font-semibold text-white">
                  {triageCompleted.consciousness}
                </span>{" "}
                · Ambulances Dispatched:{" "}
                <span className="font-mono font-bold text-white">
                  {triageCompleted.ambulances_dispatched ?? 1}
                </span>
              </p>
              {triageCompleted.bystander_transcript && (
                <p className="rounded border border-emerald-500/20 bg-zinc-950/70 p-2 text-xs italic text-zinc-300">
                  &ldquo;{triageCompleted.bystander_transcript}&rdquo;
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-950/60 p-4 text-sm text-red-200"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div>
                <p className="font-semibold text-red-300">
                  Failed to transmit SOS impact
                </p>
                <p className="mt-1 font-mono text-xs text-red-200/90">
                  {submitError}
                </p>
              </div>
            </div>
          </div>
        )}

        <Card className="border-red-500/30 bg-gradient-to-b from-red-950/25 to-zinc-900">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base text-red-300">
              <ShieldAlert className="h-5 w-5 text-red-500" />
              Scenario Simulator
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              variant="secondary"
              className="w-full justify-between border-zinc-700 py-6 text-left"
              disabled={submitting}
              onClick={() => void dispatchImpact(4.2, 5, 18)}
            >
              <span>[A] Phone Drop (4.2G @ 5 km/h)</span>
              <Badge variant="success">Instant Filter Test</Badge>
            </Button>

            <Button
              variant="outline"
              className="w-full justify-between border-amber-500/40 bg-amber-950/20 py-6 text-left text-amber-100 hover:bg-amber-950/40"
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
              className="w-full justify-between py-7 text-left font-bold"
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
              <Badge variant="critical">15s Strobe</Badge>
            </Button>

            <p className="text-center text-xs text-zinc-400">
              Scenario A calls <span className="font-mono">/api/impact</span>{" "}
              immediately; Scenarios B &amp; C launch the 15-second Night Strobe
              Beacon.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="h-4 w-4 text-red-400" />
              GPS Coordinates
            </CardTitle>
            <Button variant="outline" size="sm" onClick={refreshGps}>
              <Compass className="h-3.5 w-3.5" />
              Refresh GPS
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-3">
              <span className="font-mono text-xl font-bold tracking-tight text-white">
                {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
              </span>
              <Badge variant={gpsSource === "live" ? "success" : "warning"}>
                {gpsSource === "live" ? "LIVE GPS" : "KOLKATA DEFAULT"}
              </Badge>
            </div>
            <p className="text-xs text-zinc-400">
              EM Bypass / Beleghata corridor fallback coordinates are preloaded
              when browser geolocation is unavailable.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Smartphone className="h-4 w-4 text-red-400" />
              Accelerometer (DeviceMotionEvent)
            </CardTitle>
            <Button
              variant={motionEnabled ? "secondary" : "outline"}
              size="sm"
              onClick={toggleMotionSensor}
            >
              {motionEnabled ? "Disable Sensor" : "Enable Motion Listener"}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-3">
              <div className="flex items-center gap-2 text-sm text-zinc-300">
                <Gauge className="h-4 w-4 text-zinc-400" />
                <span>Current Acceleration</span>
              </div>
              <span className="font-mono text-xl font-bold text-white">
                {liveGForce.toFixed(2)} G
              </span>
            </div>
            {motionError && (
              <p className="text-xs text-amber-400">{motionError}</p>
            )}
            <p className="text-xs text-zinc-400">
              Triggers 15-second strobe countdown when sustained acceleration
              exceeds{" "}
              <span className="font-mono text-zinc-200">
                {IMPACT_THRESHOLD_G.toFixed(1)}G
              </span>
              .
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
