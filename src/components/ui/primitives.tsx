import React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: Array<string | false | null | undefined>) {
  return twMerge(clsx(inputs));
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: "neutral" | "info" | "success" | "warning" | "danger" | "purple";
  className?: string;
}) {
  const tones: Record<string, string> = {
    neutral: "bg-slate-100 text-slate-700 border-slate-200",
    info: "bg-sky-50 text-sky-700 border-sky-200",
    success: "bg-emerald-50 text-emerald-700 border-emerald-200",
    warning: "bg-amber-50 text-amber-800 border-amber-200",
    danger: "bg-rose-50 text-rose-700 border-rose-200",
    purple: "bg-violet-50 text-violet-700 border-violet-200",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200 bg-white shadow-sm",
        className
      )}
    >
      {children}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" | "purple" }> = {
    PLANNED: { label: "Planejada", tone: "neutral" },
    READY: { label: "Pronta", tone: "info" },
    LOCKED: { label: "Aguardando", tone: "neutral" },
    IN_PROGRESS: { label: "Em andamento", tone: "info" },
    PAUSED: { label: "Pausada", tone: "warning" },
    BLOCKED: { label: "Bloqueada", tone: "danger" },
    READY_FOR_DELIVERY: { label: "Pronta p/ entrega", tone: "purple" },
    DELIVERY_SCHEDULED: { label: "Entrega agendada", tone: "purple" },
    COMPLETED: { label: "Concluída", tone: "success" },
    REJECTED: { label: "Reprovada", tone: "danger" },
    CANCELLED: { label: "Cancelada", tone: "neutral" },
    OPEN: { label: "Aberta", tone: "danger" },
    RESOLVED: { label: "Resolvida", tone: "success" },
    PENDING: { label: "Pendente", tone: "warning" },
    APPROVED: { label: "Aprovado", tone: "success" },
    CHANGES_REQUESTED: { label: "Alteração solicitada", tone: "warning" },
    SCHEDULED: { label: "Agendada", tone: "info" },
    CUSTOMER_CONFIRMED: { label: "Confirmada pelo cliente", tone: "success" },
    RESCHEDULE_REQUESTED: { label: "Reagendamento solicitado", tone: "warning" },
  };
  const cfg = map[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const map: Record<string, { label: string; tone: "neutral" | "info" | "warning" | "danger" }> = {
    LOW: { label: "Baixa", tone: "neutral" },
    NORMAL: { label: "Normal", tone: "info" },
    HIGH: { label: "Alta", tone: "warning" },
    URGENT: { label: "Urgente", tone: "danger" },
  };
  const cfg = map[priority] ?? { label: priority, tone: "neutral" as const };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
