"use client";

import { useState } from "react";
import {
  Activity,
  CheckCircle2,
  Clock,
  FlaskConical,
  Play,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface BenchmarkRow {
  case_id: string;
  language_profile: string;
  scenario_type: string;
  transcript: string;
  extracted_json: {
    is_crash: boolean;
    consciousness?: string;
    victim_count?: number;
    severity_score?: number;
    required_gear?: string[];
    reason?: string;
  };
  engine_used: string;
  latency_ms: number;
  passed: boolean;
}

interface BenchmarkResponse {
  total_cases: number;
  severity_classification_accuracy: number;
  hospital_capability_match_rate: number;
  average_latency_ms: number;
  total_duration_ms: number;
  results: BenchmarkRow[];
}

export default function ValidationPage() {
  const [running, setRunning] = useState(false);
  const [benchmark, setBenchmark] = useState<BenchmarkResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const runBenchmark = async () => {
    setRunning(true);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/validation/run-benchmark`,
        { method: "POST" }
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `API returned ${res.status}`);
      }
      const data: BenchmarkResponse = await res.json();
      setBenchmark(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to run benchmark"
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Adaption Synthetic Validation Benchmark
          </h1>
          <p className="text-sm text-zinc-400">
            15-case Indian highway &amp; two-wheeler multilingual crash dataset
            (Hindi, Hinglish, Odia-English, Bengali-mixed, false alarms &amp;
            silence)
          </p>
        </div>

        <Button
          size="lg"
          disabled={running}
          onClick={() => void runBenchmark()}
        >
          <Play className="h-4 w-4" />
          {running
            ? "Running Live Benchmark..."
            : "Run Live Adaption Benchmark"}
        </Button>
      </div>

      {errorMessage && (
        <Card className="border-red-500/40 bg-red-950/40">
          <CardContent className="p-4 text-sm text-red-200">
            <span className="font-mono">{errorMessage}</span>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-xs uppercase tracking-wider text-zinc-400">
              <Activity className="h-4 w-4 text-emerald-400" />
              Severity Classification Accuracy
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-3xl font-bold text-white">
              {benchmark
                ? `${benchmark.severity_classification_accuracy}%`
                : "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-xs uppercase tracking-wider text-zinc-400">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Hospital Capability Match Rate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-3xl font-bold text-white">
              {benchmark
                ? `${benchmark.hospital_capability_match_rate}%`
                : "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-xs uppercase tracking-wider text-zinc-400">
              <Clock className="h-4 w-4 text-sky-400" />
              Average Latency
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-3xl font-bold text-white">
              {benchmark ? `${benchmark.average_latency_ms} ms` : "—"}
            </p>
          </CardContent>
        </Card>
      </div>

      {!benchmark ? (
        <Card className="border-dashed border-zinc-800 bg-zinc-900/40">
          <CardContent className="p-12 text-center">
            <FlaskConical className="mx-auto mb-3 h-8 w-8 text-zinc-600" />
            <p className="text-base font-medium text-zinc-300">
              Ready to run 15-case Adaption synthetic benchmark
            </p>
            <p className="mt-1 text-sm text-zinc-500">
              Click{" "}
              <span className="text-zinc-200">
                Run Live Adaption Benchmark
              </span>{" "}
              above to evaluate live Prune / Featherless extraction and
              deterministic kinematics filters.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden border-zinc-800 bg-zinc-900">
          <CardHeader className="flex flex-row items-center justify-between border-b border-zinc-800 pb-3">
            <CardTitle className="text-base text-white">
              Benchmark Results ({benchmark.total_cases} Cases ·{" "}
              {benchmark.total_duration_ms} ms total)
            </CardTitle>
            <Badge variant="success">COMPLETED</Badge>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950 text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-4 py-3">Language / Transcript</th>
                  <th className="px-4 py-3">Extracted JSON</th>
                  <th className="px-4 py-3">Engine Used</th>
                  <th className="px-4 py-3">Latency</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {benchmark.results.map((row) => (
                  <tr key={row.case_id} className="hover:bg-zinc-950/60">
                    <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-white">
                      <div>{row.case_id}</div>
                      <div className="text-[11px] font-normal text-zinc-500">
                        {row.language_profile}
                      </div>
                    </td>
                    <td className="max-w-xs px-4 py-3 text-zinc-300">
                      <p className="line-clamp-2 italic">
                        &ldquo;{row.transcript}&rdquo;
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-300">
                      {row.extracted_json.is_crash ? (
                        <div className="space-y-0.5">
                          <div>
                            {row.extracted_json.consciousness} · Victims:{" "}
                            {row.extracted_json.victim_count} · Sev:{" "}
                            {row.extracted_json.severity_score}/10
                          </div>
                          <div className="text-zinc-500">
                            Gear:{" "}
                            {(row.extracted_json.required_gear ?? []).join(
                              ", "
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-emerald-400">
                          FALSE_ALARM_IGNORED ({row.extracted_json.reason})
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge
                        variant={
                          row.engine_used.includes("Prune") ||
                          row.engine_used.includes("Featherless")
                            ? "success"
                            : "neutral"
                        }
                        className="font-mono text-[11px]"
                      >
                        {row.engine_used}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-zinc-400">
                      {row.latency_ms} ms
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {row.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-400" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
