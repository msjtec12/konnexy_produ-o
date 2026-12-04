"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  CalendarCheck,
  CheckCircle2,
  FileCheck2,
  Info,
  MessageSquare,
  Package,
  Send,
  ShieldCheck,
  Star,
  Truck,
} from "lucide-react";
import { Badge, Card, StatusBadge } from "@/components/ui/primitives";

interface PortalData {
  branding: {
    companyName: string;
    logoUrl: string | null;
    primaryColor: string;
    accentColor: string;
  };
  order: {
    code: string;
    orderNumber: string;
    title: string;
    description: string | null;
    customerFirstName: string;
    products: Array<{ name: string; sku?: string; quantity: number; unit: string }>;
    status: string;
    promisedDeliveryDate: string;
    estimatedCompletionDate: string;
    completedAt: string | null;
  };
  progress: {
    basis: string;
    completedStages: number;
    totalStages: number;
    currentStageId: string | null;
    currentStageName: string;
    disclaimer: string;
  };
  publicStages: Array<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    color: string;
    state: "COMPLETED" | "CURRENT" | "UPCOMING";
  }>;
  timeline: Array<{
    id: string;
    title: string;
    message: string;
    eventType: string;
    createdAt: string;
  }>;
  authorizedMedia: Array<{
    id: string;
    kind: string;
    title: string;
    fileUrl: string;
    mimeType: string;
    createdAt: string;
  }>;
  approvals: Array<{
    id: string;
    title: string;
    documentUrl: string | null;
    status: string;
    customerNotes: string | null;
    respondedAt: string | null;
  }>;
  delivery: {
    id: string;
    scheduledDate: string;
    windowLabel: string;
    address: string;
    status: string;
    customerConfirmedAt: string | null;
    receivedConfirmedAt: string | null;
    receivedByName: string | null;
  } | null;
  survey: {
    rating: number;
    comment: string | null;
    submittedAt: string;
  } | null;
  supportMessages: Array<{
    id: string;
    senderType: string;
    senderName: string;
    message: string;
    createdAt: string;
  }>;
}

export default function CustomerPortalPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || "";

  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [verificationCode, setVerificationCode] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const [approvalNotes, setApprovalNotes] = useState("");
  const [receivedByName, setReceivedByName] = useState("");
  const [rating, setRating] = useState(5);
  const [surveyComment, setSurveyComment] = useState("");
  const [chatText, setChatText] = useState("");

  const loadPortal = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Link de acompanhamento inválido.");
        setData(null);
      } else {
        setError(null);
        setData(json);
      }
    } catch {
      setError("Erro ao carregar acompanhamento do pedido.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  async function submitSensitiveAction(action: Record<string, unknown>) {
    setFeedback(null);
    if (verificationCode.trim().length < 4) {
      setFeedback(
        "Informe o código de verificação (4 dígitos) antes de confirmar esta ação."
      );
      return;
    }

    const res = await fetch(`/api/portal/${encodeURIComponent(token)}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        verificationCode: verificationCode.trim(),
        action,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      setFeedback(`Erro: ${body.error}`);
      return;
    }
    setFeedback("Ação confirmada e registrada com segurança!");
    loadPortal();
  }

  async function sendChatMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!chatText.trim()) return;
    const res = await fetch(
      `/api/portal/${encodeURIComponent(token)}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: chatText }),
      }
    );
    if (res.ok) {
      setChatText("");
      loadPortal();
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Carregando acompanhamento do seu pedido...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <Card className="max-w-md p-6 text-center">
          <h1 className="text-lg font-bold text-slate-900">
            Acesso indisponível
          </h1>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
        </Card>
      </div>
    );
  }

  const stageRatio =
    data.progress.totalStages > 0
      ? Math.round(
          (data.progress.completedStages / data.progress.totalStages) * 100
        )
      : 0;

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      {/* Header White-Label */}
      <header
        className="text-white"
        style={{ backgroundColor: data.branding.primaryColor }}
      >
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-5 py-6">
          <div className="flex items-center gap-3">
            {data.branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.branding.logoUrl}
                alt={data.branding.companyName}
                className="h-11 w-11 rounded-xl bg-white object-contain p-1"
              />
            ) : (
              <div
                className="flex h-11 w-11 items-center justify-center rounded-xl text-white font-extrabold"
                style={{ backgroundColor: data.branding.accentColor }}
              >
                <Package className="h-6 w-6" />
              </div>
            )}
            <div>
              <div className="text-xs uppercase tracking-wider text-white/70">
                Acompanhamento de Pedido
              </div>
              <h1 className="text-lg font-extrabold">
                {data.branding.companyName}
              </h1>
            </div>
          </div>

          <div className="text-right text-xs">
            <div className="font-mono text-sm font-bold">{data.order.code}</div>
            <div className="text-white/75">
              Pedido {data.order.orderNumber}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-5 -mt-4">
        {/* Card de Status Principal estilo rastreamento e-commerce */}
        <Card className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-500">
                Olá, {data.order.customerFirstName}!
              </p>
              <h2 className="mt-0.5 text-xl font-extrabold text-slate-900">
                {data.order.title}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Etapa atual:{" "}
                <span
                  className="font-bold"
                  style={{ color: data.branding.accentColor }}
                >
                  {data.progress.currentStageName}
                </span>
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-4 py-2.5 text-right border border-slate-200">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Previsão de Entrega
              </div>
              <div className="text-base font-extrabold text-slate-900">
                {new Date(data.order.promisedDeliveryDate).toLocaleDateString(
                  "pt-BR"
                )}
              </div>
            </div>
          </div>

          {/* Barra de etapas públicas reais (com aviso transparente) */}
          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>
                Etapas públicas concluídas: {data.progress.completedStages} de{" "}
                {data.progress.totalStages}
              </span>
              <span>
                {data.progress.completedStages}/{data.progress.totalStages} etapas
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${stageRatio}%`,
                  backgroundColor: data.branding.accentColor,
                }}
              />
            </div>
            <div className="mt-2 flex items-start gap-1.5 text-[11px] text-slate-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>{data.progress.disclaimer}</span>
            </div>
          </div>

          {/* Stepper visual de etapas públicas */}
          <div className="mt-6 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {data.publicStages.map((stage, idx) => (
              <div
                key={stage.id}
                className={`rounded-xl border p-3 text-xs ${
                  stage.state === "COMPLETED"
                    ? "border-emerald-200 bg-emerald-50/70"
                    : stage.state === "CURRENT"
                    ? "border-sky-400 bg-sky-50 ring-2 ring-sky-100"
                    : "border-slate-200 bg-white opacity-60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold text-slate-500">
                    0{idx + 1}
                  </span>
                  {stage.state === "COMPLETED" && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  )}
                </div>
                <div className="mt-1 font-bold text-slate-900">{stage.name}</div>
              </div>
            ))}
          </div>
        </Card>

        {/* Verificação adicional para ações sensíveis */}
        <Card className="border-sky-200 bg-sky-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-sky-900">
              <ShieldCheck className="h-5 w-5 text-sky-700" />
              <div>
                <div className="font-bold">
                  Verificação de segurança para ações sensíveis
                </div>
                <div className="text-sky-800">
                  Para aprovar projetos, confirmar entrega, recebimento ou
                  avaliar, digite seu código de 4 dígitos.
                </div>
              </div>
            </div>
            <input
              value={verificationCode}
              onChange={(e) => setVerificationCode(e.target.value)}
              placeholder="Código (ex: 4321)"
              maxLength={8}
              className="w-40 rounded-xl border border-sky-300 bg-white px-3.5 py-2 text-center font-mono text-sm font-bold text-slate-900"
            />
          </div>
          {feedback && (
            <div className="mt-3 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 border border-sky-200">
              {feedback}
            </div>
          )}
        </Card>

        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            {/* Agendamento e Confirmação de Entrega / Recebimento */}
            {data.delivery && (
              <Card className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Truck className="h-4 w-4 text-violet-600" /> Entrega e
                    Instalação
                  </h3>
                  <StatusBadge status={data.delivery.status} />
                </div>
                <div className="text-xs text-slate-700 space-y-1">
                  <div>
                    <strong>Data agendada:</strong>{" "}
                    {new Date(data.delivery.scheduledDate).toLocaleDateString(
                      "pt-BR"
                    )}{" "}
                    ({data.delivery.windowLabel})
                  </div>
                  <div>
                    <strong>Endereço:</strong> {data.delivery.address}
                  </div>
                </div>

                {data.delivery.status === "SCHEDULED" && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() =>
                        submitSensitiveAction({
                          type: "CONFIRM_DELIVERY",
                          confirmed: true,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CalendarCheck className="h-4 w-4" /> Confirmar
                      Agendamento
                    </button>
                    <button
                      onClick={() =>
                        submitSensitiveAction({
                          type: "CONFIRM_DELIVERY",
                          confirmed: false,
                          notes: "Preciso de outro horário para entrega.",
                        })
                      }
                      className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                    >
                      Solicitar Nova Data
                    </button>
                  </div>
                )}

                {data.order.status === "COMPLETED" &&
                  !data.delivery.receivedConfirmedAt && (
                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      <input
                        value={receivedByName}
                        onChange={(e) => setReceivedByName(e.target.value)}
                        placeholder="Nome de quem recebeu"
                        className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                      <button
                        onClick={() =>
                          submitSensitiveAction({
                            type: "CONFIRM_RECEIPT",
                            receivedByName:
                              receivedByName || data.order.customerFirstName,
                          })
                        }
                        className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
                      >
                        Confirmar Recebimento
                      </button>
                    </div>
                  )}

                {data.delivery.receivedConfirmedAt && (
                  <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                    ✓ Recebimento confirmado por {data.delivery.receivedByName} em{" "}
                    {new Date(
                      data.delivery.receivedConfirmedAt
                    ).toLocaleDateString("pt-BR")}
                    .
                  </div>
                )}
              </Card>
            )}

            {/* Aprovação de Projetos */}
            {data.approvals.length > 0 && (
              <Card className="p-5 space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FileCheck2 className="h-4 w-4 text-sky-600" /> Aprovação de
                  Projetos
                </h3>
                {data.approvals.map((app) => (
                  <div
                    key={app.id}
                    className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {app.title}
                      </span>
                      <StatusBadge status={app.status} />
                    </div>
                    {app.status === "PENDING" && (
                      <div className="space-y-2">
                        <input
                          value={approvalNotes}
                          onChange={(e) => setApprovalNotes(e.target.value)}
                          placeholder="Observação opcional ou pedido de ajuste..."
                          className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() =>
                              submitSensitiveAction({
                                type: "APPROVE_PROJECT",
                                approvalId: app.id,
                                approved: true,
                                notes: approvalNotes,
                              })
                            }
                            className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white"
                          >
                            Aprovar Projeto
                          </button>
                          <button
                            onClick={() =>
                              submitSensitiveAction({
                                type: "APPROVE_PROJECT",
                                approvalId: app.id,
                                approved: false,
                                notes:
                                  approvalNotes || "Solicito ajustes no projeto.",
                              })
                            }
                            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 font-bold text-amber-900"
                          >
                            Solicitar Alteração
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </Card>
            )}

            {/* Pesquisa de Satisfação Pós-Entrega */}
            {data.order.status === "COMPLETED" && (
              <Card className="p-5 space-y-3 border-emerald-200">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Star className="h-4 w-4 text-amber-500" /> Pesquisa de
                  Satisfação
                </h3>
                {data.survey ? (
                  <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
                    Obrigado pela avaliação! Nota registrada:{" "}
                    <strong>{data.survey.rating}/5 ★</strong>
                    {data.survey.comment ? ` — "${data.survey.comment}"` : ""}
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          onClick={() => setRating(n)}
                          className={`rounded-xl px-4 py-2 font-extrabold ${
                            rating >= n
                              ? "bg-amber-400 text-slate-950"
                              : "bg-slate-100 text-slate-400"
                          }`}
                        >
                          {n} ★
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={2}
                      value={surveyComment}
                      onChange={(e) => setSurveyComment(e.target.value)}
                      placeholder="Conte como foi sua experiência..."
                      className="w-full rounded-xl border border-slate-300 p-2.5"
                    />
                    <button
                      onClick={() =>
                        submitSensitiveAction({
                          type: "SUBMIT_SURVEY",
                          rating,
                          comment: surveyComment,
                        })
                      }
                      className="rounded-xl bg-slate-900 px-4 py-2.5 font-bold text-white"
                    >
                      Enviar Avaliação
                    </button>
                  </div>
                )}
              </Card>
            )}

            {/* Histórico de Atualizações */}
            <Card className="p-5">
              <h3 className="mb-4 text-sm font-bold text-slate-900">
                Histórico de Atualizações
              </h3>
              <div className="space-y-3 border-l-2 border-slate-200 pl-4">
                {data.timeline.map((entry) => (
                  <div key={entry.id} className="relative text-xs">
                    <span
                      className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: data.branding.accentColor }}
                    />
                    <div className="font-bold text-slate-900">{entry.title}</div>
                    <div className="text-slate-600">{entry.message}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      {new Date(entry.createdAt).toLocaleString("pt-BR")}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            {/* Produtos Contratados */}
            <Card className="p-5">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Produtos Contratados
              </h3>
              <div className="space-y-2 text-xs">
                {data.order.products.map((p, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5"
                  >
                    <span className="font-semibold text-slate-800">
                      {p.name}
                    </span>
                    <Badge tone="neutral">
                      {p.quantity} {p.unit}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>

            {/* Fotos e Documentos Compartilhados */}
            <Card className="p-5">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Fotos & Documentos Autorizados ({data.authorizedMedia.length})
              </h3>
              {data.authorizedMedia.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Nenhuma mídia pública anexada ainda.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.authorizedMedia.map((m) => (
                    <a
                      key={m.id}
                      href={m.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-xl border border-slate-200 p-2.5 font-semibold text-sky-700 hover:bg-slate-50"
                    >
                      {m.title}
                    </a>
                  ))}
                </div>
              )}
            </Card>

            {/* Canal de Atendimento */}
            <Card className="p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
                <MessageSquare className="h-4 w-4 text-sky-600" /> Canal de
                Atendimento
              </h3>
              <div className="mb-3 max-h-52 space-y-2 overflow-y-auto text-xs">
                {data.supportMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl p-2.5 ${
                      m.senderType === "CUSTOMER"
                        ? "bg-sky-50 text-sky-950 ml-4"
                        : "bg-slate-100 text-slate-900 mr-4"
                    }`}
                  >
                    <div className="font-bold">{m.senderName}</div>
                    <div>{m.message}</div>
                  </div>
                ))}
                {data.supportMessages.length === 0 && (
                  <p className="text-slate-400">
                    Envie uma mensagem para nossa equipe de atendimento.
                  </p>
                )}
              </div>
              <form onSubmit={sendChatMessage} className="flex gap-2">
                <input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Escreva sua dúvida..."
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 px-3 py-2 text-white"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
