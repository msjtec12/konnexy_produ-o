"use client";

import React, { useCallback, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Save, Plus, Eye, Bell, ShieldAlert } from "lucide-react";

export interface PublicStageDto {
  id?: string;
  slug: string;
  name: string;
  description?: string | null;
  orderIndex: number;
  color: string;
  notifyCustomerByDefault: boolean;
}

export interface StageNodeDto {
  id: string;
  key: string;
  name: string;
  sectorId: string | null;
  publicStageId: string | null;
  positionX: number;
  positionY: number;
  estimatedHours: number;
  defaultChecklistJson: string;
  notifyCustomerOnEnter: boolean;
  exposeBlockersToCustomer: boolean;
  exposeDelaysToCustomer: boolean;
  exposeReworkToCustomer: boolean;
  isQualityGate: boolean;
  requiresConfirmation: boolean;
}

export interface StageEdgeDto {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  label?: string | null;
}

export interface WorkflowDto {
  id: string;
  name: string;
  version: number;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  publicStages: PublicStageDto[];
  nodes: StageNodeDto[];
  edges: StageEdgeDto[];
}

interface SectorOption {
  id: string;
  name: string;
  code: string;
}

interface FlowNodeData extends Record<string, unknown> {
  label: string;
  key: string;
  sectorId: string | null;
  publicStageSlug: string | null;
  estimatedHours: number;
  defaultChecklist: string[];
  notifyCustomerOnEnter: boolean;
  exposeBlockersToCustomer: boolean;
  exposeDelaysToCustomer: boolean;
  exposeReworkToCustomer: boolean;
  isQualityGate: boolean;
  requiresConfirmation: boolean;
}

export function WorkflowFlowEditor({
  workflow,
  sectors,
  onSaved,
}: {
  workflow: WorkflowDto;
  sectors: SectorOption[];
  onSaved: () => void;
}) {
  const pubStageSlugById = useMemo(() => {
    const map = new Map<string, string>();
    for (const ps of workflow.publicStages) {
      if (ps.id) map.set(ps.id, ps.slug);
    }
    return map;
  }, [workflow.publicStages]);

  const initialNodes: Node<FlowNodeData>[] = useMemo(
    () =>
      workflow.nodes.map((n) => {
        const pubSlug = n.publicStageId
          ? pubStageSlugById.get(n.publicStageId) ?? null
          : null;
        const pubStage = workflow.publicStages.find((p) => p.slug === pubSlug);
        return {
          id: n.key,
          position: { x: n.positionX, y: n.positionY },
          style: {
            borderRadius: 14,
            border: `2px solid ${pubStage?.color || "#64748b"}`,
            background: "#ffffff",
            padding: 10,
            width: 200,
            boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
          },
          data: {
            label: `${n.name}\n→ ${pubStage?.name ?? "Sem etapa pública"}`,
            key: n.key,
            sectorId: n.sectorId,
            publicStageSlug: pubSlug,
            estimatedHours: n.estimatedHours,
            defaultChecklist: JSON.parse(n.defaultChecklistJson || "[]"),
            notifyCustomerOnEnter: n.notifyCustomerOnEnter,
            exposeBlockersToCustomer: n.exposeBlockersToCustomer,
            exposeDelaysToCustomer: n.exposeDelaysToCustomer,
            exposeReworkToCustomer: n.exposeReworkToCustomer,
            isQualityGate: n.isQualityGate,
            requiresConfirmation: n.requiresConfirmation,
          },
        };
      }),
    [workflow, pubStageSlugById]
  );

  const nodeKeyById = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of workflow.nodes) m.set(n.id, n.key);
    return m;
  }, [workflow.nodes]);

  const initialEdges: Edge[] = useMemo(
    () =>
      workflow.edges
        .map((e) => {
          const src = nodeKeyById.get(e.sourceNodeId);
          const dst = nodeKeyById.get(e.targetNodeId);
          if (!src || !dst) return null;
          return {
            id: `${src}->${dst}`,
            source: src,
            target: dst,
            animated: true,
            label: e.label || undefined,
          };
        })
        .filter(Boolean) as Edge[],
    [workflow.edges, nodeKeyById]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FlowNodeData>>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialNodes[0]?.id ?? null
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isValidConnection = useCallback(
    (connection: Connection | Edge) => {
      const { source, target } = connection;
      if (!source || !target || source === target) return false;
      if (edges.some((edge) => edge.source === source && edge.target === target)) return false;
      const visited = new Set<string>();
      const queue = [target];
      while (queue.length) {
        const current = queue.pop()!;
        if (current === source) return false;
        if (visited.has(current)) continue;
        visited.add(current);
        for (const edge of edges) if (edge.source === current) queue.push(edge.target);
      }
      return true;
    },
    [edges]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!isValidConnection(connection)) return;
      setEdges((eds) => addEdge({ ...connection, animated: false }, eds));
    },
    [isValidConnection, setEdges]
  );

  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    if (!nodes.length) errors.push("Adicione pelo menos uma etapa.");
    for (const node of nodes) {
      const name = node.data.label.split("\n")[0].trim();
      if (name.length < 2) errors.push("Preencha o nome de todas as etapas.");
      if (!Number.isFinite(node.data.estimatedHours) || node.data.estimatedHours < 0.5)
        errors.push(`Informe uma duração válida para ${name}.`);
      if (nodes.length > 1 && !edges.some((e) => e.source === node.id || e.target === node.id))
        errors.push(`Conecte a etapa ${name} ao fluxo.`);
    }
    return [...new Set(errors)];
  }, [nodes, edges]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  function updateSelectedNode(patch: Partial<FlowNodeData>) {
    if (!selectedNodeId) return;
    setNodes((prev) =>
      prev.map((node) => {
        if (node.id !== selectedNodeId) return node;
        const nextData = { ...node.data, ...patch };
        const pub = workflow.publicStages.find(
          (p) => p.slug === nextData.publicStageSlug
        );
        const stageName = (patch.label ?? node.data.label).split("\n")[0];
        return {
          ...node,
          style: {
            ...node.style,
            border: `2px solid ${pub?.color || "#64748b"}`,
          },
          data: {
            ...nextData,
            label: `${stageName}\n→ ${pub?.name ?? "Sem etapa pública"}`,
          },
        };
      })
    );
  }

  function addInternalStage() {
    const idx = nodes.length + 1;
    const key = `etapa-${crypto.randomUUID()}`;
    const defaultPub = workflow.publicStages[0];
    const newNode: Node<FlowNodeData> = {
      id: key,
      position: { x: 100 + idx * 60, y: 260 },
      style: {
        borderRadius: 14,
        border: `2px solid ${defaultPub?.color || "#0284c7"}`,
        background: "#ffffff",
        padding: 10,
        width: 200,
      },
      data: {
        label: `Nova Etapa ${idx}\n→ ${defaultPub?.name ?? "Sem etapa pública"}`,
        key,
        sectorId: sectors[0]?.id ?? null,
        publicStageSlug: defaultPub?.slug ?? null,
        estimatedHours: 4,
        defaultChecklist: ["Verificar conformidade da etapa"],
        notifyCustomerOnEnter: false,
        exposeBlockersToCustomer: false,
        exposeDelaysToCustomer: true,
        exposeReworkToCustomer: false,
        isQualityGate: false,
        requiresConfirmation: false,
      },
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(key);
  }

  async function saveWorkflow() {
    if (validationErrors.length) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        workflowId: workflow.id,
        name: workflow.name,
        status: "PUBLISHED" as const,
        publicStages: workflow.publicStages.map((ps) => ({
          slug: ps.slug,
          name: ps.name,
          description: ps.description ?? "",
          orderIndex: ps.orderIndex,
          color: ps.color,
          notifyCustomerByDefault: ps.notifyCustomerByDefault,
        })),
        nodes: nodes.map((n) => ({
          key: n.data.key,
          name: n.data.label.split("\n")[0].trim(),
          sectorId: n.data.sectorId,
          publicStageSlug: n.data.publicStageSlug,
          positionX: Math.round(n.position.x),
          positionY: Math.round(n.position.y),
          estimatedHours: Number(n.data.estimatedHours || 2),
          defaultChecklist: n.data.defaultChecklist,
          notifyCustomerOnEnter: n.data.notifyCustomerOnEnter,
          exposeBlockersToCustomer: n.data.exposeBlockersToCustomer,
          exposeDelaysToCustomer: n.data.exposeDelaysToCustomer,
          exposeReworkToCustomer: n.data.exposeReworkToCustomer,
          isQualityGate: n.data.isQualityGate,
          requiresConfirmation: n.data.requiresConfirmation,
        })),
        edges: edges.map((e) => ({
          sourceKey: e.source,
          targetKey: e.target,
          label: typeof e.label === "string" ? e.label : "Libera próxima etapa",
        })),
      };

      const res = await fetch("/api/admin/workflows", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(`Erro ao salvar: ${data.error || "falha desconhecida"}`);
      } else {
        setFeedback(
          `Fluxo publicado com sucesso (versão ${data.workflow.version}).`
        );
        onSaved();
      }
    } catch {
      setFeedback("Falha de rede ao salvar o fluxo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Editor Visual de Mapeamento (React Flow) — {workflow.name} (v
            {workflow.version})
          </h3>
          <p className="text-xs text-slate-500">
            Arraste etapas internas, conecte dependências e defina a tradução
            para o status público do cliente e regras de notificação.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addInternalStage}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" /> Nova Etapa Interna
          </button>
          <button
            type="button"
            onClick={saveWorkflow}
            disabled={saving || validationErrors.length > 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? "Salvando..." : "Salvar e Publicar Fluxo"}
          </button>
        </div>
      </div>

      {validationErrors.length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Revise antes de publicar:</strong>
          <ul className="mt-1 list-disc pl-5">{validationErrors.map((error) => <li key={error}>{error}</li>)}</ul>
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-medium text-sky-800">
          {feedback}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-[460px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 lg:col-span-2">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            onNodeClick={(_evt, node) => setSelectedNodeId(node.id)}
            fitView
          >
            <Background gap={18} size={1} />
            <MiniMap />
            <Controls />
          </ReactFlow>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          {selectedNode ? (
            <div className="space-y-3 text-sm">
              <div className="border-b border-slate-100 pb-2">
                <div className="text-xs font-semibold uppercase text-slate-400">
                  Etapa Interna Selecionada
                </div>
                <input
                  value={selectedNode.data.label.split("\n")[0]}
                  onChange={(e) =>
                    updateSelectedNode({ label: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Setor responsável
                </label>
                <select
                  value={selectedNode.data.sectorId ?? ""}
                  onChange={(e) =>
                    updateSelectedNode({ sectorId: e.target.value || null })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">Sem setor fixo</option>
                  {sectors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Etapa Pública no Portal do Cliente
                </label>
                <select
                  value={selectedNode.data.publicStageSlug ?? ""}
                  onChange={(e) =>
                    updateSelectedNode({
                      publicStageSlug: e.target.value || null,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  <option value="">Oculta (não altera status público)</option>
                  {workflow.publicStages.map((ps) => (
                    <option key={ps.slug} value={ps.slug}>
                      {ps.orderIndex + 1}. {ps.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Horas estimadas
                </label>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={selectedNode.data.estimatedHours}
                  onChange={(e) =>
                    updateSelectedNode({
                      estimatedHours: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>

              <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
                <div className="font-semibold text-slate-700">
                  Regras de Transparência e Controle
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedNode.data.notifyCustomerOnEnter}
                    onChange={(e) =>
                      updateSelectedNode({
                        notifyCustomerOnEnter: e.target.checked,
                      })
                    }
                  />
                  <Bell className="h-3.5 w-3.5 text-sky-600" />
                  Notificar cliente ao entrar nesta etapa
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedNode.data.exposeBlockersToCustomer}
                    onChange={(e) =>
                      updateSelectedNode({
                        exposeBlockersToCustomer: e.target.checked,
                      })
                    }
                  />
                  <Eye className="h-3.5 w-3.5 text-amber-600" />
                  Comunicar bloqueios ao cliente (resumo seguro)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedNode.data.isQualityGate}
                    onChange={(e) =>
                      updateSelectedNode({ isQualityGate: e.target.checked })
                    }
                  />
                  <ShieldAlert className="h-3.5 w-3.5 text-emerald-600" />
                  Etapa de Inspeção / Qualidade
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedNode.data.requiresConfirmation}
                    onChange={(e) =>
                      updateSelectedNode({
                        requiresConfirmation: e.target.checked,
                      })
                    }
                  />
                  Exigir confirmação explícita na conclusão
                </label>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Clique em uma etapa no diagrama para editar o mapeamento.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
