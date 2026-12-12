"use client";

import { useState } from "react";
import {
  CheckCircle2,
  FlaskConical,
  Play,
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

  const accuracyPct = benchmark?.severity_classification_accuracy ?? 0;
  const matchPct = benchmark?.hospital_capability_match_rate ?? 0;
  const accuracyOffset = Number((188.5 * (1 - accuracyPct / 100)).toFixed(1));
  const matchOffset = Number((188.5 * (1 - matchPct / 100)).toFixed(1));
  const passedCount = benchmark
    ? benchmark.results.filter((r) => r.passed).length
    : 0;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-[family-name:var(--font-space-grotesk)] text-2xl font-bold tracking-tight text-[#F1F5F9] sm:text-[28px]">
            AI &amp; Kinematics Validation Benchmark
          </h1>
          <p className="text-sm text-[#94A3B8]">
            Multilingual voice triage accuracy, false-alarm kinematics
            rejection, and hospital capability matching across 15 Indian
            road-crash scenarios.
          </p>
        </div>

        <Button
          size="lg"
          disabled={running}
          onClick={() => void runBenchmark()}
        >
          <Play className="h-4 w-4" />
          {running
            ? "Running Live 15-Case Benchmark..."
            : "Run Live 15-Case Benchmark"}
        </Button>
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

      {/* Visual Validation KPIs */}
      <section
        aria-label="Validation KPIs"
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        <Card className="flex items-center justify-between gap-4 p-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-[#94A3B8]">
              Severity Classification Accuracy
            </span>
            <p className="font-[family-name:var(--font-space-grotesk)] text-3xl font-bold tabular-nums text-[#22D3EE]">
              {benchmark ? `${accuracyPct}%` : "—"}
            </p>
            <span className="text-xs text-[#94A3B8]">
              {benchmark
                ? `${passedCount} / ${benchmark.total_cases} cases passed`
                : "Awaiting benchmark run"}
            </span>
          </div>
          <svg
            viewBox="0 0 80 80"
            className="h-20 w-20 shrink-0"
            aria-hidden="true"
          >
            <circle
              cx="40"
              cy="40"
              r="30"
              fill="none"
              stroke="#293548"
              strokeWidth="8"
            />
            <circle
              cx="40"
              cy="40"
              r="30"
              fill="none"
              stroke="#22D3EE"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray="188.5"
              strokeDashoffset={benchmark ? accuracyOffset : 188.5}
              transform="rotate(-90 40 40)"
            />
          </svg>
        </Card>

        <Card className="flex items-center justify-between gap-4 p-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-[#94A3B8]">
              Hospital Capability Match Rate
            </span>
            <p className="font-[family-name:var(--font-space-grotesk)] text-3xl font-bold tabular-nums text-[#10B981]">
              {benchmark ? `${matchPct}%` : "—"}
            </p>
            <span className="text-xs text-[#94A3B8]">
              Zero under-equipped dispatches
            </span>
          </div>
          <svg
            viewBox="0 0 80 80"
            className="h-20 w-20 shrink-0"
            aria-hidden="true"
          >
            <circle
              cx="40"
              cy="40"
              r="30"
              fill="none"
              stroke="#293548"
              strokeWidth="8"
            />
            <circle
              cx="40"
              cy="40"
              r="30"
              fill="none"
              stroke="#10B981"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray="188.5"
              strokeDashoffset={benchmark ? matchOffset : 188.5}
              transform="rotate(-90 40 40)"
            />
          </svg>
        </Card>

        <Card className="flex items-center justify-between gap-4 p-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-[#94A3B8]">
              Average Triage Latency
            </span>
            <p className="font-[family-name:var(--font-space-grotesk)] text-3xl font-bold tabular-nums text-[#F1F5F9]">
              {benchmark ? `${benchmark.average_latency_ms} ms` : "—"}
            </p>
            <span className="text-xs text-[#94A3B8]">
              Audio/text to structured JSON
            </span>
          </div>
          <svg
            viewBox="0 0 96 64"
            className="h-16 w-24 shrink-0"
            aria-hidden="true"
          >
            <rect x="4" y="34" width="10" height="26" rx="2" fill="#22D3EE" opacity="0.7" />
            <rect x="18" y="22" width="10" height="38" rx="2" fill="#22D3EE" />
            <rect x="32" y="28" width="10" height="32" rx="2" fill="#22D3EE" opacity="0.85" />
            <rect x="46" y="16" width="10" height="44" rx="2" fill="#FB7185" />
            <rect x="60" y="30" width="10" height="30" rx="2" fill="#22D3EE" opacity="0.8" />
            <rect x="74" y="24" width="10" height="36" rx="2" fill="#22D3EE" />
          </svg>
        </Card>
      </section>

      {!benchmark ? (
        <Card className="border-dashed border-[#293548] bg-[#111827]">
          <CardContent className="p-12 text-center">
            <FlaskConical className="mx-auto mb-3 h-8 w-8 text-[#475569]" />
            <p className="text-base font-medium text-[#F1F5F9]">
              Ready to run 15-case Adaption synthetic benchmark
            </p>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Click{" "}
              <span className="font-semibold text-[#22D3EE]">
                Run Live 15-Case Benchmark
              </span>{" "}
              above to evaluate live Prune / Featherless extraction and
              deterministic kinematics filters.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-[#293548] bg-[#111827] pb-3">
            <CardTitle className="text-base">
              15-Case Road-Crash Validation Suite ({benchmark.total_duration_ms}{" "}
              ms total)
            </CardTitle>
            <Badge variant="success">
              {passedCount} / {benchmark.total_cases} PASSED
            </Badge>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[#293548] bg-[#111827] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Case ID</th>
                  <th className="px-4 py-3 font-semibold">
                    Profile / Transcript
                  </th>
                  <th className="px-4 py-3 font-semibold">
                    Extracted Medical Fields
                  </th>
                  <th className="px-4 py-3 font-semibold">Engine Used</th>
                  <th className="px-4 py-3 font-semibold">Latency</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293548]">
                {benchmark.results.map((row) => (
                  <tr key={row.case_id} className="hover:bg-[#1E293B]">
                    <td className="whitespace-nowrap px-4 py-3 font-[family-name:var(--font-jetbrains-mono)] font-semibold tabular-nums text-[#F1F5F9]">
                      <div>{row.case_id}</div>
                      <div className="text-[11px] font-normal text-[#94A3B8]">
                        {row.language_profile}
                      </div>
                    </td>
                    <td className="max-w-xs px-4 py-3 text-[#94A3B8]">
                      <p className="line-clamp-2 italic">
                        &ldquo;{row.transcript}&rdquo;
                      </p>
                    </td>
                    <td className="px-4 py-3 font-[family-name:var(--font-jetbrains-mono)] text-[11px] tabular-nums text-[#F1F5F9]">
                      {row.extracted_json.is_crash ? (
                        <div className="space-y-0.5">
                          <div>
                            {row.extracted_json.consciousness} | Victims:{" "}
                            {row.extracted_json.victim_count} | Sev{" "}
                            {row.extracted_json.severity_score}
                          </div>
                          <div className="text-[#94A3B8]">
                            {(row.extracted_json.required_gear ?? []).join(
                              ", "
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#10B981]">
                          FALSE_ALARM_IGNORED ({row.extracted_json.reason})
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge
                        variant={
                          row.engine_used.includes("Prune") ||
                          row.engine_used.includes("Featherless")
                            ? "cyan"
                            : "neutral"
                        }
                        className="font-mono text-[11px]"
                      >
                        {row.engine_used}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-[family-name:var(--font-jetbrains-mono)] tabular-nums text-[#94A3B8]">
                      {row.latency_ms} ms
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {row.passed ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#10B981] px-2.5 py-0.5 text-[11px] font-semibold text-[#052E16]">
                          <CheckCircle2 className="h-3 w-3" />
                          PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E11D48] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          <XCircle className="h-3 w-3" />
                          FAIL
                        </span>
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
