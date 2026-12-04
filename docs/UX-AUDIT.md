# Auditoria de Experiência Operacional (UX) — Konnexy Produção

> Avaliação prática das 6 interfaces dedicadas em resoluções **Mobile (390×844)**, **Tablet (1024×768)**, **Desktop (1280×800+)** e **TV 16:9 (1280×720 / 1920×1080)**.

## 1. Modo Operacional (`/operacao` — Chão de Fábrica)

| Requisito UX | Avaliação | Classificação |
|---|---|---|
| **Mobile-first & Botões grandes touchscreen** | Alvos de toque ≥ 48px (`py-4` / `py-5`), teclado numérico amplo para PIN, alto contraste escuro (`bg-slate-950`, texto branco/âmbar/esmeralda) | Implementada e testada |
| **Operações em até 3 interações** | Iniciar, pausar e retomar disponíveis em 1 toque direto no card ou 2 toques no detalhe | Implementada e testada |
| **Scanner QR Code pela câmera do celular** | Botão `Câmera` dedicado abrindo `QrScannerModal` (`getUserMedia` traseira + `BarcodeDetector`), com fallback claro para leitor USB/Bluetooth e digitação | Implementada parcialmente |
| **Registro de produção parcial** | Input numérico + botão de destaque para atualizar `completedQuantity` sem encerrar a tarefa | Implementada e testada |
| **Checklists obrigatórios & documentos** | Botões full-width de alto contraste; servidor bloqueia conclusão sem itens obrigatórios | Implementada e testada |
| **Troca segura de operadores** | Botão `Trocar Operador` no topo limpa sessão sem desautorizar o terminal; contador regressivo de auto-logout visível | Implementada e testada |
| **Conexão, sincronização e conflitos offline** | Badge `Online`/`Offline`, banner `Sincronização pendente (N)` com botões **Usar Servidor** e **Descartar** para resolução visual explícita de conflitos | Implementada e testada |
| **Sigilo financeiro/administrativo** | Nenhum valor comercial ou custo interno é trafegado pela API `/api/operacao/tasks` nem exibido na UI | Implementada e testada |

## 2. Torre de Controle do Supervisor (`/supervisor`)

| Requisito UX | Avaliação | Classificação |
|---|---|---|
| **Kanban operacional** | 5 colunas por estado real (`Planejadas`, `Em Produção`, `Bloqueadas`, `Prontas/Agendadas`, `Concluídas`) | Implementada e testada |
| **Distribuição e reatribuição** | Seletor direto por etapa no painel da ordem com registro em `TaskMovementLog` | Implementada e testada |
| **Prioridades, ocorrências e bloqueios** | Badges de prioridade, aba dedicada de bloqueios com campo de ação corretiva e desbloqueio em 1 clique | Implementada e testada |
| **Atualizações automáticas** | Polling inteligente a cada 8s pausado automaticamente quando a aba fica oculta (`visibilitychange`) | Implementada e testada |
| **Indicadores reais (sem mock)** | KPIs de produção, atraso, pontualidade, retrabalho e satisfação calculados via queries PostgreSQL | Implementada e testada |
| **Qualidade, retrabalho e entregas** | Aprovação/reprovação gerando tarefa de retrabalho automática; agendamento e conclusão de entregas | Implementada e testada |
| **Viabilidade de Cronograma Gantt Interativo (v2)** | **Alta viabilidade** sem alterar o schema atual (`plannedStartDate`, `estimatedCompletionDate`, `dueDate` e `estimatedHours` já existem no PostgreSQL); pode ser incorporado como aba adicional usando biblioteca leve sem impactar a homologação atual | Não implementada (roadmap v2) |

## 3. Portal do Cliente Final (`/acompanhar/[token]`)

| Requisito UX | Avaliação | Classificação |
|---|---|---|
| **White-label** | Aplica logotipo, nome e cores primária/destaque do tenant | Implementada e testada |
| **Timeline real & transparência** | Stepper de etapas públicas reais + aviso explícito de que o progresso reflete etapas públicas concluídas e não percentual físico | Implementada e testada |
| **Alteração de previsão de entrega** | Alterações de prazo aparecem imediatamente no topo da timeline pública | Implementada e testada |
| **Aprovações, agendamento, recebimento e pesquisa** | Todas protegidas por código de verificação de 4 dígitos; chat de atendimento integrado | Implementada e testada |
| **Proteção de dados internos** | API `/api/portal/[token]` filtra explicitamente apenas mídia `isCustomerVisible=true` e campos públicos | Implementada e testada |

## 4. Painel TV 16:9 (`/tv`) e Administração (`/admin` + `/master`)
- `/tv` validado em `1280×720` com tipografia gigante, alto contraste, scrub de `?token=` na URL e ausência total de rankings individuais.
- `/admin` validado com editor visual React Flow (`@xyflow/react`) e versionamento seguro de templates sem mutar ordens ativas.
