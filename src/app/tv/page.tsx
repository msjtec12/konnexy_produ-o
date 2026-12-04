"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Clock, Factory, MonitorPlay, Truck } from "lucide-react";

interface TvData {
  tenant: {
    id: string;
    name: string;
    primaryColor: string;
    accentColor: string;
  } | null;
  generatedAt: string;
  summary: {
    plannedOrders: number;
    inProgressOrders: number;
    blockedOrders: number;
    delayedOrders: number;
    completedOrders: number;
    plannedUnits: number;
    completedUnits: number;
    openIssuesCount: number;
  };
  ordersBySector: Array<{
    sectorId: string;
    name: string;
    color: string;
    activeOrdersCount: number;
    activeTasksCount: number;
    utilizationPercent: number;
  }>;
  priorityOrders: Array<{
    id: string;
    code: string;
    title: string;
    priority: string;
    status: string;
    publicStage: string;
    promisedDeliveryDate: string;
    isDelayed: boolean;
    completedTasks: number;
    totalTasks: number;
  }>;
  operationalAlerts: Array<{
    id: string;
    orderCode: string;
    title: string;
    severity: string;
    isBlocking: boolean;
    createdAt: string;
  }>;
  upcomingDeliveries: Array<{
    id: string;
    orderCode: string;
    orderTitle: string;
    scheduledDate: string;
    windowLabel: string;
    status: string;
  }>;
}

function TvBoardInner() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") || "";
  const [tvToken, setTvToken] = useState(initialToken);
  const [data, setData] = useState<TvData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clock, setClock] = useState("");

  const loadBoard = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (tvToken) {
        headers["x-tv-token"] = tvToken;
      }
      const res = await fetch("/api/tv", { cache: "no-store", headers });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Não autorizado.");
        setData(null);
      } else {
        setError(null);
        setData(json);
        // Remove ?token= da barra de endereço para evitar vazamento em histórico/screenshots
        if (typeof window !== "undefined" && window.location.search.includes("token=")) {
          window.history.replaceState({}, "", "/tv");
        }
      }
    } catch {
      setError("Sem conexão com o servidor.");
    }
  }, [tvToken]);

  useEffect(() => {
    loadBoard();
    const poll = setInterval(loadBoard, 10000);
    return () => clearInterval(poll);
  }, [loadBoard]);

  useEffect(() => {
    const updateClock = () =>
      setClock(
        new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
    updateClock();
    const t = setInterval(updateClock, 1000);
    return () => clearInterval(t);
  }, []);

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-white">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center">
          <MonitorPlay className="mx-auto h-12 w-12 text-sky-400" />
          <h1 className="text-2xl font-extrabold">Painel TV 16:9</h1>
          <p className="text-sm text-slate-400">
            {error || "Informe o token de exibição do televisor da empresa."}
          </p>
          <input
            value={tvToken}
            onChange={(e) => setTvToken(e.target.value)}
            placeholder="Ex: TV-AURORA-2026"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-center font-mono text-lg text-white"
          />
          <button
            onClick={loadBoard}
            className="w-full rounded-xl bg-sky-500 py-3.5 text-base font-extrabold text-slate-950"
          >
            Conectar Televisor
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-950 p-6 text-white">
      {/* Cabeçalho 16:9 de alta legibilidade */}
      <header className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500 text-slate-950">
            <Factory className="h-8 w-8" />
          </div>
          <div>
            <h1 className="text-3xl font-black tracking-tight">
              {data.tenant?.name || "Konnexy Produção"} — PAINEL OPERACIONAL
            </h1>
            <p className="text-base text-slate-400">
              Atualização automática a cada 10s • Visão coletiva (sem rankings
              individuais)
            </p>
          </div>
        </div>
        <div className="text-right">
          <div className="font-mono text-4xl font-black text-sky-400">
            {clock}
          </div>
          <div className="text-sm text-slate-400">
            Sincronizado às{" "}
            {new Date(data.generatedAt).toLocaleTimeString("pt-BR")}
          </div>
        </div>
      </header>

      {/* Faixa de indicadores gigantes */}
      <section className="my-5 grid grid-cols-5 gap-4">
        {[
          {
            label: "EM PRODUÇÃO",
            value: data.summary.inProgressOrders,
            accent: "border-sky-500 text-sky-400",
          },
          {
            label: "PLANEJADAS",
            value: data.summary.plannedOrders,
            accent: "border-slate-700 text-white",
          },
          {
            label: "PRODUÇÃO (UN)",
            value: `${data.summary.completedUnits}/${data.summary.plannedUnits}`,
            accent: "border-emerald-500 text-emerald-400",
          },
          {
            label: "BLOQUEADAS / PEND.",
            value: `${data.summary.blockedOrders} / ${data.summary.openIssuesCount}`,
            accent:
              data.summary.blockedOrders > 0
                ? "border-rose-500 text-rose-400"
                : "border-slate-700 text-slate-200",
          },
          {
            label: "CONCLUÍDAS",
            value: data.summary.completedOrders,
            accent: "border-teal-500 text-teal-300",
          },
        ].map((card) => (
          <div
            key={card.label}
            className={`rounded-2xl border-2 bg-slate-900 px-5 py-4 ${card.accent}`}
          >
            <div className="text-sm font-bold tracking-wider text-slate-400">
              {card.label}
            </div>
            <div className="mt-1 text-5xl font-black">{card.value}</div>
          </div>
        ))}
      </section>

      {/* Corpo principal em 3 colunas otimizadas para 16:9 */}
      <section className="grid flex-1 grid-cols-12 gap-5">
        {/* Coluna 1: Ordens Prioritárias */}
        <div className="col-span-5 rounded-3xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="mb-4 text-xl font-black tracking-wide text-amber-400">
            ORDENS PRIORITÁRIAS
          </h2>
          <div className="space-y-3">
            {data.priorityOrders.map((order) => (
              <div
                key={order.id}
                className={`rounded-2xl border-l-8 bg-slate-950 p-4 ${
                  order.status === "BLOCKED"
                    ? "border-rose-500"
                    : order.isDelayed
                    ? "border-amber-500"
                    : "border-sky-500"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xl font-black text-white">
                    {order.code}
                  </span>
                  <span className="rounded-lg bg-slate-800 px-3 py-1 text-sm font-extrabold text-amber-300">
                    {order.priority}
                  </span>
                </div>
                <div className="mt-1 truncate text-lg font-bold text-slate-200">
                  {order.title}
                </div>
                <div className="mt-2 flex items-center justify-between text-sm text-slate-400">
                  <span className="font-bold text-sky-300">
                    {order.publicStage} ({order.completedTasks}/
                    {order.totalTasks})
                  </span>
                  <span className={order.isDelayed ? "font-bold text-rose-400" : ""}>
                    <Clock className="mr-1 inline h-4 w-4" />
                    {new Date(order.promisedDeliveryDate).toLocaleDateString(
                      "pt-BR"
                    )}
                  </span>
                </div>
              </div>
            ))}
            {data.priorityOrders.length === 0 && (
              <p className="text-lg text-slate-500">
                Nenhuma ordem aberta no momento.
              </p>
            )}
          </div>
        </div>

        {/* Coluna 2: Ordens por Setor */}
        <div className="col-span-4 rounded-3xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="mb-4 text-xl font-black tracking-wide text-sky-400">
            CARGA POR SETOR
          </h2>
          <div className="space-y-4">
            {data.ordersBySector.map((sec) => (
              <div key={sec.sectorId} className="space-y-1.5">
                <div className="flex items-center justify-between text-lg font-bold">
                  <span>{sec.name}</span>
                  <span className="font-mono text-sky-300">
                    {sec.activeOrdersCount} ord. ({sec.utilizationPercent}%)
                  </span>
                </div>
                <div className="h-4 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(4, sec.utilizationPercent))}%`,
                      backgroundColor: sec.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Coluna 3: Alertas Operacionais + Entregas Programadas */}
        <div className="col-span-3 flex flex-col gap-5">
          <div className="flex-1 rounded-3xl border border-slate-800 bg-slate-900 p-5">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-black text-rose-400">
              <AlertTriangle className="h-6 w-6" /> ALERTAS
            </h2>
            <div className="space-y-2.5">
              {data.operationalAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="rounded-xl border border-rose-500/40 bg-rose-950/60 p-3"
                >
                  <div className="font-mono text-sm font-black text-rose-300">
                    {alert.orderCode} • {alert.severity}
                  </div>
                  <div className="text-base font-bold text-white">
                    {alert.title}
                  </div>
                </div>
              ))}
              {data.operationalAlerts.length === 0 && (
                <div className="rounded-xl bg-emerald-950/60 p-4 text-base font-bold text-emerald-300">
                  ✓ Sem alertas bloqueantes ativos
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 rounded-3xl border border-slate-800 bg-slate-900 p-5">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-black text-violet-300">
              <Truck className="h-6 w-6" /> ENTREGAS PROGRAMADAS
            </h2>
            <div className="space-y-2.5">
              {data.upcomingDeliveries.map((del) => (
                <div key={del.id} className="rounded-xl bg-slate-950 p-3">
                  <div className="font-mono text-sm font-black text-violet-300">
                    {del.orderCode} •{" "}
                    {new Date(del.scheduledDate).toLocaleDateString("pt-BR")}
                  </div>
                  <div className="truncate text-base font-bold text-white">
                    {del.orderTitle}
                  </div>
                  <div className="text-xs text-slate-400">{del.windowLabel}</div>
                </div>
              ))}
              {data.upcomingDeliveries.length === 0 && (
                <div className="text-sm text-slate-500">
                  Nenhuma entrega agendada para os próximos dias.
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function TvPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
          Carregando painel TV...
        </div>
      }
    >
      <TvBoardInner />
    </Suspense>
  );
}
