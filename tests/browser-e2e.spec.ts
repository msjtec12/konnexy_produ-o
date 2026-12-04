import { expect, test } from "@playwright/test";

test.describe("Konnexy Produção — E2E Real em Navegador (Desktop, Tablet e Mobile)", () => {
  test("valida fluxo Comercial → Supervisor → Funcionário (Mobile + Offline) → Portal Cliente → TV → Acesso Não Autorizado", async ({
    browser,
  }) => {
    // 1. Acesso não autorizado na API sem cookie retorna 401
    const anonCtx = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    const unauthRes = await anonPage.request.get("/api/admin/overview");
    expect(unauthRes.status()).toBe(401);
    const unauthMaster = await anonPage.request.get("/api/master/tenants");
    expect(unauthMaster.status()).toBe(401);

    // 2. Comercial / Admin em Desktop cria novo pedido comercial
    await anonPage.goto("/admin");
    await anonPage.getByPlaceholder("usuario@empresa.com.br").fill("admin@aurora.com.br");
    await anonPage.getByPlaceholder("••••••••").fill("Aurora@2026");
    await anonPage.getByRole("button", { name: /Entrar no ambiente/i }).click();

    await expect(anonPage.getByText(/Registrar Pedido Comercial/i)).toBeVisible();
    const orderNum = `PED-PW-${Date.now().toString().slice(-4)}`;
    await anonPage.getByPlaceholder("PED-2026-0102").fill(orderNum);
    await anonPage
      .getByPlaceholder(/Ex: Closet Master/i)
      .fill("Sala de Reunião Executiva Playwright");
    await anonPage
      .getByPlaceholder(/Módulos MDF/i)
      .fill("Mesa Reunião 4m Freijó");
    await anonPage.getByRole("button", { name: /Salvar Pedido Comercial/i }).click();
    await expect(anonPage.getByText(orderNum, { exact: true })).toBeVisible();

    // Verifica que aba do Editor Visual React Flow renderiza sem erros
    await anonPage.getByRole("button", { name: /Fluxo Visual/i }).click();
    await expect(anonPage.getByText(/Editor Visual de Mapeamento/i)).toBeVisible();
    await anonCtx.close();

    // 3. Supervisor em Tablet (1024x768) visualiza pedido e gera Ordem de Produção
    const supCtx = await browser.newContext({
      viewport: { width: 1024, height: 768 },
    });
    const supPage = await supCtx.newPage();
    await supPage.goto("/supervisor");
    await supPage.getByPlaceholder("usuario@empresa.com.br").fill("supervisor@aurora.com.br");
    await supPage.getByPlaceholder("••••••••").fill("Aurora@2026");
    await supPage.getByRole("button", { name: /Entrar no ambiente/i }).click();

    await expect(supPage.getByText(/Torre de Controle Operacional/i)).toBeVisible();
    await expect(supPage.getByText(orderNum)).toBeVisible();
    await supPage.getByRole("button", { name: /Gerar OP/i }).first().click();
    await expect(supPage.getByText(/Link exclusivo do cliente/i)).toBeVisible();

    const portalLinkHref = await supPage
      .locator('a[href^="/acompanhar/"]')
      .first()
      .getAttribute("href");
    expect(portalLinkHref).toBeTruthy();
    await supCtx.close();

    // 4. Funcionário em Mobile (390x844) autentica via Terminal Autorizado + PIN, vê QR Câmera e testa perda de conexão
    const opCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const opPage = await opCtx.newPage();
    await opPage.goto("/operacao");
    await opPage.getByPlaceholder(/Código do Terminal/i).fill("TERM-FABRICA-01");
    await opPage.getByPlaceholder(/Token de Autorização/i).fill("AURORA-TERM-KEY-01");
    await opPage.getByRole("button", { name: /Autorizar Terminal/i }).click();

    await expect(opPage.getByText(/Digite seu PIN de Operador/i)).toBeVisible();
    await opPage.getByPlaceholder("••••").fill("1234");
    await opPage.getByRole("button", { name: /ENTRAR NO TURNO/i }).click();

    await expect(opPage.getByText("Carlos Souza")).toBeVisible();
    await expect(opPage.getByRole("button", { name: /Câmera/i })).toBeVisible();
    // Garante que NÃO há dados financeiros na tela do operador
    const opBodyText = await opPage.locator("body").innerText();
    expect(opBodyText).not.toContain("Custo Interno");
    expect(opBodyText).not.toContain("Valor Venda");

    // Simula perda de conexão (offline) e verifica indicação visual
    await opCtx.setOffline(true);
    await opPage.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(opPage.getByText(/Offline/i)).toBeVisible();
    await opCtx.setOffline(false);
    await opCtx.close();

    // 5. Portal do Cliente Final (White-Label) + verificação de segurança
    const custCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const custPage = await custCtx.newPage();
    await custPage.goto(portalLinkHref!);
    await expect(custPage.getByText(/Aurora Móveis Planejados/i)).toBeVisible();
    await expect(
      custPage.getByText(/não necessariamente o percentual físico/i)
    ).toBeVisible();
    const custText = await custPage.locator("body").innerText();
    expect(custText).not.toContain("internalCostCents");
    await custCtx.close();

    // 6. Modo TV 16:9 (1280x720) com scrub automático do token da URL
    const tvCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const tvPage = await tvCtx.newPage();
    await tvPage.goto("/tv?token=TV-AURORA-2026");
    await expect(tvPage.getByText(/PAINEL OPERACIONAL/i)).toBeVisible();
    await expect(tvPage.getByText(/ORDENS PRIORITÁRIAS/i)).toBeVisible();
    // URL deve ter removido ?token= do histórico do navegador
    await expect(tvPage).toHaveURL(/\/tv$/);
    await tvCtx.close();
  });
});
