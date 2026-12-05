"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Layers,
  LogOut,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  Truck,
  Wrench,
} from "lucide-react";
import { LoginGate } from "@/components/auth/LoginGate";
import {
  Badge,
  Card,
  PriorityBadge,
  StatusBadge,
} from "@/components/ui/primitives";

interface SupervisorOverview {
  generatedAt: string;
  kpis: {
    totalOrders: number;
    plannedOrders: number;
    inProgressOrders: number;
    blockedOrders: number;
    delayedOrders: number;
    readyForDeliveryOrders: number;
    deliveryScheduledOrders: number;
    completedOrders: number;
    plannedUnits: number;
    completedUnits: number;
    openIssuesCount: number;
    pendingApprovalsCount: number;
    reworkTasksCount: number;
    onTimeRate: number | null;
    avgSatisfaction: number | null;
    surveysCount: number;
  };
  sectorCapacity: Array<{
    sectorId: string;
    name: string;
    code: string;
    color: string;
    dailyCapacityHours: number;
    allocatedHours: number;
    activeTasksCount: number;
    activeOrdersCount: number;
    utilizationPercent: number;
  }>;
  orders: Array<{
    id: string;
    code: string;
    status: string;
    priority: string;
    promisedDeliveryDate: string;
    estimatedCompletionDate: string;
    plannedStartDate: string;
    currentPublicStage?: { name: string } | null;
    commercialOrder: {
      orderNumber: string;
      title: string;
      customer: { name: string };
    };
    tasks: Array<{
      id: string;
      title: string;
      status: string;
      isRework: boolean;
      plannedQuantity: number;
      completedQuantity: number;
      assignedTo?: { id: string; name: string } | null;
      sector?: { name: string } | null;
    }>;
    issues: Array<{ id: string; title: string; severity: string }>;
    delivery?: {
      id: string;
      scheduledDate: string;
      windowLabel: string;
      status: string;
    } | null;
  }>;
  pendingCommercialOrders: Array<{
    id: string;
    orderNumber: string;
    title: string;
    promisedDeliveryDate: string;
    customer: { name: string };
  }>;
  openIssues: Array<{
    id: string;
    title: string;
    description: string;
    severity: string;
    isBlocking: boolean;
    createdAt: string;
    productionOrder: { id: string; code: string };
    task?: { id: string; title: string } | null;
    reportedBy?: { name: string } | null;
  }>;
  pendingApprovals: Array<{
    id: string;
    title: string;
    status: string;
    productionOrder: { id: string; code: string };
  }>;
  deliveries: Array<{
    id: string;
    scheduledDate: string;
    windowLabel: string;
    address: string;
    status: string;
    productionOrder: {
      id: string;
      code: string;
      status: string;
      commercialOrder: { title: string; customer: { name: string } };
    };
  }>;
  operators: Array<{ id: string; name: string; role: string }>;
  movements: Array<{
    id: string;
    actorName: string;
    action: string;
    fromStatus: string | null;
    toStatus: string | null;
    createdAt: string;
    productionOrder: { code: string };
    task?: { title: string } | null;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    body: string;
    status: string;
    createdAt: string;
  }>;
}

interface OrderDetailResponse {
  order: {
    id: string;
    code: string;
    qrCodePayload: string;
    status: string;
    promisedDeliveryDate: string;
    commercialOrder: { title: string; customer: { name: string } };
    tasks: Array<{
      id: string;
      title: string;
      status: string;
      isRework: boolean;
      assignedToId: string | null;
      plannedQuantity: number;
      completedQuantity: number;
      stageNode: { isQualityGate: boolean };
    }>;
    publicTimeline: Array<{
      id: string;
      title: string;
      message: string;
      createdAt: string;
    }>;
    delivery?: {
      scheduledDate: string;
      windowLabel: string;
      status: string;
      receivedByName: string | null;
    } | null;
    survey?: { rating: number; comment: string | null } | null;
  };
  qrCodeDataUrl: string;
}

export default function SupervisorPage() {
  const [data, setData] = useState<SupervisorOverview | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orderDetail, setOrderDetail] = useState<OrderDetailResponse | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [newPortalLink, setNewPortalLink] = useState<{
    code: string;
    path: string;
    qr: string;
  } | null>(null);
  const [resolutionText, setResolutionText] = useState<Record<string, string>>({});
  const [scheduleDate, setScheduleDate] = useState(
    new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10)
  );
  const [scheduleAddress, setScheduleAddress] = useState(
    "Av. Paulista, 1200 — São Paulo/SP"
  );
  const [delayReason, setDelayReason] = useState("");
  const [newPromisedDate, setNewPromisedDate] = useState("");
  const [activeView, setActiveView] = useState<
    "kanban" | "planning" | "issues" | "capacity" | "deliveries" | "history"
  >("kanban");

  const [weekOffset, setWeekOffset] = useState(0);
  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/supervisor/overview", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        setData(null);
      } else if (res.ok) {
        setAuthRequired(false);
        setData(await res.json());
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadOrderDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/supervisor/orders/${id}`, {
      cache: "no-store",
    });
    if (res.ok) {
      setOrderDetail(await res.json());
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  // Polling inteligente compatível com Neon + Vercel (pausa em aba oculta)
  useEffect(() => {
    if (authRequired) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadOverview(true);
        if (selectedOrderId) loadOrderDetail(selectedOrderId);
      }
    }, 8000);
    return () => clearInterval(interval);
  }, [authRequired, loadOverview, selectedOrderId, loadOrderDetail]);

  async function handleCreateProductionOrder(commercialOrderId: string) {
    const res = await fetch("/api/supervisor/production-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commercialOrderId, priority: "HIGH" }),
    });
    const body = await res.json();
    if (!res.ok) {
      setBanner(`Erro: ${body.error}`);
      return;
    }
    setNewPortalLink({
      code: body.order.code,
      path: body.portalPath,
      qr: body.qrCodeDataUrl,
    });
    setBanner(
      `Ordem ${body.order.code} criada! Tarefas distribuídas automaticamente conforme o fluxo publicado.`
    );
    loadOverview(true);
  }

  async function handleResolveIssue(issueId: string) {
    const notes =
      resolutionText[issueId]?.trim() ||
      "Bloqueio resolvido pelo supervisor e etapa liberada.";
    const res = await fetch(`/api/supervisor/issues/${issueId}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resolutionNotes: notes }),
    });
    if (res.ok) {
      setBanner("Bloqueio resolvido e ordem desbloqueada.");
      loadOverview(true);
      if (selectedOrderId) loadOrderDetail(selectedOrderId);
    }
  }

  async function handleReassign(
    orderId: string,
    taskId: string,
    assignedToId: string
  ) {
    const res = await fetch(`/api/supervisor/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "REASSIGN_TASK",
        taskId,
        assignedToId: assignedToId || null,
      }),
    });
    if (!res.ok) {
      setBanner("Não foi possível reatribuir a tarefa. Confira as permissões e tente novamente.");
      return;
    }
    setBanner("Tarefa reatribuída com sucesso.");
    loadOrderDetail(orderId);
    loadOverview(true);
  }

  async function handleQuality(taskId: string, result: "APPROVED" | "REJECTED") {
    const res = await fetch("/api/supervisor/quality", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taskId,
        result,
        notes:
          result === "REJECTED"
            ? "Reprovado na inspeção de qualidade — retrabalho obrigatório."
            : "Aprovado no controle de qualidade.",
      }),
    });
    if (res.ok) {
      setBanner(
        result === "REJECTED"
          ? "Qualidade reprovada: tarefa de retrabalho gerada automaticamente."
          : "Inspeção de qualidade aprovada."
      );
      if (selectedOrderId) loadOrderDetail(selectedOrderId);
      loadOverview(true);
    }
  }

  async function handleScheduleDelivery(orderId: string) {
    const res = await fetch("/api/supervisor/deliveries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productionOrderId: orderId,
        scheduledDate: new Date(`${scheduleDate}T10:00:00`).toISOString(),
        windowLabel: "09:00 - 12:00",
        address: scheduleAddress,
        installerTeam: "Equipe Instalação A",
      }),
    });
    if (res.ok) {
      setBanner("Entrega agendada e cliente notificado para confirmação.");
      loadOrderDetail(orderId);
      loadOverview(true);
    }
  }

  async function handleCompleteOrder(orderId: string) {
    const res = await fetch("/api/supervisor/deliveries", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productionOrderId: orderId }),
    });
    if (res.ok) {
      setBanner("Ordem concluída! Pesquisa de satisfação liberada no portal do cliente.");
      loadOrderDetail(orderId);
      loadOverview(true);
    }
  }

  async function handleUpdatePromisedDate(orderId: string) {
    if (!newPromisedDate || !delayReason.trim()) return;
    const res = await fetch(`/api/supervisor/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "UPDATE_PROMISED_DATE",
        newPromisedDate: new Date(`${newPromisedDate}T18:00:00`).toISOString(),
        reason: delayReason,
      }),
    });
    if (res.ok) {
      setBanner(
        "Prazo prometido atualizado e comunicado transparentemente no portal do cliente."
      );
      setDelayReason("");
      loadOrderDetail(orderId);
      loadOverview(true);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthRequired(true);
    setData(null);
  }

  if (authRequired) {
    const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
    return (
      <LoginGate
        title="Torre de Controle do Supervisor"
        subtitle="Gestão operacional em tempo real (/supervisor)"
        defaultEmail={isDemo ? "supervisor@aurora.com.br" : ""}
        defaultPassword={isDemo ? "Aurora@2026" : ""}
        accentClass="bg-sky-700 hover:bg-sky-600"
        onSuccess={() => loadOverview()}
        extraHint={
          isDemo ? "Modo demonstração ativo: supervisor@aurora.com.br" : undefined
        }
      />
    );
  }

  if (loading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Carregando torre de controle operacional...
      </div>
    );
  }

  const kanbanColumns = [
    { key: "PLANNED", title: "Planejadas", statuses: ["PLANNED"] },
    { key: "IN_PROGRESS", title: "Em Produção", statuses: ["IN_PROGRESS"] },
    { key: "BLOCKED", title: "Bloqueadas", statuses: ["BLOCKED"] },
    {
      key: "DELIVERY",
      title: "Prontas / Agendadas",
      statuses: ["READY_FOR_DELIVERY", "DELIVERY_SCHEDULED"],
    },
    { key: "COMPLETED", title: "Concluídas", statuses: ["COMPLETED"] },
  ];

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500 text-white">
              <ClipboardCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold">
                Torre de Controle Operacional
              </h1>
              <p className="text-xs text-slate-400">
                Polling inteligente (8s) • Última atualização:{" "}
                {new Date(data.generatedAt).toLocaleTimeString("pt-BR")}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              onClick={() => loadOverview(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Atualizar
            </button>
            <Link
              href="/operacao"
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-amber-300 hover:bg-slate-700"
            >
              /operacao
            </Link>
            <Link
              href="/tv"
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-sky-300 hover:bg-slate-700"
            >
              /tv
            </Link>
            <Link
              href="/admin"
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
            >
              /admin
            </Link>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600/20 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-600/30"
            >
              <LogOut className="h-3.5 w-3.5" /> Sair
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-5 px-5 py-5">
        {banner && (
          <div className="flex items-center justify-between rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-900">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="text-xs underline">
              Fechar
            </button>
          </div>
        )}

        {newPortalLink && (
          <Card className="flex flex-wrap items-center justify-between gap-4 border-emerald-300 bg-emerald-50 p-4">
            <div className="space-y-1 text-sm">
              <div className="font-bold text-emerald-900">
                Ordem {newPortalLink.code} pronta para o chão de fábrica e cliente!
              </div>
              <div className="text-xs text-emerald-800">
                Link exclusivo do cliente (armazenado com hash seguro):{" "}
                <Link
                  href={newPortalLink.path}
                  target="_blank"
                  className="font-mono font-bold underline"
                >
                  {newPortalLink.path}
                </Link>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={newPortalLink.qr}
              alt="QR Code da Ordem"
              className="h-24 w-24 rounded-lg border border-emerald-200 bg-white p-1"
            />
          </Card>
        )}

        {/* KPIs reais calculados diretamente do PostgreSQL */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {[
            {
              label: "Em Produção",
              value: data.kpis.inProgressOrders,
              sub: `${data.kpis.plannedOrders} planejada(s)`,
              tone: "text-sky-700",
            },
            {
              label: "Bloqueadas",
              value: data.kpis.blockedOrders,
              sub: `${data.kpis.openIssuesCount} ocorrência(s) aberta(s)`,
              tone: data.kpis.blockedOrders > 0 ? "text-rose-600" : "text-slate-800",
            },
            {
              label: "Atrasadas",
              value: data.kpis.delayedOrders,
              sub:
                data.kpis.onTimeRate !== null
                  ? `Pontualidade: ${data.kpis.onTimeRate}%`
                  : "Sem entregas fechadas",
              tone: data.kpis.delayedOrders > 0 ? "text-amber-600" : "text-slate-800",
            },
            {
              label: "Unidades",
              value: `${data.kpis.completedUnits}/${data.kpis.plannedUnits}`,
              sub: `${data.kpis.reworkTasksCount} retrabalho(s)`,
              tone: "text-slate-900",
            },
            {
              label: "Aprovações",
              value: data.kpis.pendingApprovalsCount,
              sub: "Aguardando cliente",
              tone: "text-violet-700",
            },
            {
              label: "Satisfação",
              value:
                data.kpis.avgSatisfaction !== null
                  ? `${data.kpis.avgSatisfaction} ★`
                  : "—",
              sub: `${data.kpis.surveysCount} avaliação(ões)`,
              tone: "text-emerald-700",
            },
          ].map((kpi) => (
            <Card key={kpi.label} className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {kpi.label}
              </div>
              <div className={`mt-1 text-2xl font-extrabold ${kpi.tone}`}>
                {kpi.value}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{kpi.sub}</div>
            </Card>
          ))}
        </div>

        {/* Pedidos Comerciais Aguardando Abertura de Ordem */}
        {data.pendingCommercialOrders.length > 0 && (
          <Card className="border-sky-200 bg-sky-50/70 p-4">
            <div className="mb-2 text-xs font-bold uppercase tracking-wide text-sky-900">
              Pedidos Comerciais Prontos para Virar Ordem de Produção (
              {data.pendingCommercialOrders.length})
            </div>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {data.pendingCommercialOrders.map((co) => (
                <div
                  key={co.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-white p-3"
                >
                  <div className="text-xs">
                    <div className="font-mono font-bold text-slate-500">
                      {co.orderNumber}
                    </div>
                    <div className="font-bold text-slate-900">{co.title}</div>
                    <div className="text-slate-500">
                      {co.customer.name} • Prazo:{" "}
                      {new Date(co.promisedDeliveryDate).toLocaleDateString(
                        "pt-BR"
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => handleCreateProductionOrder(co.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    <PlayCircle className="h-4 w-4" /> Gerar OP
                  </button>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Abas operacionais */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: "kanban", label: "Kanban de Ordens", icon: Layers },
            { id: "planning", label: "Planejamento semanal", icon: Calendar },
            {
              id: "issues",
              label: `Ocorrências & Bloqueios (${data.openIssues.length})`,
              icon: AlertTriangle,
            },
            { id: "capacity", label: "Capacidade por Setor", icon: Wrench },
            { id: "deliveries", label: "Calendário de Entregas", icon: Calendar },
            { id: "history", label: "Movimentações & Alertas", icon: Bell },
          ].map((v) => {
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                onClick={() =>
                  setActiveView(
                    v.id as
                      | "kanban"
                      | "planning"
                      | "issues"
                      | "capacity"
                      | "deliveries"
                      | "history"
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  activeView === v.id
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-4 w-4" />
                {v.label}
              </button>
            );
          })}
        </div>

        {activeView === "planning" && (() => {
          const monday = new Date();
          monday.setHours(0, 0, 0, 0);
          monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7 + weekOffset * 7);
          const days = Array.from({ length: 7 }, (_, index) => {
            const start = new Date(monday);
            start.setDate(start.getDate() + index);
            const end = new Date(start);
            end.setDate(end.getDate() + 1);
            return { start, end };
          });
          const orders = data.orders.filter((order) => {
            const start = new Date(order.plannedStartDate);
            const end = new Date(order.estimatedCompletionDate);
            return !["CANCELLED", "COMPLETED"].includes(order.status) &&
              start < days[6].end && end >= days[0].start;
          });
          return (
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="font-bold text-slate-900">Cronograma semanal de ordens</h2>
                  <p className="text-xs text-slate-500">Datas planejadas registradas no sistema. Não representa capacidade reservada.</p></div>
                <div className="flex items-center gap-2 text-sm">
                  <button type="button" aria-label="Semana anterior" onClick={() => setWeekOffset((v) => v - 1)} className="rounded border px-3 py-2">←</button>
                  <button type="button" onClick={() => setWeekOffset(0)} className="rounded border px-3 py-2">Hoje</button>
                  <button type="button" aria-label="Próxima semana" onClick={() => setWeekOffset((v) => v + 1)} className="rounded border px-3 py-2">→</button>
                </div>
              </div>
              <p className="mb-3 text-sm font-medium">{days[0].start.toLocaleDateString("pt-BR")} a {days[6].start.toLocaleDateString("pt-BR")}</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] border-collapse text-xs">
                  <thead><tr><th className="border p-2 text-left">Ordem / situação</th>{days.map(({ start }) => <th key={start.toISOString()} className="border p-2">{start.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" })}</th>)}</tr></thead>
                  <tbody>{orders.map((order) => {
                    const start = new Date(order.plannedStartDate);
                    const end = new Date(order.estimatedCompletionDate);
                    const late = new Date(order.promisedDeliveryDate) < new Date();
                    return <tr key={order.id}>
                      <th scope="row" className="border p-2 text-left font-normal"><span className="font-bold">{order.code}</span><div>{order.commercialOrder.title}</div><StatusBadge status={order.status} />{late && <span className="ml-1 font-bold text-rose-700">Atrasada</span>}</th>
                      {days.map((day) => {
                        const active = start < day.end && end >= day.start;
                        return <td key={day.start.toISOString()} className="border p-1">{active && <div aria-label="Produção planejada" className={`h-7 rounded ${order.status === "BLOCKED" ? "bg-amber-500" : late ? "bg-rose-600" : "bg-sky-600"}`} />}</td>;
                      })}
                    </tr>;
                  })}</tbody>
                </table>
              </div>
              {!orders.length && <p className="py-6 text-center text-sm text-slate-500">Nenhuma ordem ativa planejada para esta semana.</p>}
              <p className="mt-3 text-xs text-slate-500">Azul: planejada · Amarelo: bloqueada · Vermelho: prazo prometido vencido.</p>
            </Card>
          );
        })()}

        {activeView === "kanban" && (
          <div className="grid gap-4 lg:grid-cols-5">
            {kanbanColumns.map((col) => {
              const colOrders = data.orders.filter((o) =>
                col.statuses.includes(o.status)
              );
              return (
                <div
                  key={col.key}
                  className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      {col.title}
                    </h3>
                    <Badge tone={col.key === "BLOCKED" ? "danger" : "neutral"}>
                      {colOrders.length}
                    </Badge>
                  </div>
                  <div className="space-y-2.5">
                    {colOrders.map((order) => {
                      const doneTasks = order.tasks.filter(
                        (t) => t.status === "COMPLETED"
                      ).length;
                      const isLate =
                        order.status !== "COMPLETED" &&
                        new Date(order.promisedDeliveryDate) < new Date();
                      return (
                        <button
                          key={order.id}
                          onClick={() => {
                            setSelectedOrderId(order.id);
                            loadOrderDetail(order.id);
                          }}
                          className={`w-full rounded-xl border bg-white p-3 text-left shadow-xs transition hover:border-sky-400 ${
                            selectedOrderId === order.id
                              ? "border-sky-500 ring-2 ring-sky-100"
                              : "border-slate-200"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {order.code}
                            </span>
                            <PriorityBadge priority={order.priority} />
                          </div>
                          <div className="mt-1 text-xs font-semibold text-slate-800 line-clamp-2">
                            {order.commercialOrder.title}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500">
                            {order.commercialOrder.customer.name}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px]">
                            <span className="font-medium text-sky-700">
                              {doneTasks}/{order.tasks.length} etapas
                            </span>
                            <span
                              className={
                                isLate
                                  ? "font-bold text-rose-600"
                                  : "text-slate-500"
                              }
                            >
                              <Clock className="mr-0.5 inline h-3 w-3" />
                              {new Date(
                                order.promisedDeliveryDate
                              ).toLocaleDateString("pt-BR")}
                            </span>
                          </div>
                          {order.issues.length > 0 && (
                            <div className="mt-2 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700">
                              ⚠ {order.issues[0].title}
                            </div>
                          )}
                        </button>
                      );
                    })}
                    {colOrders.length === 0 && (
                      <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                        Sem ordens
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Painel de Detalhes da Ordem Selecionada */}
        {orderDetail && (
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-lg font-extrabold text-slate-900">
                    {orderDetail.order.code}
                  </span>
                  <StatusBadge status={orderDetail.order.status} />
                </div>
                <div className="text-sm font-semibold text-slate-800">
                  {orderDetail.order.commercialOrder.title} —{" "}
                  {orderDetail.order.commercialOrder.customer.name}
                </div>
                <div className="text-xs text-slate-500">
                  QR Payload:{" "}
                  <span className="font-mono">
                    {orderDetail.order.qrCodePayload}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={orderDetail.qrCodeDataUrl}
                  alt="QR Code"
                  className="h-20 w-20 rounded-lg border border-slate-200 p-1"
                />
                <div className="space-y-1.5 text-xs">
                  <button
                    onClick={() => handleScheduleDelivery(orderDetail.order.id)}
                    className="flex w-full items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 font-semibold text-white hover:bg-violet-700"
                  >
                    <Truck className="h-3.5 w-3.5" /> Agendar Entrega
                  </button>
                  <button
                    onClick={() => handleCompleteOrder(orderDetail.order.id)}
                    className="flex w-full items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Concluir Ordem
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-4 grid gap-6 lg:grid-cols-3">
              {/* Tarefas + Reatribuição + Qualidade */}
              <div className="space-y-2 lg:col-span-2">
                <h4 className="text-xs font-bold uppercase text-slate-500">
                  Etapas Internas, Atribuição e Controle de Qualidade
                </h4>
                {orderDetail.order.tasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {task.title}
                        </span>
                        <StatusBadge status={task.status} />
                        {task.isRework && <Badge tone="danger">Retrabalho</Badge>}
                      </div>
                      <div className="text-slate-500">
                        Produção: {task.completedQuantity}/{task.plannedQuantity}{" "}
                        un
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={task.assignedToId ?? ""}
                        onChange={(e) =>
                          handleReassign(
                            orderDetail.order.id,
                            task.id,
                            e.target.value
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">Sem operador</option>
                        {data.operators.map((op) => (
                          <option key={op.id} value={op.id}>
                            {op.name}
                          </option>
                        ))}
                      </select>

                      {task.status === "COMPLETED" && (
                        <>
                          <button
                            onClick={() => handleQuality(task.id, "APPROVED")}
                            className="rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            Aprovar CQ
                          </button>
                          <button
                            onClick={() => handleQuality(task.id, "REJECTED")}
                            className="rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            Reprovar / Retrabalho
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Timeline Pública + Ajuste de Prazo Transparente */}
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-2">
                  <div className="font-bold text-slate-800">
                    Ajustar Prazo Prometido (Comunicação Obrigatória)
                  </div>
                  <input
                    type="date"
                    value={newPromisedDate}
                    onChange={(e) => setNewPromisedDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <input
                    value={delayReason}
                    onChange={(e) => setDelayReason(e.target.value)}
                    placeholder="Motivo claro para o cliente"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <button
                    onClick={() => handleUpdatePromisedDate(orderDetail.order.id)}
                    className="w-full rounded-lg bg-amber-600 py-1.5 font-semibold text-white hover:bg-amber-700"
                  >
                    Atualizar Prazo e Notificar Cliente
                  </button>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase text-slate-500">
                    Timeline Pública Visível ao Cliente
                  </h4>
                  <div className="space-y-2">
                    {orderDetail.order.publicTimeline.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-slate-200 p-2.5 text-xs"
                      >
                        <div className="font-bold text-slate-900">
                          {entry.title}
                        </div>
                        <div className="text-slate-600">{entry.message}</div>
                        <div className="mt-1 text-[10px] text-slate-400">
                          {new Date(entry.createdAt).toLocaleString("pt-BR")}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </Card>
        )}

        {activeView === "issues" && (
          <Card className="p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldAlert className="h-4 w-4 text-rose-600" /> Gestão de
              Ocorrências e Bloqueios Abertos
            </h2>
            {data.openIssues.length === 0 ? (
              <p className="text-sm text-slate-500">
                Nenhuma ocorrência aberta no momento.
              </p>
            ) : (
              <div className="space-y-3">
                {data.openIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">
                          {issue.productionOrder.code}
                        </span>
                        <Badge tone="danger">{issue.severity}</Badge>
                        {issue.isBlocking && (
                          <Badge tone="danger">BLOQUEANTE</Badge>
                        )}
                      </div>
                      <span className="text-slate-500">
                        Reportado por {issue.reportedBy?.name || "Operador"} em{" "}
                        {new Date(issue.createdAt).toLocaleString("pt-BR")}
                      </span>
                    </div>
                    <div className="mt-1.5 text-sm font-bold text-slate-900">
                      {issue.title}
                    </div>
                    <p className="mt-0.5 text-slate-700">{issue.description}</p>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        value={resolutionText[issue.id] || ""}
                        onChange={(e) =>
                          setResolutionText((prev) => ({
                            ...prev,
                            [issue.id]: e.target.value,
                          }))
                        }
                        placeholder="Descreva a ação corretiva para desbloquear..."
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2"
                      />
                      <button
                        onClick={() => handleResolveIssue(issue.id)}
                        className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
                      >
                        Resolver e Desbloquear
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        {activeView === "capacity" && (
          <Card className="p-5">
            <h2 className="mb-4 text-sm font-bold text-slate-900">
              Capacidade Planejada vs Carga Ativa por Setor
            </h2>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {data.sectorCapacity.map((sec) => (
                <div
                  key={sec.sectorId}
                  className="rounded-xl border border-slate-200 p-4 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{sec.name}</span>
                    <Badge
                      tone={
                        sec.utilizationPercent > 90
                          ? "danger"
                          : sec.utilizationPercent > 70
                          ? "warning"
                          : "success"
                      }
                    >
                      {sec.utilizationPercent}% carga
                    </Badge>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, sec.utilizationPercent)}%`,
                        backgroundColor: sec.color,
                      }}
                    />
                  </div>
                  <div className="mt-2 flex justify-between text-slate-500">
                    <span>
                      {sec.allocatedHours}h / {sec.dailyCapacityHours}h dia
                    </span>
                    <span>
                      {sec.activeOrdersCount} ordens • {sec.activeTasksCount}{" "}
                      tarefas
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {activeView === "deliveries" && (
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Calendário de Entregas e Instalações
              </h2>
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
                <input
                  value={scheduleAddress}
                  onChange={(e) => setScheduleAddress(e.target.value)}
                  className="w-64 rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="space-y-2.5">
              {data.deliveries.map((del) => (
                <div
                  key={del.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        {del.productionOrder.code}
                      </span>
                      <StatusBadge status={del.status} />
                    </div>
                    <div className="mt-1 font-semibold text-slate-800">
                      {del.productionOrder.commercialOrder.title} —{" "}
                      {del.productionOrder.commercialOrder.customer.name}
                    </div>
                    <div className="text-slate-500">
                      {new Date(del.scheduledDate).toLocaleDateString("pt-BR")} (
                      {del.windowLabel}) • {del.address}
                    </div>
                  </div>
                  {del.status !== "COMPLETED" && (
                    <button
                      onClick={() => handleCompleteOrder(del.productionOrder.id)}
                      className="rounded-xl bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700"
                    >
                      Confirmar Entrega & Concluir
                    </button>
                  )}
                </div>
              ))}
              {data.deliveries.length === 0 && (
                <p className="text-xs text-slate-500">
                  Nenhuma entrega agendada ainda. Selecione uma ordem no Kanban
                  para agendar.
                </p>
              )}
            </div>
          </Card>
        )}

        {activeView === "history" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Notificações Internas do Supervisor
              </h2>
              <div className="space-y-2 text-xs">
                {data.notifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-slate-200 p-3"
                  >
                    <div className="font-bold text-slate-900">{n.title}</div>
                    <div className="text-slate-600">{n.body}</div>
                    <div className="mt-1 text-[10px] text-slate-400">
                      {new Date(n.createdAt).toLocaleString("pt-BR")}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Histórico Auditável de Movimentações
              </h2>
              <div className="space-y-2 text-xs">
                {data.movements.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-2.5"
                  >
                    <div>
                      <span className="font-mono font-bold text-slate-900">
                        {m.productionOrder.code}
                      </span>{" "}
                      • <span className="font-semibold">{m.action}</span>
                      {m.task ? ` (${m.task.title})` : ""}
                      <div className="text-slate-500">Por {m.actorName}</div>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(m.createdAt).toLocaleTimeString("pt-BR")}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
