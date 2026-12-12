"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import type { ActiveHelper, Hospital, Incident } from "@/lib/supabase";

interface IncidentMapProps {
  mode: "command" | "radar";
  incident: Incident | null;
  hospitals?: Hospital[];
  helpers?: ActiveHelper[];
}

const DEFAULT_CENTER: [number, number] = [22.5645, 88.3962];

export default function IncidentMap({
  mode,
  incident,
  hospitals = [],
  helpers = [],
}: IncidentMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: incident ? [incident.lat, incident.lng] : DEFAULT_CENTER,
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = layerGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    const layers = layerGroupRef.current;
    if (!map || !layers) return;

    layers.clearLayers();
    const boundsPoints: [number, number][] = [];

    if (incident) {
      const crashPoint: [number, number] = [incident.lat, incident.lng];
      boundsPoints.push(crashPoint);

      const pulsingIcon = L.divIcon({
        className: "",
        html: `<div style="position:relative;width:20px;height:20px;">
          <span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(239,68,68,0.45);animation:ping 1.5s cubic-bezier(0,0,0.2,1) infinite;"></span>
          <span style="position:relative;display:block;width:20px;height:20px;border-radius:9999px;background:#ef4444;border:3px solid #ffffff;box-shadow:0 0 12px #ef4444;"></span>
        </div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });

      L.marker(crashPoint, { icon: pulsingIcon })
        .bindPopup(
          `<strong>${incident.id}</strong><br/>${incident.peak_g_force}G · ${incident.pre_crash_kmh} km/h`
        )
        .addTo(layers);

      if (mode === "radar") {
        L.circle(crashPoint, {
          radius: 2000,
          color: "#ef4444",
          weight: 1.5,
          dashArray: "6 4",
          fillColor: "#ef4444",
          fillOpacity: 0.08,
        }).addTo(layers);
      }
    }

    if (mode === "command" && hospitals.length > 0) {
      const matchedName = incident?.assigned_hospital_name ?? null;
      for (const h of hospitals) {
        const pt: [number, number] = [h.lat, h.lng];
        const isMatched = matchedName === h.name;

        if (isMatched) {
          boundsPoints.push(pt);
          const hospitalIcon = L.divIcon({
            className: "",
            html: `<div style="width:24px;height:24px;border-radius:6px;background:#059669;border:2px solid #ecfdf5;display:flex;align-items:center;justify-content:center;color:white;font-weight:900;font-size:15px;box-shadow:0 0 12px rgba(16,185,129,0.7);">+</div>`,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          });

          L.marker(pt, { icon: hospitalIcon })
            .bindPopup(
              `<strong>Matched: ${h.name}</strong><br/>${h.corridor} · ${h.available_ambulances} ambulances`
            )
            .addTo(layers);

          if (incident) {
            L.polyline([[incident.lat, incident.lng], pt], {
              color: "#10b981",
              weight: 3,
              dashArray: "8 6",
              opacity: 0.9,
            }).addTo(layers);
          }
        } else {
          L.circleMarker(pt, {
            radius: 6,
            color: "#71717a",
            weight: 1.5,
            fillColor: "#52525b",
            fillOpacity: 0.7,
          })
            .bindPopup(
              `<strong>Bypassed / Standby: ${h.name}</strong><br/>CT: ${h.has_ct_scan ? "Yes" : "No"} · Neuro ICU: ${h.has_neuro_icu ? "Yes" : "No"} · O-Neg: ${h.blood_bank_oneg ? "Yes" : "No"}`
            )
            .addTo(layers);
        }
      }
    }

    for (const helper of helpers) {
      const pt: [number, number] = [helper.lat, helper.lng];
      boundsPoints.push(pt);
      const isOnScene = helper.status === "ON_SCENE";
      const isAlerted = helper.status === "ALERTED";

      L.circleMarker(pt, {
        radius: 7,
        color: isOnScene ? "#10b981" : isAlerted ? "#f59e0b" : "#71717a",
        weight: 2,
        fillColor: isOnScene ? "#34d399" : isAlerted ? "#fbbf24" : "#52525b",
        fillOpacity: 0.9,
      })
        .bindPopup(`<strong>${helper.name}</strong><br/>Status: ${helper.status}`)
        .addTo(layers);
    }

    if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), {
        padding: [36, 36],
        maxZoom: 14,
      });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 14);
    } else {
      map.setView(DEFAULT_CENTER, 13);
    }
  }, [mode, incident, hospitals, helpers]);

  return (
    <div
      ref={containerRef}
      className="z-0 h-72 w-full rounded-xl border border-zinc-800 bg-zinc-950 [&_.leaflet-tile-pane]:brightness-90 [&_.leaflet-tile-pane]:contrast-110 [&_.leaflet-tile-pane]:hue-rotate-180 [&_.leaflet-tile-pane]:invert"
    />
  );
}
